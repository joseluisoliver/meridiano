<?php

namespace App\Domain;

use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use stdClass;

final class ProjectData
{
    public const ISSUE_TYPES = ['epic', 'task', 'subtask'];

    public const STATUSES = ['todo', 'in_progress', 'review', 'done'];

    public const PRIORITIES = ['low', 'medium', 'high', 'urgent'];

    public const PROJECT_ROLES = ['manager', 'editor', 'viewer'];

    public const SPRINT_STATUSES = ['planned', 'active', 'closed'];

    public function access(Request $request, int $id, string $minimum = 'viewer', bool $lock = false): stdClass
    {
        $query = DB::table('projects')->where('id', $id);
        $project = ($lock ? $query->lockForUpdate() : $query)->first();
        abort_unless($project, 404, 'Proyecto no encontrado.');

        $user = $request->user();
        $role = $user->role === 'admin'
            ? 'manager'
            : DB::table('project_user')->where('project_id', $id)->where('user_id', $user->id)->value('role');
        abort_unless($role, 404, 'Proyecto no encontrado.');

        $weakest = array_search($minimum, self::PROJECT_ROLES, true);
        $access = array_search($role, self::PROJECT_ROLES, true);
        abort_if($access === false || $access > $weakest, 403, 'No tienes permiso para esta acción.');
        $project->role = $role;

        return $project;
    }

    public function project(stdClass $project): array
    {
        return [
            'id' => (int) $project->id,
            'key' => $project->key,
            'name' => $project->name,
            'description' => $project->description ?? '',
            'color' => $project->color,
            'budget' => (float) $project->budget,
            'revenue' => (float) $project->revenue,
            'hourly_cost' => (float) $project->hourly_cost,
            'role' => $project->role,
            'created_at' => $project->created_at,
            'updated_at' => $project->updated_at,
        ];
    }

    public function issue(stdClass $issue, string $key, float $actual = 0): array
    {
        return [
            'id' => (int) $issue->id,
            'project_id' => (int) $issue->project_id,
            'sprint_id' => $this->optionalId($issue->sprint_id),
            'parent_id' => $this->optionalId($issue->parent_id),
            'assignee_id' => $this->optionalId($issue->assignee_id),
            'reporter_id' => $this->optionalId($issue->reporter_id),
            'number' => (int) $issue->number,
            'key' => $key.'-'.$issue->number,
            'type' => $issue->type,
            'title' => $issue->title,
            'description' => $issue->description ?? '',
            'status' => $issue->status,
            'priority' => $issue->priority,
            'estimate_hours' => (float) $issue->estimate_hours,
            'start_date' => $issue->start_date,
            'due_date' => $issue->due_date,
            'position' => (int) $issue->position,
            'actual_hours' => $actual,
            'created_at' => $issue->created_at,
            'updated_at' => $issue->updated_at,
        ];
    }

    public function member(stdClass $member): array
    {
        return [
            'id' => (int) $member->user_id,
            'user_id' => (int) $member->user_id,
            'name' => $member->name,
            'email' => $member->email,
            'role' => $member->role,
            'active' => (bool) $member->active,
        ];
    }

    public function sprint(stdClass $sprint): array
    {
        return [
            'id' => (int) $sprint->id,
            'project_id' => (int) $sprint->project_id,
            'name' => $sprint->name,
            'goal' => $sprint->goal ?? '',
            'status' => $sprint->status,
            'start_date' => $sprint->start_date,
            'end_date' => $sprint->end_date,
            'created_at' => $sprint->created_at,
            'updated_at' => $sprint->updated_at,
        ];
    }

    public function entry(stdClass $entry): array
    {
        return [
            'id' => (int) $entry->id,
            'issue_id' => (int) $entry->issue_id,
            'user_id' => $this->optionalId($entry->user_id),
            'hours' => (float) $entry->hours,
            'work_date' => $entry->work_date,
            'note' => $entry->note ?? '',
            'hourly_cost' => (float) $entry->hourly_cost,
            'created_at' => $entry->created_at,
            'updated_at' => $entry->updated_at,
        ];
    }

    public function dependency(stdClass $dependency): array
    {
        return [
            'id' => (int) $dependency->id,
            'project_id' => (int) $dependency->project_id,
            'issue_id' => (int) $dependency->issue_id,
            'depends_on_id' => (int) $dependency->depends_on_id,
            'created_at' => $dependency->created_at,
            'updated_at' => $dependency->updated_at,
        ];
    }

