<?php

namespace App\Models;

use App\Enums\BillingInterval;
use App\Enums\CompanyUserRole;
use App\Enums\SubscriptionStatus;
use App\Services\Billing\BillingEnforcementSettingService;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Laravel\Cashier\Billable;

class Company extends Model
{
    use Billable;
    use HasFactory;

    protected $fillable = [
        'company_id',
        'name',
        'country',
        'currency_code',
        'team_size',
        'use_case',
        'status',
        'is_demo',
        'demo_config',
        'activated_at',
        'stripe_id',
        'subscription_plan_key',
        'subscription_billing_interval',
        'subscription_status',
        'subscription_current_period_start',
        'subscription_current_period_end',
        'subscription_grace_ends_at',
        'assigned_plan_key',
        'assigned_billing_interval',
        'payment_link_token_hash',
        'payment_link_expires_at',
        'pm_type',
        'pm_last_four',
        'pm_exp_month',
        'pm_exp_year',
        'settings',
        'map_poi_display_enabled',
        'field_activity_enabled',
        'crm_bulk_import_enabled',
        'field_stop_dwell_seconds',
        'field_trip_reminder_seconds',
        'field_trip_auto_end_seconds',
        'field_trip_report_policy',
    ];

    protected function casts(): array
    {
        return [
            'is_demo' => 'boolean',
            'demo_config' => 'array',
            'settings' => 'array',
            'map_poi_display_enabled' => 'boolean',
            'field_activity_enabled' => 'boolean',
            'crm_bulk_import_enabled' => 'boolean',
            'field_stop_dwell_seconds' => 'integer',
            'field_trip_reminder_seconds' => 'integer',
            'field_trip_auto_end_seconds' => 'integer',
            'activated_at' => 'datetime',
            'subscription_current_period_start' => 'datetime',
            'subscription_current_period_end' => 'datetime',
            'subscription_grace_ends_at' => 'datetime',
            'payment_link_expires_at' => 'datetime',
        ];
    }

    public function subscriptionStatusEnum(): SubscriptionStatus
    {
        return SubscriptionStatus::tryFrom((string) $this->subscription_status)
            ?? SubscriptionStatus::NONE;
    }

    /**
     * Raw paid-subscription state, independent of the Billing Enforcement toggle.
     *
     * Returns true only when the company currently holds an ACTIVE Stripe subscription.
     * Use this for decisions that must reflect actual paid state (payment link "already paid",
     * markPendingPayment guards, seed/reset logic, etc.).
     */
    public function hasPaidSubscription(): bool
    {
        return $this->subscriptionStatusEnum() === SubscriptionStatus::ACTIVE;
    }

    /**
     * Effective org-wide access, honoring the runtime Billing Enforcement toggle.
     *
     * - Demo accounts         => always true
     * - Enforcement disabled  => always true (all accounts work freely)
     * - GRACE / PAST_DUE      => true until the grace window ends (manual grace
     *                            with no end date stays open)
     * - Otherwise             => true only for a paid ACTIVE subscription whose
     *                            period has not ended
     *
     * Use this for API payloads and any gating logic that must mirror middleware behavior.
     * Callers should run SubscriptionStateReconciler first so the stored status is current;
     * the date checks here keep access correct even if they did not.
     */
    public function hasEffectiveSubscriptionAccess(): bool
    {
        if ($this->isDemo()) {
            return true;
        }

        if (! app(BillingEnforcementSettingService::class)->isEnabled()) {
            return true;
        }

        $status = $this->subscriptionStatusEnum();
        $graceEndsAt = $this->subscription_grace_ends_at;

        if ($status === SubscriptionStatus::GRACE) {
            return $graceEndsAt === null || $graceEndsAt->isFuture();
        }

        if ($status === SubscriptionStatus::PAST_DUE) {
            return $graceEndsAt !== null && $graceEndsAt->isFuture();
        }

        if (! $this->hasPaidSubscription()) {
            return false;
        }

        $periodEnd = $this->subscription_current_period_end;

        if ($periodEnd === null || $periodEnd->isFuture()) {
            return true;
        }

        // Period ended but not reconciled yet: honor the grace window it will get.
        $graceDays = max(0, (int) config('billing.grace_period_days', 7));

        return $periodEnd->copy()->addDays($graceDays)->isFuture();
    }

    /**
     * True when the account is overdue: its period ended and it is running on
     * the grace window, or its last Stripe payment failed.
     */
    public function isSubscriptionOverdue(): bool
    {
        if ($this->isDemo() || $this->hasComplimentaryAccess()) {
            return false;
        }

        return in_array($this->subscriptionStatusEnum(), [
            SubscriptionStatus::GRACE,
            SubscriptionStatus::PAST_DUE,
        ], true);
    }

    /**
     * Backwards-compatible alias for effective access.
     *
     * @deprecated Prefer hasEffectiveSubscriptionAccess() or hasPaidSubscription() explicitly.
     */
    public function hasActiveSubscription(): bool
    {
        return $this->hasEffectiveSubscriptionAccess();
    }

    public function isDemo(): bool
    {
        if ((bool) $this->is_demo) {
            return true;
        }

        $publicId = trim((string) $this->company_id);

        return $publicId !== ''
            && in_array($publicId, config('demo.company_public_ids', []), true);
    }

