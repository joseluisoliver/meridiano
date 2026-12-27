<?php

use App\Http\Controllers\AccountController;
use App\Http\Controllers\IssueController;
use App\Http\Controllers\ProjectController;
use App\Http\Controllers\ProjectTransferController;
use App\Http\Middleware\RejectNulInput;
use Illuminate\Support\Facades\Route;

foreach (['project', 'issue', 'sprint', 'entry', 'dependency', 'user'] as $parameter) {
    Route::pattern($parameter, '[1-9][0-9]{0,15}');
}

Route::prefix('api')->middleware(RejectNulInput::class)->group(function (): void {
    Route::get('/csrf', [AccountController::class, 'csrf']);
    Route::post('/login', [AccountController::class, 'login'])->middleware('throttle:30,1');

    Route::middleware(['active-user', 'auth.session'])->group(function (): void {
        Route::get('/me', [AccountController::class, 'me']);
        Route::post('/logout', [AccountController::class, 'logout']);
        Route::get('/users', [AccountController::class, 'index']);
        Route::post('/users', [AccountController::class, 'store']);
        Route::patch('/users/{user}', [AccountController::class, 'update']);

        Route::get('/projects', [ProjectController::class, 'index']);
        Route::post('/projects', [ProjectController::class, 'store']);

        Route::prefix('projects/{project}')->group(function (): void {
            Route::get('/', [ProjectController::class, 'show']);
            Route::patch('/', [ProjectController::class, 'update']);
            Route::delete('/', [ProjectController::class, 'destroy']);
            Route::get('/workspace', [ProjectController::class, 'workspace']);
            Route::get('/history', [ProjectController::class, 'history']);
            Route::post('/members', [ProjectController::class, 'saveMember']);
            Route::delete('/members/{user}', [ProjectController::class, 'removeMember']);
            Route::post('/sprints', [ProjectController::class, 'createSprint']);
            Route::patch('/sprints/{sprint}', [ProjectController::class, 'updateSprint']);
            Route::delete('/sprints/{sprint}', [ProjectController::class, 'deleteSprint']);
            Route::post('/issues', [IssueController::class, 'store']);
            Route::patch('/issues/{issue}', [IssueController::class, 'update']);
            Route::delete('/issues/{issue}', [IssueController::class, 'destroy']);
            Route::post('/issues/{issue}/time-entries', [IssueController::class, 'logTime']);
            Route::delete('/time-entries/{entry}', [IssueController::class, 'deleteTime']);
            Route::post('/issues/{issue}/dependencies', [IssueController::class, 'addDependency']);
            Route::delete('/dependencies/{dependency}', [IssueController::class, 'deleteDependency']);
            Route::post('/import', [ProjectTransferController::class, 'import']);
            Route::get('/export', [ProjectTransferController::class, 'export']);
        });
    });
});
