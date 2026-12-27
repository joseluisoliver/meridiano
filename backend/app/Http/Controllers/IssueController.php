<?php

namespace App\Http\Controllers;

use App\Domain\DependencyGraph;
use App\Domain\ProjectData;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use stdClass;

final class IssueController
{
    public function __construct(private readonly ProjectData $data) {}

    public function store(Request $request, int $project): JsonResponse
    {
        $this->data->access($request, $project, 'editor');
        $input = $this->validateIssue($request, true);

        $resource = DB::transaction(function () use ($request, $project, $input): array {
            $currentProject = $this->data->access($request, $project, 'editor', lock: true);
            $number = (int) $currentProject->next_issue_number;
            $values = $input + [
                'type' => 'task',
                'status' => 'todo',
                'priority' => 'medium',
                'estimate_hours' => 0,
                'parent_id' => null,
                'sprint_id' => null,
                'assignee_id' => null,
                'start_date' => null,
                'due_date' => null,
            ];
            $this->validateRelationships($project, $values);
            $placement = array_intersect_key($values, array_flip(['position', 'before_id']));
            unset($values['before_id'], $values['position']);
            $actor = (int) $request->user()->id;
            $issue = DB::table('issues')->insertGetId($values + [
                'project_id' => $project,
                'reporter_id' => $actor,
                'number' => $number,
                'position' => $this->nextPosition($project),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            DB::table('projects')->where('id', $project)->update(['next_issue_number' => $number + 1]);
            if ($placement) {
                $this->reposition($project, $issue, $values['status'], $placement);
            }
            $this->data->audit($project, $actor, 'issue', $issue, 'created', ['title' => $values['title']]);

            return $this->data->issue($this->findIssue($project, $issue), $currentProject->key);
        });

        return response()->json($resource, 201);
    }

    public function update(Request $request, int $project, int $issue): JsonResponse
    {
        $this->data->access($request, $project, 'editor');
        $input = $this->validateIssue($request, false);

        $resource = DB::transaction(function () use ($request, $project, $issue, $input): array {
            $currentProject = $this->data->access($request, $project, 'editor', lock: true);
            $current = $this->findIssue($project, $issue);
            $values = $input + (array) $current;
            $this->validateRelationships($project, $values, $current);
            $placement = array_intersect_key($input, array_flip(['position', 'before_id']));
            $changes = array_diff_key($input, $placement);
            if ($this->data->difference((array) $current, $changes)) {
                DB::table('issues')->where('project_id', $project)->where('id', $issue)
                    ->update($changes + ['updated_at' => now()]);
            }
            if ($placement || $values['status'] !== $current->status) {
                $this->reposition($project, $issue, $values['status'], $placement);
            }
            $updated = $this->findIssue($project, $issue);
            $diff = $this->data->difference((array) $current, (array) $updated);
            unset($diff['updated_at']);
            if ($diff) {
                $this->data->audit($project, $request->user()->id, 'issue', $issue, 'updated', $diff);
            }

            return $this->data->issue(
                $updated,
                $currentProject->key,
                (float) DB::table('work_logs')->where('issue_id', $issue)->sum('hours'),
            );
        });

        return response()->json($resource);
    }

    public function destroy(Request $request, int $project, int $issue): Response
    {
        DB::transaction(function () use ($request, $project, $issue): void {
            $access = $this->data->access($request, $project, 'editor', lock: true);
            $current = $this->findIssue($project, $issue);
            if (DB::table('issues')->where('project_id', $project)->where('parent_id', $issue)->exists()) {
                throw ValidationException::withMessages([
                    'parent_id' => ['Mueve o elimina las incidencias hijas antes de eliminar esta incidencia.'],
                ]);
            }
            $logQuery = DB::table('work_logs')->where('issue_id', $issue);
            $hasProtectedLogs = (clone $logQuery)->where(fn ($query) => $query
                ->whereNull('user_id')->orWhere('user_id', '!=', $request->user()->id))->exists();
            abort_if($access->role !== 'manager' && $hasProtectedLogs, 403, 'Un responsable debe eliminar incidencias con horas de otros miembros.');
            $logs = $logQuery->count();
            $edges = DB::table('issue_dependencies')->where('project_id', $project)
                ->where(fn ($query) => $query->where('issue_id', $issue)->orWhere('depends_on_id', $issue))->count();
            DB::table('issues')->where('project_id', $project)->where('id', $issue)->delete();
            $this->data->audit($project, $request->user()->id, 'issue', $issue, 'deleted', [
                'title' => $current->title,
                'time_entries_removed' => $logs,
                'dependencies_removed' => $edges,
            ]);
        });

        return response()->noContent();
    }

    public function logTime(Request $request, int $project, int $issue): JsonResponse
    {
        $this->data->access($request, $project, 'editor');
        $input = $request->validate([
            'hours' => ['required', 'numeric', 'decimal:0,2', 'min:0.01', 'max:24'],
            'work_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:0001-01-01', 'before_or_equal:'.now(config('meridiano.timezone'))->toDateString()],
            'note' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ]);

        $entry = DB::transaction(function () use ($request, $project, $issue, $input): array {
            $current = $this->data->access($request, $project, 'editor', lock: true);
            $this->findIssue($project, $issue);
            $actor = $request->user()->id;
            $entry = DB::table('work_logs')->insertGetId($input + [
                'issue_id' => $issue,
                'user_id' => $actor,
                'hourly_cost' => $current->hourly_cost,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $this->data->audit($project, $actor, 'time_entry', $entry, 'created', [
                'issue_id' => $issue,
                'hours' => (float) $input['hours'],
                'work_date' => $input['work_date'],
            ]);

            return $this->data->entry(DB::table('work_logs')->where('id', $entry)->first());
        });

        return response()->json($entry, 201);
    }

    public function deleteTime(Request $request, int $project, int $entry): Response
    {
        DB::transaction(function () use ($request, $project, $entry): void {
            $current = $this->data->access($request, $project, 'editor', lock: true);
            $row = DB::table('work_logs')->join('issues', 'issues.id', '=', 'work_logs.issue_id')
                ->where('issues.project_id', $project)->where('work_logs.id', $entry)->first(['work_logs.*']);
            abort_unless($row, 404, 'Registro de horas no encontrado.');
            $actor = $request->user()->id;
            abort_unless($current->role === 'manager' || (int) $row->user_id === (int) $actor, 403, 'Solo el autor o un responsable puede eliminar el registro.');
            DB::table('work_logs')->where('id', $entry)->delete();
            $this->data->audit($project, $actor, 'time_entry', $entry, 'deleted', [
                'issue_id' => (int) $row->issue_id,
                'hours' => (float) $row->hours,
            ]);
        });

        return response()->noContent();
    }

    public function addDependency(Request $request, int $project, int $issue): JsonResponse
    {
        $this->data->access($request, $project, 'editor');
        $input = $request->validate(['depends_on_id' => ['required', 'integer', 'min:1']]);

        $resource = DB::transaction(function () use ($request, $project, $issue, $input): array {
            $this->data->access($request, $project, 'editor', lock: true);
            $this->findIssue($project, $issue);
            $prerequisite = (int) $input['depends_on_id'];
            $this->findIssue($project, $prerequisite);
            $edges = DB::table('issue_dependencies')->where('project_id', $project)->get(['issue_id', 'depends_on_id'])
                ->map(fn (stdClass $row): array => (array) $row);
            if (! (new DependencyGraph($edges))->tryAdd($issue, $prerequisite)) {
                throw ValidationException::withMessages([
                    'depends_on_id' => ['La dependencia ya existe o crearía un ciclo.'],
                ]);
            }
            $row = [
                'project_id' => $project,
                'issue_id' => $issue,
                'depends_on_id' => $prerequisite,
                'created_at' => now(),
                'updated_at' => now(),
            ];
            $id = DB::table('issue_dependencies')->insertGetId($row);
            $this->data->audit($project, $request->user()->id, 'dependency', $id, 'created', [
                'issue_id' => $issue,
                'depends_on_id' => $prerequisite,
            ]);

            return $this->data->dependency((object) ($row + ['id' => $id]));
        });

        return response()->json($resource, 201);
    }

    public function deleteDependency(Request $request, int $project, int $dependency): Response
    {
        DB::transaction(function () use ($request, $project, $dependency): void {
            $this->data->access($request, $project, 'editor', lock: true);
            $scope = DB::table('issue_dependencies')->where('project_id', $project)->where('id', $dependency);
            $row = $scope->first();
            abort_unless($row, 404, 'Dependencia no encontrada.');
            $scope->delete();
            $this->data->audit($project, $request->user()->id, 'dependency', $dependency, 'deleted', [
                'issue_id' => (int) $row->issue_id,
                'depends_on_id' => (int) $row->depends_on_id,
            ]);
        });

        return response()->noContent();
    }

    private function validateIssue(Request $request, bool $create): array
    {
        return $request->validate([
            'title' => [$create ? 'required' : 'sometimes', 'required', 'string', 'max:200'],
            'description' => ['sometimes', 'nullable', 'string', 'max:10000'],
            'type' => ['sometimes', 'required', Rule::in(ProjectData::ISSUE_TYPES)],
            'status' => ['sometimes', 'required', Rule::in(ProjectData::STATUSES)],
            'priority' => ['sometimes', 'required', Rule::in(ProjectData::PRIORITIES)],
            'estimate_hours' => ['sometimes', 'required', 'numeric', 'decimal:0,2', 'min:0', 'max:99999.99'],
            'start_date' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'after_or_equal:0001-01-01'],
            'due_date' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'after_or_equal:0001-01-01'],
            'sprint_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'parent_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'assignee_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'before_id' => ['sometimes', 'nullable', 'integer', 'min:1', 'prohibits:position'],
            'position' => ['sometimes', 'required', 'integer', 'min:0', 'max:2147483647'],
        ]);
    }

    private function validateRelationships(int $project, array $values, ?stdClass $current = null): void
    {
        $this->data->validDates($values['start_date'], $values['due_date'], 'due_date');

        $parentId = $values['parent_id'] === null ? null : (int) $values['parent_id'];
        $this->validateHierarchy($project, $values['type'], $parentId, $current?->id);
        $sprint = $values['sprint_id'];
        if ($sprint !== null && (int) $sprint !== (int) $current?->sprint_id) {
            $sprintStatus = DB::table('sprints')->where('project_id', $project)->where('id', $sprint)->value('status');
            if ($sprintStatus === null || $sprintStatus === 'closed') {
                throw ValidationException::withMessages(['sprint_id' => ['Selecciona un sprint abierto de este proyecto.']]);
            }
        }

        $assignee = $values['assignee_id'];
        if ($assignee !== null && (int) $assignee !== (int) $current?->assignee_id) {
            $isMember = DB::table('project_user')->join('users', 'users.id', '=', 'project_user.user_id')
                ->where('project_id', $project)->where('user_id', $assignee)->where('users.active', true)->exists();
            if (! $isMember) {
                throw ValidationException::withMessages(['assignee_id' => ['Selecciona un miembro activo del proyecto.']]);
            }
        }
    }

    private function validateHierarchy(int $project, string $type, ?int $parentId, ?int $issueId): void
    {
        $parentType = match ($type) {
            'task' => 'epic',
            'subtask' => 'task',
            default => null,
        };
        $valid = $parentId === null
            ? $type !== 'subtask'
            : $parentType !== null && $parentId !== $issueId && DB::table('issues')->where('project_id', $project)
                ->where('id', $parentId)->where('type', $parentType)->exists();
        if (! $valid) {
            throw ValidationException::withMessages([
                'parent_id' => ['Una épica no tiene padre, una tarea admite una épica y una subtarea requiere una tarea.'],
            ]);
        }

        if ($issueId === null) {
            return;
        }
        $children = DB::table('issues')->where('project_id', $project)->where('parent_id', $issueId);
        $allowedChild = match ($type) {
            'epic' => 'task',
            'task' => 'subtask',
            default => null,
        };
        if ($allowedChild !== null) {
            $children->where('type', '!=', $allowedChild);
        }
        if ($children->exists()) {
            throw ValidationException::withMessages([
                'type' => ['El nuevo tipo no admite las incidencias hijas existentes.'],
            ]);
        }
    }

    private function nextPosition(int $project): int
    {
        return ((int) DB::table('issues')->where('project_id', $project)->max('position')) + 1;
    }

    private function reposition(int $project, int $issue, string $status, array $placement): void
    {
        $rows = DB::table('issues')->where('project_id', $project)->orderBy('position')->orderBy('id')
            ->get(['id', 'status', 'position'])->keyBy('id');
        $currentOrder = $rows->keys()->map(fn ($id): int => (int) $id)->all();
        $order = array_values(array_filter($currentOrder, fn (int $id): bool => $id !== $issue));
        $index = count($order);
        if (isset($placement['before_id'])) {
            $before = (int) $placement['before_id'];
            $found = array_search($before, $order, true);
            if ($found === false || $rows[$before]->status !== $status) {
                throw ValidationException::withMessages([
                    'before_id' => ['Elige otra incidencia de la columna de destino.'],
                ]);
            }
            $index = $found;
        } elseif (isset($placement['position'])) {
            $index = min((int) $placement['position'], $index);
        }
        array_splice($order, $index, 0, [$issue]);

        if ($order === $currentOrder) {
            return;
        }
        $changed = [];
        foreach ($order as $position => $id) {
            if ((int) $rows[$id]->position !== $position) {
                $changed[] = ['id' => $id, 'position' => $position, 'updated_at' => now()];
            }
        }
        // Every ID came from the project-scoped query under the project write lock.
        foreach ($changed as $row) {
            DB::table('issues')->where('project_id', $project)->where('id', $row['id'])->update([
                'position' => $row['position'],
                'updated_at' => $row['updated_at'],
            ]);
        }
    }

    private function findIssue(int $project, int $id): stdClass
    {
        $issue = DB::table('issues')->where('project_id', $project)->where('id', $id)->first();
        abort_unless($issue, 404, 'Incidencia no encontrada.');

        return $issue;
    }
}