    /**
     * Demo accounts and deliberately granted grace are unrestricted.
     *
     * The automatic post-expiry grace window (about billing.grace_period_days)
     * stays on the plan's limits. Grace with no end date, or an end date beyond
     * that short window, is treated as complimentary.
     */
    public function hasComplimentaryAccess(): bool
    {
        if ($this->isDemo()) {
            return true;
        }

        if ($this->subscriptionStatusEnum() !== SubscriptionStatus::GRACE) {
            return false;
        }

        $endsAt = $this->subscription_grace_ends_at;

        if ($endsAt === null) {
            return true;
        }

        $shortWindowDays = (int) config('billing.grace_period_days', 7) + 1;

        return $endsAt->greaterThan(now()->addDays($shortWindowDays));
    }

    /**
     * Owners and admins can always pick a plan and interval (upgrade,
     * downgrade, monthly or annual), however the workspace was paid for. An
     * assigned plan (offline payment, payment link, enterprise setup) is the
     * default that is preselected, not a lock.
     */
    public function canChoosePlan(): bool
    {
        return true;
    }

    public function lockedPlanKey(): ?string
    {
        if ($this->assigned_plan_key !== null && $this->assigned_plan_key !== '') {
            return $this->assigned_plan_key;
        }

        return null;
    }

    public function lockedBillingInterval(): ?BillingInterval
    {
        if ($this->assigned_billing_interval === null || $this->assigned_billing_interval === '') {
            return null;
        }

        return BillingInterval::tryFrom($this->assigned_billing_interval);
    }

    /**
     * Owner and admins: the people who can renew and who get billing prompts.
     *
     * @return \Illuminate\Database\Eloquent\Collection<int, User>
     */
    public function billingManagers(): \Illuminate\Database\Eloquent\Collection
    {
        return $this->users()
            ->wherePivotIn('role', [CompanyUserRole::OWNER->value, CompanyUserRole::ADMIN->value])
            ->orderByRaw("CASE WHEN company_users.role = 'owner' THEN 0 ELSE 1 END")
            ->orderByPivot('joined_at')
            ->get();
    }

    /**
     * Names (no emails) of the people workers can contact when the workspace
     * is locked. Owner first, then admins.
     *
     * @return list<array{name: string, role: string}>
     */
    public function workspaceContacts(): array
    {
        return $this->billingManagers()
            ->map(static fn (User $user): array => [
                'name' => (string) $user->name,
                'role' => (string) $user->pivot?->role,
            ])
            ->values()
            ->all();
    }

    /**
     * True when the user is the owner or an admin of this company, based on
     * their real membership (not an agent app session override).
     */
    public function isBillingManager(User $user): bool
    {
        $role = \Illuminate\Support\Facades\DB::table('company_users')
            ->where('company_id', $this->id)
            ->where('user_id', $user->id)
            ->value('role');

        return in_array($role, [CompanyUserRole::OWNER->value, CompanyUserRole::ADMIN->value], true);
    }

    public function owner(): ?User
    {
        return $this->users()
            ->wherePivot('role', CompanyUserRole::OWNER->value)
            ->orderByPivot('joined_at')
            ->first();
    }

    public function stripeEmail(): ?string
    {
        return $this->owner()?->email;
    }

    public function stripeName(): ?string
    {
        return $this->name;
    }

    public function stripeMetadata(): ?array
    {
        return [
            'company_id' => (string) $this->id,
            'public_company_id' => (string) $this->company_id,
        ];
    }

    /**
     * @return array{minimum_photos_required: int, visit_verification_required: bool}
     */
    public function operationalDefaults(): array
    {
        $settings = is_array($this->settings) ? $this->settings : [];
        $defaults = $settings['operational_defaults'] ?? [];

        return [
            'minimum_photos_required' => max(0, (int) ($defaults['minimum_photos_required'] ?? 1)),
            'visit_verification_required' => (bool) ($defaults['visit_verification_required'] ?? false),
        ];
    }

    public function users(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'company_users')
            ->withPivot(['role', 'joined_at', 'preferred_pipeline_id'])
            ->withTimestamps();
    }

    public function demoRequests(): HasMany
    {
        return $this->hasMany(CompanyDemoRequest::class);
    }

    public function tasks(): HasMany
    {
        return $this->hasMany(Task::class);
    }

    public function projects(): HasMany
    {
        return $this->hasMany(Project::class);
    }

    public function payrollSetting(): HasOne
    {
        return $this->hasOne(PayrollSetting::class);
    }

    public function attendanceSetting(): HasOne
    {
        return $this->hasOne(AttendanceSetting::class);
    }

    public function attendanceRecords(): HasMany
    {
        return $this->hasMany(AttendanceRecord::class);
    }

    public function attendancePayrollSummaries(): HasMany
    {
        return $this->hasMany(AttendancePayrollSummary::class);
    }

    public function calendarConnection(): HasOne
    {
        return $this->hasOne(CompanyCalendarConnection::class);
    }

    public function meetings(): HasMany
    {
        return $this->hasMany(Meeting::class);
    }

    public function zones(): HasMany
    {
        return $this->hasMany(CompanyZone::class);
    }

    public function reminderLogs(): HasMany
    {
        return $this->hasMany(SubscriptionReminderLog::class);
    }

    public function mapCredit(): HasOne
    {
        return $this->hasOne(CompanyMapCredit::class);
    }

    public function mapCreditTransactions(): HasMany
    {
        return $this->hasMany(MapCreditTransaction::class);
    }
}
