<?php

declare(strict_types=1);

namespace App\Services\Billing;

use App\Models\Company;
use App\Models\PaymentSupportRequest;
use App\Models\User;
use App\Notifications\PaymentSupportRequestedNotification;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification;
use Throwable;

class PaymentSupportRequestService
{
    /**
     * Record a payment help request and email the billing support inbox.
     *
     * A workspace with a request still open gets that request back instead of
     * a duplicate, so repeated taps do not flood the support inbox.
     *
     * @return array{request: PaymentSupportRequest, created: bool}
     */
    public function submit(Company $company, User $user, string $reason, ?string $message): array
    {
        $existing = $this->openRequestFor($company);

        if ($existing !== null) {
            return ['request' => $existing, 'created' => false];
        }

        $request = PaymentSupportRequest::query()->create([
            'company_id' => $company->id,
            'requested_by_user_id' => $user->id,
            'reason' => $reason,
            'message' => $message !== null && trim($message) !== '' ? trim($message) : null,
            'status' => PaymentSupportRequest::STATUS_OPEN,
            'subscription_status' => $company->subscription_status,
            'plan_key' => $company->subscription_plan_key ?? $company->assigned_plan_key,
            'billing_interval' => $company->subscription_billing_interval ?? $company->assigned_billing_interval,
            'period_ends_at' => $company->subscription_current_period_end,
        ]);

        try {
            Notification::route('mail', (string) config('billing.support_email'))
                ->notify(new PaymentSupportRequestedNotification($request));
        } catch (Throwable $e) {
            // The request is saved either way, so it still shows in the control dashboard.
            Log::error('billing.payment_support_request.email_failed', [
                'request_id' => $request->id,
                'company_id' => $company->id,
                'message' => $e->getMessage(),
            ]);
        }

        return ['request' => $request, 'created' => true];
    }

    public function openRequestFor(Company $company): ?PaymentSupportRequest
    {
        return PaymentSupportRequest::query()
            ->where('company_id', $company->id)
            ->where('status', '!=', PaymentSupportRequest::STATUS_RESOLVED)
            ->latest('id')
            ->first();
    }

    /**
     * @return array{id: int, status: string, reason: string, created_at: ?string}|null
     */
    public function snapshotFor(Company $company): ?array
    {
        $request = $this->openRequestFor($company);

        if ($request === null) {
            return null;
        }

        return [
            'id' => (int) $request->id,
            'status' => (string) $request->status,
            'reason' => (string) $request->reason,
            'created_at' => $request->created_at?->toIso8601String(),
        ];
    }
}
