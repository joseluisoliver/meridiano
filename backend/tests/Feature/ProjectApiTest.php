<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

final class ProjectApiTest extends TestCase
{
    use RefreshDatabase;

    private const PASSWORD = 'a-strong-password!';

    public function test_cookie_login_user_management_and_last_admin_protection(): void
    {
        $admin = $this->account('admin@example.test', 'admin');
        $this->getJson('/api/me')->assertUnauthorized();
        $this->getJson('/api/csrf')->assertOk()->assertJsonStructure(['token']);
        $this->postJson('/api/login', ['email' => $admin->email, 'password' => 'incorrect'])->assertUnprocessable();
        $this->postJson('/api/login', ['email' => strtoupper($admin->email), 'password' => self::PASSWORD])
            ->assertOk()->assertJsonPath('user.id', $admin->id)->assertJsonMissingPath('user.password');
        $this->getJson('/api/me')->assertOk()->assertJsonPath('user.role', 'admin');
        $new = $this->postJson('/api/users', [
            'name' => 'Nuevo usuario',
            'email' => 'MEMBER@example.test',
            'password' => self::PASSWORD,
            'role' => 'member',
        ])->assertCreated()->assertJsonPath('email', 'member@example.test')->json('id');
        $this->patchJson('/api/users/'.$admin->id, ['active' => false])->assertUnprocessable();
        $this->patchJson('/api/users/'.$new, ['active' => false])->assertOk()->assertJsonPath('active', false);
        $this->postJson('/api/logout')->assertNoContent();
        $this->getJson('/api/me')->assertUnauthorized();
        $this->postJson('/api/login', ['email' => 'member@example.test', 'password' => self::PASSWORD])
            ->assertUnprocessable();
    }

    public function test_project_roles_scope_records_and_protect_work_logs(): void
    {
        $manager = $this->account('manager@example.test');
        $editor = $this->account('editor@example.test');
        $viewer = $this->account('viewer@example.test');
        $outside = $this->account('outside@example.test');
        $project = $this->project($manager, 'SAFE');
        $other = $this->project($outside, 'OTHER');
        $foreignIssue = $this->issue($other, 'Other scope')->json('id');
        $this->asUser($manager);
        $this->postJson($project.'/members', ['email' => $editor->email, 'role' => 'editor'])->assertCreated();
        $this->postJson($project.'/members', ['user_id' => $viewer->id, 'role' => 'viewer'])->assertCreated();
        $this->postJson($project.'/members', ['user_id' => $manager->id, 'role' => 'viewer'])->assertUnprocessable();
        $issue = $this->issue($project, 'Protected log')->json('id');
        $entry = $this->postJson($project.'/issues/'.$issue.'/time-entries', [
            'hours' => 1.5, 'work_date' => '2025-01-02', 'note' => 'Review',
        ])->assertCreated()->json('id');
        $this->asUser($editor)->deleteJson($project.'/time-entries/'.$entry)->assertForbidden();
        $this->deleteJson($project.'/issues/'.$issue)->assertForbidden();
        $this->patchJson($project.'/issues/'.$foreignIssue, ['title' => 'Invalid scope'])->assertNotFound();
        $this->postJson($project.'/issues/'.$issue.'/dependencies', ['depends_on_id' => $foreignIssue])->assertNotFound();
        $this->getJson($other.'/workspace')->assertNotFound();
        $this->getJson('/api/users')->assertForbidden();
        $this->asUser($viewer)->getJson($project.'/workspace')->assertOk()->assertJsonPath('project.role', 'viewer');
        $this->postJson($project.'/issues', ['title' => 'No permission'])->assertForbidden();
        $this->asUser($manager)->deleteJson($project.'/time-entries/'.$entry)->assertNoContent();
        $this->deleteJson($project.'/issues/'.$issue)->assertNoContent();
    }

    public function test_updates_hierarchy_sprints_kanban_and_history(): void
    {
        $project = $this->project($this->account('planning@example.test'), 'PLAN');
        $sprint = $this->postJson($project.'/sprints', [
            'name' => 'November cycle', 'start_date' => '2025-11-01', 'end_date' => '2025-11-14', 'status' => 'active',
        ])->assertCreated()->json('id');
        $epic = $this->issue($project, 'Roadmap', ['type' => 'epic'])->json('id');
        $task = $this->issue($project, '001', ['type' => 'task', 'parent_id' => $epic, 'sprint_id' => $sprint])->json('id');
        $subtask = $this->issue($project, 'Test', ['type' => 'subtask', 'parent_id' => $task])->json('id');
        $other = $this->issue($project, 'Review ahead', ['status' => 'review'])->json('id');
        $this->patchJson($project.'/issues/'.$task, ['title' => '01', 'status' => 'review', 'before_id' => $other])
            ->assertOk()->assertJsonPath('status', 'review')->assertJsonPath('title', '01');
        $this->patchJson($project.'/issues/'.$subtask, ['parent_id' => $epic])->assertUnprocessable();
        $this->deleteJson($project.'/issues/'.$task)->assertUnprocessable();
        $this->postJson($project.'/issues/'.$task.'/dependencies', ['depends_on_id' => $subtask])->assertCreated();
        $this->postJson($project.'/issues/'.$subtask.'/dependencies', ['depends_on_id' => $task])->assertUnprocessable();
        $this->patchJson($project.'/sprints/'.$sprint, ['status' => 'closed'])->assertOk();
        $this->patchJson($project.'/issues/'.$other, ['sprint_id' => $sprint])->assertUnprocessable();
        $workspace = $this->getJson($project.'/workspace')->assertOk()->json();
        $positions = array_column($workspace['issues'], 'position', 'id');
        self::assertLessThan($positions[$other], $positions[$task]);
        $this->getJson($project.'/history')->assertOk()->assertJsonFragment([
            'title' => ['before' => '001', 'after' => '01'],
        ]);
        $this->deleteJson($project.'/sprints/'.$sprint)->assertNoContent();
        $this->assertDatabaseHas('issues', ['id' => $task, 'sprint_id' => null]);
    }

