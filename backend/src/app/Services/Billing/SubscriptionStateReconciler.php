<?php

declare(strict_types=1);

namespace App\Services\Billing;

use App\Enums\SubscriptionStatus;
use App\Models\Company;
use App\Notifications\SubscriptionGraceStartedNotification;
use App\Notifications\SubscriptionSuspendedNotification;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification;
use Throwable;

/**
 * Single source of truth for date driven subscription transitions.
 *
 * The stored `subscription_status` used to change only when the nightly
 * `billing:process-subscriptions` job ran, so an account whose period had
 * already ended (for example an offline plan backdated from the control
 * dashboard) kept reading "active" everywhere until the next run. Every place
 * that reads billing state now calls reconcile() first, so the stored status
 * always matches the period and grace dates the moment it is looked at.
 *
 * Rules (non demo accounts only):
 *  - ACTIVE whose period has ended      => GRACE until period end + grace days,
 *                                          or SUSPENDED if that window has passed too.
 *  - GRACE / PAST_DUE whose grace ended => SUSPENDED.
 *
 * Accounts with a live Stripe subscription are resynced from Stripe first,
 * because an ended local period there usually means a renewal webhook was
 * missed rather than an unpaid bill.
 */
class SubscriptionStateReconciler
{
    public function __construct(
        private readonly BillingEnforcementSettingService $billingEnforcement,
    ) {}

    /**
     * @return array{from: string, to: string}|null The transition applied, if any.
     */
    public function reconcile(Company $company, bool $notify = true): ?array
    {
        if ($company->isDemo()) {
            return null;
        }

        $target = $this->targetState($company);

        if ($target === null) {
            return null;
        }

        if ($target['status'] === SubscriptionStatus::GRACE || $target['status'] === SubscriptionStatus::SUSPENDED) {
            if ($this->resyncFromStripe($company)) {
                $target = $this->targetState($company);

                if ($target === null) {
                    return null;
                }
            }
        }

        $from = $company->subscriptionStatusEnum();

        $company->forceFill([
            'subscription_status' => $target['status']->value,
            'subscription_grace_ends_at' => $target['grace_ends_at'],
        ])->save();

        Log::info('billing.subscription.reconciled', [
            'company_id' => $company->id,
            'from' => $from->value,
            'to' => $target['status']->value,
            'period_end' => $company->subscription_current_period_end?->toIso8601String(),
            'grace_ends_at' => $target['grace_ends_at']?->toIso8601String(),
        ]);

        if ($notify) {
            $this->notifyTransition($company, $target['status'], $target['grace_ends_at']);
        }

        return ['from' => $from->value, 'to' => $target['status']->value];
    }

    /**
     * Where the stored status should be right now, or null when it is already correct.
     *
     * @return array{status: SubscriptionStatus, grace_ends_at: ?CarbonInterface}|null
     */
    public function targetState(Company $company): ?array
    {
        $now = now();
        $status = $company->subscriptionStatusEnum();
        $periodEnd = $company->subscription_current_period_end;
        $graceEndsAt = $company->subscription_grace_ends_at;

        if ($status === SubscriptionStatus::ACTIVE && $periodEnd !== null && $periodEnd->lessThanOrEqualTo($now)) {
            $graceEnd = $periodEnd->copy()->addDays($this->graceDays());

            return [
                'status' => $graceEnd->greaterThan($now) ? SubscriptionStatus::GRACE : SubscriptionStatus::SUSPENDED,
                'grace_ends_at' => $graceEnd,
            ];
        }

        if (in_array($status, [SubscriptionStatus::GRACE, SubscriptionStatus::PAST_DUE], true)
            && $graceEndsAt !== null
            && $graceEndsAt->lessThanOrEqualTo($now)) {
            return [
                'status' => SubscriptionStatus::SUSPENDED,
                'grace_ends_at' => $graceEndsAt,
            ];
        }

        return null;
    }

    /**
     * Reconcile every non demo company whose period or grace window has ended.
     *
     * @return int Number of companies whose status changed.
     */
    public function reconcileDue(bool $notify = true): int
    {
        $changed = 0;

        Company::query()
            ->where('is_demo', false)
            ->where(function ($query): void {
                $query
                    ->where(function ($q): void {
                        $q->where('subscription_status', SubscriptionStatus::ACTIVE->value)
                            ->whereNotNull('subscription_current_period_end')
                            ->where('subscription_current_period_end', '<=', now());
                    })
                    ->orWhere(function ($q): void {
                        $q->whereIn('subscription_status', [
                            SubscriptionStatus::GRACE->value,
                            SubscriptionStatus::PAST_DUE->value,
                        ])
                            ->whereNotNull('subscription_grace_ends_at')
                            ->where('subscription_grace_ends_at', '<=', now());
                    });
            })
            ->each(function (Company $company) use ($notify, &$changed): void {
                try {
                    if ($this->reconcile($company, $notify) !== null) {
                        $changed++;
                    }
                } catch (Throwable $e) {
                    Log::error('billing.subscription.reconcile_failed', [
                        'company_id' => $company->id,
                        'message' => $e->getMessage(),
                    ]);
                }
            });

        return $changed;
    }

    public function graceDays(): int
    {
        return max(0, (int) config('billing.grace_period_days', 7));
    }

    /**
     * Pull the latest state from Stripe when the company still holds a valid
     * Cashier subscription. Returns true when the company was refreshed.
     */
    private function resyncFromStripe(Company $company): bool
    {
        try {
            if (! $company->subscribed('default')) {
                return false;
            }

            $stripeSubscription = $company->subscription('default')?->asStripeSubscription();

            if ($stripeSubscription === null) {
                return false;
            }

            app(CompanySubscriptionService::class)->syncFromStripeSubscription($company, $stripeSubscription);
            $company->refresh();

            return true;
        } catch (Throwable $e) {
            Log::warning('billing.subscription.reconcile_stripe_resync_failed', [
                'company_id' => $company->id,
                'message' => $e->getMessage(),
            ]);

            return false;
        }
    }

    private function notifyTransition(Company $company, SubscriptionStatus $to, ?CarbonInterface $graceEndsAt): void
    {
        if (! $this->billingEnforcement->isEnabled()) {
            return;
        }

        $companyId = (int) $company->id;
        $send = static function () use ($companyId, $to, $graceEndsAt): void {
            $company = Company::query()->find($companyId);
            // Owner and admins can both renew, so both are told.
            $managers = $company?->billingManagers();

            if (! $company || ! $managers || $managers->isEmpty()) {
                return;
            }

            try {
                if ($to === SubscriptionStatus::GRACE && $graceEndsAt !== null) {
                    Notification::send($managers, new SubscriptionGraceStartedNotification(
                        companyName: $company->name,
                        graceEndsAt: $graceEndsAt,
                    ));
                } elseif ($to === SubscriptionStatus::SUSPENDED) {
                    Notification::send($managers, new SubscriptionSuspendedNotification(
                        companyName: $company->name,
                    ));
                }
            } catch (Throwable $e) {
                Log::error('billing.subscription.transition_notification_failed', [
                    'company_id' => $companyId,
                    'to' => $to->value,
                    'message' => $e->getMessage(),
                ]);
            }
        };

        // Mail is sent synchronously, so keep it off the request that happened
        // to notice the transition. Console runs (the scheduler) send inline.
        if (app()->runningInConsole()) {
            $send();

            return;
        }

        app()->terminating($send);
    }
}
