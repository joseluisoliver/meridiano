<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Database\Seeders\DemoSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

final class ProjectSchemaTest extends TestCase
{
    use RefreshDatabase;

    public function test_demo_seed_is_opt_in_and_leaves_existing_work_untouched(): void
    {
        config(['meridiano.demo_seed' => false]);
        $this->seed(DatabaseSeeder::class);
        $this->assertDatabaseCount('users', 0);

        config(['meridiano.demo_seed' => true]);
        $this->seed(DatabaseSeeder::class);

        $account = User::where('email', 'admin@meridiano.test')->firstOrFail();
        $this->assertTrue(Hash::check('MeridianoDemo2026!', $account->password));
        $this->assertArrayNotHasKey('password', $account->toArray());
        $this->assertSame('admin', $account->role);
        $this->assertDatabaseCount('projects', 3);
        $this->assertDatabaseCount('issues', 20);
        $this->assertDatabaseCount('issue_dependencies', 10);

        DB::table('projects')->where('key', 'ATL')->update(['name' => 'Atlas actual']);
        $this->seed(DatabaseSeeder::class);

        $this->assertDatabaseHas('projects', ['key' => 'ATL', 'name' => 'Atlas actual']);
        $this->assertDatabaseCount('projects', 3);
    }

    public function test_database_rejects_dependency_between_projects(): void
    {
        $this->seedDemo();

        $atlas = DB::table('projects')->where('key', 'ATL')->value('id');
        $boreal = DB::table('projects')->where('key', 'BOR')->value('id');
        $atlasTask = DB::table('issues')->where(['project_id' => $atlas, 'number' => 3])->value('id');
        $borealTask = DB::table('issues')->where(['project_id' => $boreal, 'number' => 2])->value('id');

        $this->expectException(QueryException::class);

        DB::transaction(fn () => DB::table('issue_dependencies')->insert([
            'project_id' => $atlas,
            'issue_id' => $atlasTask,
            'depends_on_id' => $borealTask,
            'created_at' => now(),
            'updated_at' => now(),
        ]));
    }

    public function test_deleting_a_project_cascades_through_its_operational_records(): void
    {
        $this->seedDemo();

        $atlas = DB::table('projects')->where('key', 'ATL')->value('id');
        $task = DB::table('issues')->where(['project_id' => $atlas, 'number' => 3])->value('id');

        DB::table('projects')->where('id', $atlas)->delete();

        foreach (['issues', 'sprints', 'project_user', 'issue_dependencies', 'audit_logs'] as $table) {
            $this->assertDatabaseMissing($table, ['project_id' => $atlas]);
        }
        $this->assertDatabaseMissing('work_logs', ['issue_id' => $task]);
        $this->assertDatabaseHas('projects', ['key' => 'BOR']);
        $this->assertDatabaseCount('users', 4);
    }

    public function test_postgresql_enforces_the_project_for_sprint_and_parent_references(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            $this->markTestSkipped('Las claves foráneas compuestas de sprint y padre se comprueban en PostgreSQL.');
        }

        $this->seedDemo();
        $atlas = DB::table('projects')->where('key', 'ATL')->value('id');
        $boreal = DB::table('projects')->where('key', 'BOR')->value('id');
        $borealEpic = DB::table('issues')->where(['project_id' => $boreal, 'number' => 1])->value('id');
        $borealSprint = DB::table('sprints')->where(['project_id' => $boreal, 'status' => 'active'])->value('id');

        foreach (['parent_id' => $borealEpic, 'sprint_id' => $borealSprint] as $column => $value) {
            try {
                DB::transaction(fn () => DB::table('issues')
                    ->where(['project_id' => $atlas, 'number' => 3])
                    ->update([$column => $value]));
                $this->fail("La base de datos aceptó una referencia ajena en {$column}.");
            } catch (QueryException $exception) {
                $this->assertSame('23503', $exception->errorInfo[0]);
            }
        }
    }

    private function seedDemo(): void
    {
        config(['meridiano.demo_seed' => true]);
        $this->seed(DemoSeeder::class);
    }
}
