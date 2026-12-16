<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin\Billing;

use App\Enums\BillingInterval;
use App\Enums\SubscriptionStatus;
use App\Http\Controllers\Controller;
use App\Models\Company;
use App\Services\Admin\AdminActionLogger;
use App\Services\Billing\CompanySeatLimitService;
use App\Services\Billing\CompanySubscriptionService;
use App\Support\Billing\BillingPlanCatalog;
use Carbon\Carbon;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class AdminOfflinePlanController extends Controller
{
    public function __construct(
        private readonly CompanySubscriptionService $subscriptionService,
        private readonly CompanySeatLimitService $seatLimitService,
        private readonly AdminActionLogger $actionLogger,
    ) {}

    public function update(Request $request, Company $company): RedirectResponse
    {
        $validated = $request->validate([
            'plan_key' => ['required', 'string', Rule::in(BillingPlanCatalog::keys())],
            'interval' => ['required', 'string', Rule::in(BillingInterval::values())],
            'payment_start_date' => ['required', 'date'],
        ]);

        $planKey = (string) $validated['plan_key'];
        $interval = BillingInterval::from((string) $validated['interval']);

        try {
            $this->seatLimitService->assertCanSwitchToPlan($company, $planKey);
        } catch (ValidationException $e) {
            return back()->withInput()->withErrors($e->errors());
        }

        $this->subscriptionService->activateOfflinePayment(
            company: $company,
            planKey: $planKey,
            interval: $interval,
            periodStart: Carbon::parse((string) $validated['payment_start_date'])->startOfDay(),
        );
        $this->actionLogger->log('billing.offline_plan.updated', 'company', (string) $company->id, [
            'company_id' => (int) $company->id,
            'plan_key' => $planKey,
            'interval' => $interval->value,
            'payment_start_date' => (string) $validated['payment_start_date'],
        ]);

        $company->refresh();
        $periodEnd = $company->subscription_current_period_end?->format('M j, Y');
        $graceEnd = $company->subscription_grace_ends_at?->format('M j, Y');

        $message = match ($company->subscriptionStatusEnum()) {
            SubscriptionStatus::GRACE => "Offline plan updated. The period ended on {$periodEnd}, so the account is now overdue and in its grace period until {$graceEnd}.",
            SubscriptionStatus::SUSPENDED => "Offline plan updated. The period ended on {$periodEnd} and the grace period ended on {$graceEnd}, so the account is now suspended.",
            default => "Offline plan updated. Seat limit follows the selected plan and the period runs until {$periodEnd}.",
        };

        return back()->with('status', $message);
    }
}
