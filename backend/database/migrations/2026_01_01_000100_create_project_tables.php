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
        Schema::create('projects', function (Blueprint $table): void {
            $table->id();
            $table->string('key', 12)->unique();
            $table->string('name', 160);
            $table->text('description')->nullable();
            $table->string('color', 7)->default('#6264E7');
            $table->decimal('budget', 12, 2)->default(0);
            $table->decimal('revenue', 12, 2)->default(0);
            $table->decimal('hourly_cost', 10, 2)->default(0);
            $table->unsignedInteger('next_issue_number')->default(1);
            $table->timestamps();
        });

        Schema::create('project_user', function (Blueprint $table): void {
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('role', 12);
            $table->timestamps();
            $table->primary(['project_id', 'user_id']);
            $table->index(['user_id', 'project_id']);
        });

        Schema::create('sprints', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            $table->string('name', 160);
            $table->text('goal')->nullable();
            $table->string('status', 12)->default('planned');
            $table->date('start_date')->nullable();
            $table->date('end_date')->nullable();
            $table->timestamps();
            $table->index(['project_id', 'status', 'start_date']);
            $table->unique(['project_id', 'id']);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE projects ADD CONSTRAINT projects_values_valid CHECK (budget >= 0 AND revenue >= 0 AND hourly_cost >= 0 AND next_issue_number > 0)');
            DB::statement("ALTER TABLE project_user ADD CONSTRAINT project_user_role_valid CHECK (role IN ('manager', 'editor', 'viewer'))");
            DB::statement("ALTER TABLE sprints ADD CONSTRAINT sprints_status_valid CHECK (status IN ('planned', 'active', 'closed'))");
            DB::statement('ALTER TABLE sprints ADD CONSTRAINT sprints_date_order CHECK (start_date <= end_date)');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('sprints');
        Schema::dropIfExists('project_user');
        Schema::dropIfExists('projects');
    }
};
