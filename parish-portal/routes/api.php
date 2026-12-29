<?php

use App\Http\Controllers\Api\ParishSyncController;
use Illuminate\Support\Facades\Route;

Route::get('/users', [ParishSyncController::class, 'indexUsers']);
Route::post('/users', [ParishSyncController::class, 'storeUser']);

Route::get('/applications', [ParishSyncController::class, 'indexApplications']);
Route::post('/applications', [ParishSyncController::class, 'storeApplication']);
Route::patch('/applications/{referenceId}', [ParishSyncController::class, 'updateApplication']);

Route::get('/notifications', [ParishSyncController::class, 'indexNotifications']);
Route::post('/notifications', [ParishSyncController::class, 'storeNotification']);
Route::patch('/notifications/{id}/read', [ParishSyncController::class, 'markNotificationRead']);