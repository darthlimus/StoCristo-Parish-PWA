<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Application extends Model
{
    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'archived' => 'boolean',
            'details' => 'array',
            'documents' => 'array',
            'missing_documents' => 'array',
            'payment_proof' => 'array',
            'payment_confirmed' => 'boolean',
            'payment_reupload_requested' => 'boolean',
            'attendance_confirmed' => 'boolean',
            'reschedule_requested' => 'boolean',
            'status_history' => 'array',
            'certificate_uploaded' => 'boolean',
            'digital_certificate' => 'array',
            'completed_at' => 'datetime',
            'archived_at' => 'datetime',
            'submitted_at' => 'datetime',
        ];
    }
}