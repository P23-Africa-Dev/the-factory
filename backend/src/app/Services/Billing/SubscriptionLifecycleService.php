<?php

declare(strict_types=1);

namespace App\Services\Billing;

use App\Enums\SubscriptionStatus;
use App\Models\Company;
use App\Models\SubscriptionReminderLog;
use App\Notifications\SubscriptionExpiryReminderNotification;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification;

class SubscriptionLifecycleService
{
    public function __construct(
        private readonly CompanySubscriptionService $subscriptionService,
        private readonly BillingEnforcementSettingService $billingEnforcement,
        private readonly SubscriptionStateReconciler $reconciler,
    ) {}

    public function process(): void
    {
        // Status transitions follow the dates whether or not enforcement is on,
        // so the stored status is always truthful. Enforcement only decides
        // whether access is blocked and whether owners are emailed.
        $this->reconcileStatuses();

        if (! $this->billingEnforcement->isEnabled()) {
            Log::info('billing.enforce is disabled, skipping subscription reminders.');

            return;
        }

        $this->sendExpiryReminders();
        $this->sendGraceReminders();
    }

    /**
     * Move every company whose period or grace window has ended to the right
     * status. Uses the same rules the app applies on read, so the nightly run
     * and a live request can never disagree.
     */
    private function reconcileStatuses(): void
    {
        $this->reconciler->reconcileDue();
    }

    private function sendExpiryReminders(): void
    {
        $daysList = config('billing.reminder_days_before_expiry', [7, 5, 3, 1]);

        foreach ($daysList as $days) {
            $this->nonDemoCompanies()
                ->where('subscription_status', SubscriptionStatus::ACTIVE->value)
                ->whereNotNull('subscription_current_period_end')
                ->whereDate('subscription_current_period_end', now()->addDays((int) $days)->toDateString())
                ->each(function (Company $company) use ($days): void {
                    if ($this->reminderAlreadySent($company, 'expiry', (int) $days)) {
                        return;
                    }

                    $managers = $company->billingManagers();

                    if ($managers->isEmpty()) {
                        return;
                    }

                    try {
                        Notification::send($managers, new SubscriptionExpiryReminderNotification(
                            companyName: $company->name,
                            daysRemaining: (int) $days,
                            periodEnd: $company->subscription_current_period_end,
                            autoRenews: $this->subscriptionService->hasActiveCashierSubscription($company),
                        ));

                        $this->logReminder($company, 'expiry', (int) $days);
                    } catch (\Throwable $e) {
                        Log::error('Subscription expiry reminder failed.', [
                            'company_id' => $company->id,
                            'days' => $days,
                            'message' => $e->getMessage(),
                        ]);
                    }
                });
        }
    }

    private function sendGraceReminders(): void
    {
        $daysList = config('billing.grace_reminder_days', [5, 3, 1]);

        $this->nonDemoCompanies()
            ->whereIn('subscription_status', [
                SubscriptionStatus::GRACE->value,
                SubscriptionStatus::PAST_DUE->value,
            ])
            ->whereNotNull('subscription_grace_ends_at')
            ->where('subscription_grace_ends_at', '>', now())
            ->each(function (Company $company) use ($daysList): void {
                // Manually granted (complimentary) grace is not overdue.
                if ($company->hasComplimentaryAccess()) {
                    return;
                }

                // Days left including today, up to the last day before the lock
                // (the grace end is the start of the lock day). 1 = last day.
                $lastDay = $company->subscription_grace_ends_at->copy()->subSecond()->startOfDay();
                $daysRemaining = (int) now()->startOfDay()->diffInDays($lastDay, false) + 1;

                if ($daysRemaining < 0 || ! in_array($daysRemaining, $daysList, true)) {
                    return;
                }

                if ($this->reminderAlreadySent($company, 'grace', $daysRemaining)) {
                    return;
                }

                $managers = $company->billingManagers();

                if ($managers->isEmpty()) {
                    return;
                }

                try {
                    Notification::send($managers, new SubscriptionExpiryReminderNotification(
                        companyName: $company->name,
                        daysRemaining: $daysRemaining,
                        periodEnd: $company->subscription_grace_ends_at,
                        inGracePeriod: true,
                    ));

                    $this->logReminder($company, 'grace', $daysRemaining);
                } catch (\Throwable $e) {
                    Log::error('Grace reminder failed.', [
                        'company_id' => $company->id,
                        'message' => $e->getMessage(),
                    ]);
                }
            });
    }

    private function reminderAlreadySent(Company $company, string $type, int $daysRemaining): bool
    {
        return SubscriptionReminderLog::query()
            ->where('company_id', $company->id)
            ->where('reminder_type', $type)
            ->where('days_remaining', $daysRemaining)
            ->whereDate('sent_at', now()->toDateString())
            ->exists();
    }

    private function logReminder(Company $company, string $type, int $daysRemaining): void
    {
        SubscriptionReminderLog::query()->create([
            'company_id' => $company->id,
            'reminder_type' => $type,
            'days_remaining' => $daysRemaining,
            'sent_at' => now(),
        ]);
    }

    private function nonDemoCompanies()
    {
        return Company::query()->where('is_demo', false);
    }
}
