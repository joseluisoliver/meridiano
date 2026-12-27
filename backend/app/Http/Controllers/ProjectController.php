<?php

namespace App\Http\Controllers;

use App\Domain\ProjectData;
use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use stdClass;

final class ProjectController
{
    public function __construct(private readonly ProjectData $data) {}

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $query = DB::table('projects')->select('projects.*')->orderBy('projects.name')->orderBy('projects.id');
        if ($user->role === 'admin') {
            $query->selectRaw('? as role', ['manager']);
        } else {
            $query->join('project_user', 'project_user.project_id', '=', 'projects.id')
                ->where('project_user.user_id', $user->id)->addSelect('project_user.role');
        }

        return response()->json($query->get()->map($this->data->project(...)));
    }

    public function store(Request $request): JsonResponse
    {
        $input = $this->projectInput($request);

        try {
            $resource = DB::transaction(function () use ($request, $input): array {
                $at = now();
                $values = $input + [
                    'description' => null,
                    'color' => '#6558F5',
                    'budget' => 0,
                    'revenue' => 0,
                    'hourly_cost' => 0,
                    'created_at' => $at,
                    'updated_at' => $at,
                ];
                $id = DB::table('projects')->insertGetId($values);
                DB::table('project_user')->insert([
                    'project_id' => $id,
                    'user_id' => $request->user()->id,
                    'role' => 'manager',
                    'created_at' => $at,
                    'updated_at' => $at,
                ]);
                $this->data->audit($id, $request->user()->id, 'project', $id, 'created', ['name' => $input['name']]);

                return $this->data->project($this->data->access($request, $id));
            });
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['key' => ['Ya existe un proyecto con esa clave.']]);
        }

        return response()->json($resource, 201);
    }

    public function show(Request $request, int $project): JsonResponse
    {
        return response()->json($this->data->project($this->data->access($request, $project)));
    }

    public function workspace(Request $request, int $project): JsonResponse
    {
        return response()->json($this->data->workspace($this->data->access($request, $project)));
    }

    public function history(Request $request, int $project): JsonResponse
    {
        $this->data->access($request, $project);
        $input = $request->validate(['page' => ['sometimes', 'integer', 'min:1', 'max:1000000']]);

        return response()->json($this->data->history($project, (($input['page'] ?? 1) - 1) * 100));
    }

    public function update(Request $request, int $project): JsonResponse
    {
        $this->data->access($request, $project, 'manager');
        $input = $this->projectInput($request, $project);

        try {
            $resource = DB::transaction(function () use ($request, $project, $input): array {
                $current = $this->data->access($request, $project, 'manager', lock: true);
                $changes = $this->data->difference((array) $current, $input);
                if ($changes) {
                    DB::table('projects')->where('id', $project)->update($input + ['updated_at' => now()]);
                    $this->data->audit($project, $request->user()->id, 'project', $project, 'updated', $changes);
                }

                return $this->data->project($this->data->access($request, $project));
            });
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['key' => ['Ya existe un proyecto con esa clave.']]);
        }

        return response()->json($resource);
    }

    public function destroy(Request $request, int $project): Response
    {
        DB::transaction(function () use ($request, $project): void {
            $this->data->access($request, $project, 'manager', lock: true);
            DB::table('projects')->where('id', $project)->delete();
        });

        return response()->noContent();
    }

    public function saveMember(Request $request, int $project): JsonResponse
    {
        $this->data->access($request, $project, 'manager');
        if (is_string($request->input('email'))) {
            $request->merge(['email' => mb_strtolower(trim($request->input('email')))]);
        }
        $input = $request->validate([
            'user_id' => ['required_without:email', 'prohibits:email', 'nullable', 'integer', 'min:1'],
            'email' => ['required_without:user_id', 'prohibits:user_id', 'nullable', 'email', 'max:254'],
            'role' => ['required', Rule::in(ProjectData::PROJECT_ROLES)],
        ]);

        [$member, $created] = DB::transaction(function () use ($request, $project, $input): array {
            $this->data->access($request, $project, 'manager', lock: true);
            $userQuery = User::query()->where('active', true);
            $target = isset($input['user_id'])
                ? $userQuery->find($input['user_id'])
                : $userQuery->where('email', $input['email'])->first();
            if (! $target) {
                throw ValidationException::withMessages(['user_id' => ['No se encontró una cuenta activa.']]);
            }

            $membership = DB::table('project_user')->where('project_id', $project)->where('user_id', $target->id);
            $current = $membership->first();
            $this->preserveManager($project, $current, $input['role']);
            if ($current === null) {
                DB::table('project_user')->insert([
                    'project_id' => $project,
                    'user_id' => $target->id,
                    'role' => $input['role'],
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
                $this->data->audit($project, $request->user()->id, 'member', $target->id, 'created', ['role' => $input['role']]);
            } elseif ($current->role !== $input['role']) {
                $membership->update(['role' => $input['role'], 'updated_at' => now()]);
                $this->data->audit($project, $request->user()->id, 'member', $target->id, 'updated', [
                    'role' => ['before' => $current->role, 'after' => $input['role']],
                ]);
            }

            return [
                $this->data->member($this->data->members($project)->where('project_user.user_id', $target->id)->first()),
                $current === null,
            ];
        });

        return response()->json($member, $created ? 201 : 200);
    }

    public function removeMember(Request $request, int $project, int $user): Response
    {
        DB::transaction(function () use ($request, $project, $user): void {
            $this->data->access($request, $project, 'manager', lock: true);
            $membership = DB::table('project_user')->where('project_id', $project)->where('user_id', $user);
            $current = $membership->first();
            abort_unless($current, 404, 'Miembro no encontrado.');
            $this->preserveManager($project, $current);
            $membership->delete();

            $actor = (int) $request->user()->id;
            $assigned = DB::table('issues')->where('project_id', $project)->where('assignee_id', $user);
            $ids = (clone $assigned)->pluck('id');
            $assigned->update(['assignee_id' => null, 'updated_at' => now()]);
            foreach ($ids as $issue) {
                $this->data->audit($project, $actor, 'issue', $issue, 'updated', [
                    'assignee_id' => ['before' => $user, 'after' => null],
                ]);
            }
            $this->data->audit($project, $actor, 'member', $user, 'deleted', ['role' => $current->role]);
        });

        return response()->noContent();
    }

    public function createSprint(Request $request, int $project): JsonResponse
    {
        $this->data->access($request, $project, 'editor');
        $input = $this->sprintInput($request, true);

        $sprint = DB::transaction(function () use ($request, $project, $input): array {
            $this->data->access($request, $project, 'editor', lock: true);
            $this->data->validDates($input['start_date'] ?? null, $input['end_date'] ?? null, 'end_date');
            $id = DB::table('sprints')->insertGetId($input + [
                'project_id' => $project,
                'status' => 'planned',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $this->data->audit($project, $request->user()->id, 'sprint', $id, 'created', ['name' => $input['name']]);

            return $this->data->sprint($this->findSprint($project, $id));
        });

        return response()->json($sprint, 201);
    }

    public function updateSprint(Request $request, int $project, int $sprint): JsonResponse
    {
        $this->data->access($request, $project, 'editor');
        $input = $this->sprintInput($request, false);
        $resource = DB::transaction(function () use ($request, $project, $sprint, $input): array {
            $this->data->access($request, $project, 'editor', lock: true);
            $current = $this->findSprint($project, $sprint);
            $merged = $input + (array) $current;
            $this->data->validDates($merged['start_date'], $merged['end_date'], 'end_date');
            $changes = $this->data->difference((array) $current, $input);
            if ($changes) {
                DB::table('sprints')->where('project_id', $project)->where('id', $sprint)
                    ->update($input + ['updated_at' => now()]);
                $this->data->audit($project, $request->user()->id, 'sprint', $sprint, 'updated', $changes);
            }

            return $this->data->sprint($this->findSprint($project, $sprint));
        });

        return response()->json($resource);
    }

    public function deleteSprint(Request $request, int $project, int $sprint): Response
    {
        DB::transaction(function () use ($request, $project, $sprint): void {
            $this->data->access($request, $project, 'editor', lock: true);
            $current = $this->findSprint($project, $sprint);
            $actor = $request->user()->id;
            $assigned = DB::table('issues')->where('project_id', $project)->where('sprint_id', $sprint);
            $ids = (clone $assigned)->pluck('id');
            $assigned->update(['sprint_id' => null, 'updated_at' => now()]);
            foreach ($ids as $issue) {
                $this->data->audit($project, $actor, 'issue', $issue, 'updated', [
                    'sprint_id' => ['before' => $sprint, 'after' => null],
                ]);
            }
            DB::table('sprints')->where('project_id', $project)->where('id', $sprint)->delete();
            $this->data->audit($project, $actor, 'sprint', $sprint, 'deleted', ['name' => $current->name]);
        });

        return response()->noContent();
    }

    private function projectInput(Request $request, ?int $project = null): array
    {
        if (is_string($request->input('key'))) {
            $request->merge(['key' => strtoupper(trim($request->input('key')))]);
        }
        $required = $project === null ? 'required' : 'sometimes';
        $unique = Rule::unique('projects', 'key');
        if ($project !== null) {
            $unique->ignore($project);
        }

        return $request->validate([
            'key' => [$required, 'required', 'string', 'regex:/\A[A-Z][A-Z0-9]{1,9}\z/', $unique],
            'name' => [$required, 'required', 'string', 'max:120'],
            'description' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'color' => ['sometimes', 'required', 'string', 'regex:/\A#[0-9A-Fa-f]{6}\z/'],
            'budget' => ['sometimes', 'required', 'numeric', 'decimal:0,2', 'min:0', 'max:999999999.99'],
            'revenue' => ['sometimes', 'required', 'numeric', 'decimal:0,2', 'min:0', 'max:999999999.99'],
            'hourly_cost' => ['sometimes', 'required', 'numeric', 'decimal:0,2', 'min:0', 'max:999999.99'],
        ]);
    }

    private function sprintInput(Request $request, bool $create): array
    {
        return $request->validate([
            'name' => [$create ? 'required' : 'sometimes', 'required', 'string', 'max:120'],
            'goal' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'status' => ['sometimes', 'required', Rule::in(ProjectData::SPRINT_STATUSES)],
            'start_date' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'after_or_equal:0001-01-01'],
            'end_date' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'after_or_equal:0001-01-01'],
        ]);
    }

    private function findSprint(int $project, int $id): stdClass
    {
        $sprint = DB::table('sprints')->where('project_id', $project)->where('id', $id)->first();
        abort_unless($sprint, 404, 'Sprint no encontrado.');

        return $sprint;
    }

    private function preserveManager(int $project, ?stdClass $membership, ?string $role = null): void
    {
        if ($membership?->role !== 'manager' || $role === 'manager') {
            return;
        }
        $hasManager = DB::table('project_user')->join('users', 'users.id', '=', 'project_user.user_id')
            ->where('project_id', $project)->where('project_user.role', 'manager')
            ->where('user_id', '!=', $membership->user_id)->where('users.active', true)->exists();
        if (! $hasManager) {
            throw ValidationException::withMessages(['role' => ['El proyecto debe conservar un responsable activo.']]);
        }
    }
}
