<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Application;
use App\Models\Notification;
use Illuminate\Http\Request;

use App\Models\User;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class ParishSyncController extends Controller
{
private function normalizeApplicationPayload(Request $request): array
{
    $request->merge([
        'reference_id'      => $request->input('reference_id', $request->input('referenceId')),
        'user_id'           => $request->input('user_id', $request->input('userId')),
        'applicant_name'    => $request->input('applicant_name', $request->input('applicantName')),
        'applicant_email'   => $request->input('applicant_email', $request->input('applicantEmail')),
        'sacrament_type'    => $request->input('sacrament_type', $request->input('sacramentType')),
        'preferred_date'    => $request->input('preferred_date', $request->input('preferredDate')),
        'confirmed_date'    => $request->input('confirmed_date', $request->input('confirmedDate')),
        'confirmed_time'    => $request->input('confirmed_time', $request->input('confirmedTime')),
        'missing_documents' => $request->input('missing_documents', $request->input('missingDocuments')),
        'admin_notes'       => $request->input('admin_notes', $request->input('adminNotes')),
        'status_history'    => $request->input('status_history', $request->input('statusHistory')),
        'sync_status'       => $request->input('sync_status', $request->input('syncStatus')),
        'created_at'        => $request->input('created_at', $request->input('createdAt') ?? $request->input('submittedAt')),
    ]);

    return $request->validate([
        'reference_id'      => ['required', 'string', 'max:100'],
        'user_id'           => ['nullable', 'string', 'max:150'],
        'applicant_name'    => ['nullable', 'string', 'max:255'],
        'applicant_email'   => ['nullable', 'email', 'max:255'],
        'sacrament_type'    => ['required', 'string', 'max:100'],
        'status'            => ['nullable', 'string', 'max:100'],
        'preferred_date'    => ['nullable', 'string', 'max:50'],
        'confirmed_date'    => ['nullable', 'string', 'max:50'],
        'confirmed_time'    => ['nullable', 'string', 'max:50'],
        'details'           => ['nullable'],
        'documents'         => ['nullable'],
        'missing_documents' => ['nullable'],
        'admin_notes'       => ['nullable', 'string'],
        'status_history'    => ['nullable'],
        'sync_status'       => ['nullable', 'string', 'max:50'],
        'created_at'        => ['nullable', 'date'],
    ]);
}
public function indexApplications()
    {
        return response()->json([
            'data' => Application::orderByDesc('id')->get(),
        ]);
    }

public function storeApplication(Request $request)
{
    $validated = $this->normalizeApplicationPayload($request);
    $referenceId = $validated['reference_id'];

    // Drop nulls so PostgreSQL defaults are used and existing fields aren't wiped
    $values = collect($validated)
        ->except('reference_id')
        ->reject(fn ($v) => $v === null)
        ->all();

    if (! empty($values['created_at'])) {
        $values['created_at'] = \Illuminate\Support\Carbon::parse($values['created_at']);
    }

    try {
        $app = Application::updateOrCreate(
            ['reference_id' => $referenceId],
            $values
        );

        return response()->json(['data' => $app], 201);
    } catch (\Throwable $e) {
        \Illuminate\Support\Facades\Log::error('storeApplication failed', [
            'error' => $e->getMessage(),
            'reference_id' => $referenceId,
        ]);

        return response()->json([
            'message' => 'Database error while saving application',
            'error' => config('app.debug') ? $e->getMessage() : 'Server error',
        ], 500);
    }
}

    public function updateApplication(Request $request, string $referenceId)
    {
        $request->merge(['reference_id' => $referenceId]);
        $validated = $this->normalizeApplicationPayload($request);
        $values = collect($validated)->except(['id', 'reference_id'])->all();

        $app = Application::where('reference_id', $referenceId)->first();

        if (! $app) {
            $app = Application::create(array_merge(
                $values,
                ['reference_id' => $referenceId]
            ));
        } else {
            $app->update($values);
        }

        return response()->json(['data' => $app]);
    }

    public function indexNotifications(Request $request)
    {
        $query = Notification::orderByDesc('id');

        $userId = $request->query('user_id', $request->query('userId'));
        if ($userId !== null && $userId !== '') {
            $query->where('user_id', $userId);
        }

        return response()->json([
            'data' => $query->get(),
        ]);
    }

    public function storeNotification(Request $request)
    {
        $request->merge([
            'user_id'      => $request->input('user_id', $request->input('userId')),
            'reference_id' => $request->input('reference_id', $request->input('referenceId')),
            'is_read'      => $request->input('is_read', $request->input('isRead', false)),
        ]);

        $validated = $request->validate([
            'user_id'      => ['required', 'string', 'max:150'],
            'reference_id' => ['nullable', 'string', 'max:100'],
            'title'        => ['required', 'string', 'max:255'],
            'message'      => ['required', 'string'],
            'category'     => ['nullable', 'string', 'max:100'],
            'is_read'      => ['nullable', 'boolean'],
        ]);

        $notif = Notification::create($validated);

        return response()->json(['data' => $notif], 201);
    }

    public function markNotificationRead(string $id)
    {
        $notif = Notification::find($id);

        if (! $notif) {
            return response()->json(['message' => 'Notification not found'], 404);
        }

        $notif->update(['is_read' => true]);

        return response()->json(['data' => $notif]);
    }
public function indexUsers()
    {
        return response()->json([
            'data' => User::orderByDesc('id')->get(['id', 'uuid', 'full_name', 'email', 'role', 'created_at']),
        ]);
    }

    public function storeUser(Request $request)
    {
        $request->merge([
            'full_name' => $request->input('full_name', $request->input('fullName') ?? $request->input('name')),
            'uuid'      => $request->input('uuid', $request->input('user_uuid') ?? $request->input('id')),
        ]);

        $validated = $request->validate([
            'uuid'      => ['nullable', 'string', 'max:150'],
            'full_name' => ['required', 'string', 'max:255'],
            'email'     => ['required', 'email', 'max:255'],
            'role'      => ['nullable', 'string', 'max:100'],
        ]);

        $email = strtolower(trim($validated['email']));

        $values = [
            'uuid'      => $validated['uuid'] ?? null,
            'full_name' => $validated['full_name'],
            'role'      => $validated['role'] ?? 'parishioner',
            'password'  => Hash::make(Str::random(32)),
        ];

        $user = User::updateOrCreate(['email' => $email], $values);

        return response()->json([
            'data' => [
                'id'        => $user->id,
                'uuid'      => $user->uuid,
                'full_name' => $user->full_name,
                'email'     => $user->email,
                'role'      => $user->role,
            ],
        ], 201);
    }
}