<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // "Need help paying? Contact Factory23" requests from workspace owners
        // and admins, followed up from the control dashboard.
        Schema::create('payment_support_requests', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('company_id')->constrained()->cascadeOnDelete();
            $table->foreignId('requested_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('reason', 40);
            $table->text('message')->nullable();
            $table->string('status', 20)->default('open')->index();
            // Billing snapshot at the time of the request.
            $table->string('subscription_status', 30)->nullable();
            $table->string('plan_key', 60)->nullable();
            $table->string('billing_interval', 20)->nullable();
            $table->timestamp('period_ends_at')->nullable();
            $table->foreignId('handled_by_admin_id')->nullable()->constrained('admin_users')->nullOnDelete();
            $table->text('admin_notes')->nullable();
            $table->timestamp('resolved_at')->nullable();
            $table->timestamps();

            $table->index(['company_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payment_support_requests');
    }
};
