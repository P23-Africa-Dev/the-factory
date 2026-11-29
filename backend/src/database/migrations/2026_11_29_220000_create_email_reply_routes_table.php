<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Reply addresses for CRM email sent "via Factory23": each platform-sent email
 * goes out from r-{token}@<reply domain>, so a reply that ignores Reply-To still
 * reaches us (Resend inbound) and can be filed with the right lead and account.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('email_reply_routes', function (Blueprint $table): void {
            $table->id();
            $table->string('token', 64)->unique();
            $table->foreignId('company_id')->constrained()->cascadeOnDelete();
            $table->foreignId('email_account_id')->nullable()->constrained('email_accounts')->nullOnDelete();
            // CRM message id of the sent email: "platform-<Message-ID>".
            $table->string('provider_message_id');
            $table->string('message_id_header');
            $table->timestamps();

            $table->index(['company_id', 'provider_message_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('email_reply_routes');
    }
};