    public function test_roundtrips_json_csv_and_rejects_invalid_imports_atomically(): void
    {
        $manager = $this->account('transfer@example.test');
        $source = $this->project($manager, 'SRC');
        $destination = $this->project($manager, 'TARGET');
        $sprint = $this->postJson($source.'/sprints', ['name' => 'Iteration'])->assertCreated()->json('id');
        $epic = $this->issue($source, '=Expense planning', ['type' => 'epic'])->json('id');
        $task = $this->issue($source, 'Development', ['sprint_id' => $sprint, 'parent_id' => $epic])->json('id');
        $this->postJson($source.'/issues/'.$task.'/dependencies', ['depends_on_id' => $epic])->assertCreated();
        $this->postJson($source.'/issues/'.$task.'/time-entries', ['hours' => 2, 'work_date' => '2025-01-01'])->assertCreated();
        $archive = $this->getJson($source.'/export?format=json')->assertOk()->json();
        $this->postJson($destination.'/import', ['format' => 'json', 'data' => json_encode($archive, JSON_THROW_ON_ERROR)])
            ->assertCreated()->assertExactJson(['issues_created' => 2, 'sprints_created' => 1, 'dependencies_created' => 1, 'time_entries_created' => 1]);
        $this->getJson($destination.'/workspace')->assertOk()->assertJsonPath('project.key', 'TARGET')
            ->assertJsonPath('metrics.actual_hours', 2);

        $csv = $this->get($source.'/export?format=csv')->assertOk()->streamedContent();
        self::assertStringContainsString("'=Expense planning", $csv);
        $this->postJson($destination.'/import', ['format' => 'csv', 'data' => $csv])->assertCreated()
            ->assertJsonPath('issues_created', 2)->assertJsonPath('dependencies_created', 1);
        $this->assertDatabaseHas('issues', ['title' => '=Expense planning', 'number' => 3]);

        $before = DB::table('issues')->count();
        $this->postJson($destination.'/import', ['format' => 'csv', 'data' => "key,title,type,parent_key\nX,Subtask,subtask,ABSENT"])
            ->assertUnprocessable();
        self::assertSame($before, DB::table('issues')->count());
        $this->getJson($destination.'/workspace')->assertOk()->assertJsonPath('history.0.entity_type', 'import');
    }

    public function test_password_changes_reject_existing_sessions(): void
    {
        $user = $this->account('session@example.test');
        $this->postJson('/api/login', ['email' => $user->email, 'password' => self::PASSWORD])->assertOk();
        $this->getJson('/api/me')->assertOk();

        $user->forceFill(['password' => 'changed-passphrase!'])->save();
        // Recreate the guard as a new PHP request would, leaving the original session intact.
        app('auth')->forgetGuards();
        $this->getJson('/api/me')->assertUnauthorized();
    }

    public function test_work_dates_follow_the_configured_business_timezone(): void
    {
        $project = $this->project($this->account('timezone@example.test'), 'ZONE');
        $issue = $this->issue($project, 'Midnight entry')->json('id');
        config(['meridiano.timezone' => 'Europe/Madrid']);
        $this->travelTo(\Illuminate\Support\Carbon::parse('2025-01-01 23:30:00', 'UTC'), function () use ($project, $issue): void {
            $endpoint = $project.'/issues/'.$issue.'/time-entries';
            $this->postJson($endpoint, ['hours' => 1, 'work_date' => '2025-01-02'])->assertCreated();
            $this->postJson($endpoint, ['hours' => 1, 'work_date' => '2025-01-03'])->assertUnprocessable();
        });
    }

    public function test_work_logs_use_the_rate_at_the_time_of_entry(): void
    {
        $project = $this->project($this->account('finances@example.test'), 'FIN', 40);
        $issue = $this->issue($project, 'Install controls', ['estimate_hours' => 3])->json('id');
        $this->postJson($project.'/issues/'.$issue.'/time-entries', ['hours' => 2.5, 'work_date' => '2025-01-01'])->assertCreated();
        $this->patchJson($project, ['hourly_cost' => 50])->assertOk();
        $this->postJson($project.'/issues/'.$issue.'/time-entries', ['hours' => 2, 'work_date' => '2025-01-01'])->assertCreated();
        $this->getJson($project.'/workspace')->assertOk()
            ->assertJsonPath('metrics.actual_hours', 4.5)->assertJsonPath('metrics.variance_hours', 1.5)
            ->assertJsonPath('metrics.cost', 200)->assertJsonPath('issues.0.actual_hours', 4.5);
    }

    private function asUser(User $user): self
    {
        return $this->actingAs($user)->withSession(['password_hash_web' => null]);
    }

    private function account(string $email, string $role = 'member'): User
    {
        $user = new User;
        $user->forceFill([
            'email' => $email,
            'name' => $email,
            'password' => self::PASSWORD,
            'active' => true,
            'role' => $role,
        ])->save();

        return $user;
    }

    private function project(User $owner, string $key, int $hourlyCost = 25): string
    {
        $id = $this->asUser($owner)->postJson('/api/projects', [
            'key' => $key,
            'name' => $key,
            'hourly_cost' => $hourlyCost,
        ])->assertCreated()->json('id');

        return '/api/projects/'.$id;
    }

    private function issue(string $project, string $title, array $fields = []): \Illuminate\Testing\TestResponse
    {
        return $this->postJson($project.'/issues', ['title' => $title] + $fields)->assertCreated();
    }
}
