<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $postgres = DB::getDriverName() === 'pgsql';

        Schema::create('issues', function (Blueprint $table) use ($postgres): void {
            $table->id();
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            $table->foreignId('sprint_id')->nullable();
            $table->foreignId('parent_id')->nullable();
            $table->foreignId('assignee_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('reporter_id')->nullable()->constrained('users')->nullOnDelete();
            $table->unsignedInteger('number');
            $table->string('type', 12)->default('task');
            $table->string('title', 255);
            $table->text('description')->nullable();
            $table->string('status', 16)->default('todo');
            $table->string('priority', 12)->default('medium');
            $table->decimal('estimate_hours', 10, 2)->default(0);
            $table->date('start_date')->nullable();
            $table->date('due_date')->nullable();
            $table->unsignedInteger('position')->default(0);
            $table->timestamps();
            $table->unique(['project_id', 'number']);
            $table->unique(['project_id', 'id']);
            $table->index(['project_id', 'status', 'position']);
            $table->index(['project_id', 'sprint_id']);
            $table->index(['parent_id']);
            $table->index(['assignee_id']);

            if (! $postgres) {
                $table->foreign('sprint_id')->references('id')->on('sprints')->nullOnDelete();
                $table->foreign('parent_id')->references('id')->on('issues')->nullOnDelete();
            }
        });

        if ($postgres) {
            DB::statement('ALTER TABLE issues ADD CONSTRAINT issues_sprint_project_fk FOREIGN KEY (project_id, sprint_id) REFERENCES sprints (project_id, id) ON DELETE SET NULL (sprint_id)');
            DB::statement('ALTER TABLE issues ADD CONSTRAINT issues_parent_project_fk FOREIGN KEY (project_id, parent_id) REFERENCES issues (project_id, id) ON DELETE SET NULL (parent_id)');
            DB::statement("ALTER TABLE issues ADD CONSTRAINT issues_type_valid CHECK (type IN ('epic', 'task', 'subtask'))");
            DB::statement("ALTER TABLE issues ADD CONSTRAINT issues_status_valid CHECK (status IN ('todo', 'in_progress', 'review', 'done'))");
            DB::statement("ALTER TABLE issues ADD CONSTRAINT issues_priority_valid CHECK (priority IN ('low', 'medium', 'high', 'urgent'))");
            DB::statement('ALTER TABLE issues ADD CONSTRAINT issues_values_valid CHECK (number > 0 AND position >= 0 AND estimate_hours >= 0 AND parent_id <> id)');
            DB::statement('ALTER TABLE issues ADD CONSTRAINT issues_date_order CHECK (start_date <= due_date)');
        }

        Schema::create('issue_dependencies', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            $table->unsignedBigInteger('issue_id');
            $table->unsignedBigInteger('depends_on_id');
            $table->timestamps();
            $table->foreign(['project_id', 'issue_id'])->references(['project_id', 'id'])->on('issues')->cascadeOnDelete();
            $table->foreign(['project_id', 'depends_on_id'])->references(['project_id', 'id'])->on('issues')->cascadeOnDelete();
            $table->unique(['project_id', 'issue_id', 'depends_on_id'], 'issue_dependencies_unique_edge');
            $table->index(['project_id', 'depends_on_id']);
        });

        Schema::create('work_logs', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('issue_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->decimal('hours', 8, 2);
            $table->date('work_date');
            $table->text('note')->nullable();
            $table->decimal('hourly_cost', 10, 2);
            $table->timestamps();
            $table->index(['issue_id', 'work_date']);
            $table->index(['user_id', 'work_date']);
        });

        Schema::create('audit_logs', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('project_id')->nullable()->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('entity_type', 40);
            $table->unsignedBigInteger('entity_id')->nullable();
            $table->string('action', 50);
            $table->jsonb('changes');
            $table->timestamps();
            $table->index(['project_id', 'created_at', 'id']);
            $table->index(['entity_type', 'entity_id']);
        });

        if ($postgres) {
            DB::statement('ALTER TABLE issue_dependencies ADD CONSTRAINT issue_dependencies_distinct_endpoints CHECK (issue_id <> depends_on_id)');
            DB::statement('ALTER TABLE work_logs ADD CONSTRAINT work_logs_values_valid CHECK (hours > 0 AND hours <= 24 AND hourly_cost >= 0)');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('audit_logs');
        Schema::dropIfExists('work_logs');
        Schema::dropIfExists('issue_dependencies');
        Schema::dropIfExists('issues');
    }
};