    public function audit(int $project, int $user, string $type, int $entity, string $action, array $changes): void
    {
        $at = now();
        DB::table('audit_logs')->insert([
            'project_id' => $project,
            'user_id' => $user,
            'entity_type' => $type,
            'entity_id' => $entity,
            'action' => $action,
            'changes' => json_encode($changes, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE),
            'created_at' => $at,
            'updated_at' => $at,
        ]);
    }

    public function difference(array $before, array $after): array
    {
        $changes = [];
        foreach ($after as $field => $value) {
            $previous = $before[$field] ?? null;
            $numeric = in_array($field, ['budget', 'revenue', 'hourly_cost', 'estimate_hours', 'assignee_id', 'sprint_id', 'parent_id', 'position'], true);
            $sameNumericValue = $numeric && is_numeric($previous) && is_numeric($value) && (float) $previous === (float) $value;
            if ($previous !== $value && ! $sameNumericValue) {
                $changes[$field] = ['before' => $previous, 'after' => $value];
            }
        }

        return $changes;
    }

    public function workspace(stdClass $project): array
    {
        $id = (int) $project->id;
        $issues = DB::table('issues')->where('project_id', $id)->orderBy('position')->orderBy('id')->get();
        $sprints = DB::table('sprints')->where('project_id', $id)->orderByDesc('start_date')->orderByDesc('id')
            ->get()->map($this->sprint(...));
        $members = $this->members($id)->orderBy('users.name')->orderBy('users.id')->get()->map($this->member(...));
        $entries = DB::table('work_logs')
            ->join('issues', 'issues.id', '=', 'work_logs.issue_id')
            ->where('issues.project_id', $id)
            ->select('work_logs.*')
            ->orderByDesc('work_logs.work_date')
            ->orderByDesc('work_logs.id')
            ->get()
            ->map($this->entry(...));
        $dependencies = DB::table('issue_dependencies')->where('project_id', $id)->orderBy('id')
            ->get()->map($this->dependency(...));

        $hours = $entries->groupBy('issue_id')->map(fn (Collection $entries): float => round($entries->sum('hours'), 2));
        $issues = $issues->map(fn (stdClass $row): array => $this->issue($row, $project->key, $hours->get($row->id, 0.0)));

        return [
            'project' => $this->project($project),
            'issues' => $issues,
            'sprints' => $sprints,
            'members' => $members,
            'time_entries' => $entries,
            'dependencies' => $dependencies,
            'history' => $this->history($id),
            'metrics' => (new ProjectMetrics)->summarize($project, $issues, $sprints, $entries),
        ];
    }

    public function history(int $project, int $offset = 0): Collection
    {
        return DB::table('audit_logs')
            ->leftJoin('users', 'users.id', '=', 'audit_logs.user_id')
            ->where('audit_logs.project_id', $project)
            ->orderByDesc('audit_logs.id')
            ->offset($offset)
            ->limit(100)
            ->get(['audit_logs.*', 'users.name as user_name'])
            ->map(fn (stdClass $row): array => [
                'id' => (int) $row->id,
                'project_id' => (int) $row->project_id,
                'user_id' => $this->optionalId($row->user_id),
                'user_name' => $row->user_name,
                'entity_type' => $row->entity_type,
                'entity_id' => $this->optionalId($row->entity_id),
                'action' => $row->action,
                'changes' => json_decode($row->changes ?? '{}', true, 512, JSON_THROW_ON_ERROR),
                'created_at' => $row->created_at,
                'updated_at' => $row->updated_at,
            ]);
    }

    public function members(int $project): \Illuminate\Database\Query\Builder
    {
        return DB::table('project_user')
            ->join('users', 'users.id', '=', 'project_user.user_id')
            ->where('project_user.project_id', $project)
            ->select(['project_user.user_id', 'project_user.role', 'users.name', 'users.email', 'users.active']);
    }

    public function validDates(?string $start, ?string $end, string $endField): void
    {
        if ($start && $end && $end < $start) {
            throw \Illuminate\Validation\ValidationException::withMessages([
                $endField => ['La fecha final debe ser igual o posterior a la fecha de inicio.'],
            ]);
        }
    }

    private function optionalId(mixed $id): ?int
    {
        return $id === null ? null : (int) $id;
    }
}
