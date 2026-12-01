<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Application;
use App\Models\Notification;
use Illuminate\Http\Request;

class ParishSyncController extends Controller
{
    public function indexApplications()
    {
        return response()->json([
            'data' => Application::orderByDesc('id')->get(),
        ]);
    }

    public function storeApplication(Request $request)
    {
        $validated = $request->validate([
            'reference_id' => 'required|string',
            'sacrament_type' => 'required|string',
        ]);

        $app = Application::updateOrCreate(
            ['reference_id' => $validated['reference_id']],
            $request->all()
        );

        return response()->json(['data' => $app], 201);
    }

    public function updateApplication(Request $request, string $referenceId)
    {
        $app = Application::where('reference_id', $referenceId)->first();

        if (! $app) {
            $app = Application::create(array_merge(
                $request->all(),
                ['reference_id' => $referenceId]
            ));
        } else {
            $app->update($request->except(['id', 'reference_id']));
        }

        return response()->json(['data' => $app]);
    }

    public function indexNotifications(Request $request)
    {
        $query = Notification::orderByDesc('id');

        if ($request->filled('user_id')) {
            $query->where('user_id', $request->query('user_id'));
        }

        return response()->json([
            'data' => $query->get(),
        ]);
    }

    public function storeNotification(Request $request)
    {
        $request->validate([
            'user_id' => 'required|string',
            'title' => 'required|string',
            'message' => 'required|string',
        ]);

        $notif = Notification::create($request->all());

        return response()->json(['data' => $notif], 201);
    }
}