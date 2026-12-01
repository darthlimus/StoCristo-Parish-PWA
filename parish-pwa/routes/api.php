<?php

use App\Http\Controllers\Api\ParishSyncController;
use Illuminate\Support\Facades\Route;

Route::get('/applications', [ParishSyncController::class, 'indexApplications']);
Route::post('/applications', [ParishSyncController::class, 'storeApplication']);
Route::patch('/applications/{referenceId}', [ParishSyncController::class, 'updateApplication']);

Route::get('/notifications', [ParishSyncController::class, 'indexNotifications']);
Route::post('/notifications', [ParishSyncController::class, 'storeNotification']);