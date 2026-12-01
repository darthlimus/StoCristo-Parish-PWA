<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('parish_users', function (Blueprint $table) {
            $table->id();
            $table->string('uuid')->unique()->nullable();
            $table->string('full_name')->nullable();
            $table->string('email')->unique();
            $table->string('password');
            $table->string('role')->default('parishioner')->index();
            $table->timestamps();
        });

        Schema::create('applications', function (Blueprint $table) {
            $table->id();
            $table->string('reference_id')->unique()->index();
            $table->string('user_id')->nullable()->index();
            $table->string('applicant_name')->nullable();
            $table->string('applicant_email')->nullable();
            $table->string('sacrament_type')->index();
            $table->string('status')->default('Pending')->index();
            $table->boolean('archived')->default(false)->index();
            $table->string('preferred_date')->nullable();
            $table->string('target_date')->nullable();
            $table->string('confirmed_date')->nullable();
            $table->string('confirmed_time')->nullable();
            $table->string('seminar_or_interview_date')->nullable();
            $table->jsonb('details')->default('{}');
            $table->jsonb('documents')->default('[]');
            $table->jsonb('missing_documents')->default('[]');
            $table->jsonb('payment_proof')->nullable();
            $table->boolean('payment_confirmed')->default(false);
            $table->boolean('payment_reupload_requested')->default(false);
            $table->text('payment_rejection_reason')->nullable();
            $table->string('assigned_priest')->nullable();
            $table->string('assigned_priest_uuid')->nullable();
            $table->boolean('attendance_confirmed')->default(false);
            $table->boolean('reschedule_requested')->default(false);
            $table->text('reschedule_reason')->nullable();
            $table->string('requested_new_date')->nullable();
            $table->text('admin_notes')->nullable();
            $table->jsonb('status_history')->default('[]');
            $table->boolean('certificate_uploaded')->default(false);
            $table->jsonb('digital_certificate')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('archived_at')->nullable();
            $table->timestamp('submitted_at')->nullable();
            $table->timestamps();
        });

        Schema::create('archived_applications', function (Blueprint $table) {
            $table->id();
            $table->string('original_app_id')->nullable()->index();
            $table->string('reference_id')->index();
            $table->string('user_id')->nullable()->index();
            $table->string('applicant_name')->nullable();
            $table->string('applicant_email')->nullable();
            $table->string('sacrament_type')->index();
            $table->string('status')->default('Completed');
            $table->boolean('archived')->default(true);
            $table->string('preferred_date')->nullable();
            $table->string('confirmed_date')->nullable();
            $table->string('confirmed_time')->nullable();
            $table->string('seminar_or_interview_date')->nullable();
            $table->jsonb('details')->default('{}');
            $table->jsonb('documents')->default('[]');
            $table->jsonb('status_history')->default('[]');
            $table->boolean('certificate_uploaded')->default(false);
            $table->jsonb('digital_certificate')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('archived_at')->nullable();
            $table->timestamps();
        });

        Schema::create('completed_applications', function (Blueprint $table) {
            $table->id();
            $table->string('original_id')->nullable()->index();
            $table->string('reference_id')->index();
            $table->string('user_id')->nullable()->index();
            $table->string('applicant_name')->nullable();
            $table->string('applicant_email')->nullable();
            $table->string('sacrament_type')->index();
            $table->string('status')->default('Completed');
            $table->boolean('archived')->default(true);
            $table->string('preferred_date')->nullable();
            $table->string('confirmed_date')->nullable();
            $table->string('confirmed_time')->nullable();
            $table->string('seminar_or_interview_date')->nullable();
            $table->jsonb('details')->default('{}');
            $table->jsonb('documents')->default('[]');
            $table->jsonb('status_history')->default('[]');
            $table->boolean('certificate_uploaded')->default(false);
            $table->jsonb('digital_certificate')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('archived_at')->nullable();
            $table->timestamps();
        });

        Schema::create('notifications', function (Blueprint $table) {
            $table->id();
            $table->string('user_id')->index();
            $table->string('reference_id')->nullable()->index();
            $table->string('title');
            $table->text('message');
            $table->string('category')->default('general');
            $table->boolean('is_read')->default(false)->index();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('notifications');
        Schema::dropIfExists('completed_applications');
        Schema::dropIfExists('archived_applications');
        Schema::dropIfExists('applications');
        Schema::dropIfExists('parish_users');
    }
};