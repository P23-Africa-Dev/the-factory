<?php

declare(strict_types=1);

namespace Tests\Feature\Billing;

use App\Enums\BillingInterval;
use App\Enums\SubscriptionStatus;
use App\Models\Admin;
use App\Models\Company;
use App\Models\PlatformSetting;
use App\Models\User;
use App\Services\Admin\UserAdminService;
use App\Services\Billing\BillingEnforcementSettingService;
use App\Services\Billing\CompanySeatLimitService;
use App\Services\Billing\CompanySubscriptionService;
use App\Services\Billing\PaymentLinkService;
use App\Services\Billing\SubscriptionLifecycleService;
use App\Services\Demo\DemoCompanyService;
use App\Services\Internal\InternalUserLifecycleService;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Validation\ValidationException;
use Tests\Support\ActivatesCompanySubscription;
use Tests\TestCase;

class BillingSystemTest extends TestCase
{
    use ActivatesCompanySubscription;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withBillingEnforcement();
    }

    public function test_workspace_onboarding_sets_pending_payment_status(): void
    {
        $user = User::factory()->create([
            'email_verified_at' => now(),
            'onboarding_completed_at' => null,
        ]);

        $token = $this->ownerToken($user);

        $response = $this->withToken($token)->postJson('/api/v1/onboarding/workspace', [
            'company_name' => 'Billing Test Co',
            'country' => 'NG',
            'team_size' => '2-10',
            'purpose' => 'startup',
            'user_type' => 'founder',
        ]);

        $response->assertCreated();

        $this->assertDatabaseHas('companies', [
            'name' => 'Billing Test Co',
            'subscription_status' => SubscriptionStatus::PENDING_PAYMENT->value,
        ]);
    }

    public function test_dashboard_route_is_blocked_without_active_subscription(): void
    {
        ['user' => $user] = $this->createCompanyWithOwner();

        $response = $this->withToken($this->ownerToken($user))
            ->getJson('/api/v1/dashboard/overview');

        $response->assertStatus(402)
            ->assertJsonPath('code', 'subscription_required')
            ->assertJsonPath('data.company_name', 'Test Company');
    }

    public function test_billing_status_endpoint_is_available_without_subscription(): void
    {
        ['user' => $user] = $this->createCompanyWithOwner();

        $response = $this->withToken($this->ownerToken($user))
            ->getJson('/api/v1/billing/status');

        $response->assertOk()
            ->assertJsonPath('data.subscription_status', SubscriptionStatus::PENDING_PAYMENT->value)
            ->assertJsonPath('data.has_active_subscription', false);
    }

    public function test_active_subscription_allows_dashboard_access(): void
    {
        ['user' => $user, 'company' => $company] = $this->createCompanyWithOwner();
        $this->activateCompanySubscription($company);

        $response = $this->withToken($this->ownerToken($user))
            ->getJson('/api/v1/user/me');

        $response->assertOk()
            ->assertJsonPath('data.billing.has_active_subscription', true)
            ->assertJsonPath('data.billing.has_paid_subscription', true);

        $dashboard = $this->withToken($this->ownerToken($user))
            ->getJson('/api/v1/dashboard/overview');
        $dashboard->assertStatus(200);
    }

    public function test_grace_status_allows_dashboard_access_even_when_enforcement_is_enabled(): void
    {
        ['user' => $user] = $this->createCompanyWithOwner([
            'subscription_status' => SubscriptionStatus::GRACE->value,
            'subscription_grace_ends_at' => now()->addDays(3),
        ]);

        $me = $this->withToken($this->ownerToken($user))
            ->getJson('/api/v1/user/me');

        $me->assertOk()
            ->assertJsonPath('data.billing.subscription_status', SubscriptionStatus::GRACE->value)
            ->assertJsonPath('data.billing.has_active_subscription', true)
            ->assertJsonPath('data.billing.has_paid_subscription', false)
            ->assertJsonPath('data.billing.billing_enforced', true);

        $dashboard = $this->withToken($this->ownerToken($user))
            ->getJson('/api/v1/dashboard/overview');

        $dashboard->assertOk();
    }

    public function test_past_due_status_is_blocked_when_enforcement_is_enabled(): void
    {
        ['user' => $user] = $this->createCompanyWithOwner([
            'subscription_status' => SubscriptionStatus::PAST_DUE->value,
        ]);

        $response = $this->withToken($this->ownerToken($user))
            ->getJson('/api/v1/dashboard/overview');

        $response->assertStatus(402)
            ->assertJsonPath('code', 'subscription_past_due');
    }

    public function test_suspended_status_is_blocked_when_enforcement_is_enabled(): void
    {
        ['user' => $user] = $this->createCompanyWithOwner([
            'subscription_status' => SubscriptionStatus::SUSPENDED->value,
        ]);

        $response = $this->withToken($this->ownerToken($user))
            ->getJson('/api/v1/dashboard/overview');

        $response->assertStatus(402)
            ->assertJsonPath('code', 'subscription_suspended');
    }

    public function test_pending_payment_is_blocked_when_enforcement_is_enabled(): void
    {
        ['user' => $user] = $this->createCompanyWithOwner();

        $response = $this->withToken($this->ownerToken($user))
            ->getJson('/api/v1/dashboard/overview');

        $response->assertStatus(402)
            ->assertJsonPath('code', 'subscription_required');
    }

    public function test_dashboard_access_allowed_when_enforcement_is_disabled_regardless_of_status(): void
    {
        PlatformSetting::setValue(BillingEnforcementSettingService::KEY, 'false');

        ['user' => $user] = $this->createCompanyWithOwner([
            'subscription_status' => SubscriptionStatus::PENDING_PAYMENT->value,
        ]);

        $response = $this->withToken($this->ownerToken($user))
            ->getJson('/api/v1/user/me');

        $response->assertOk()
            ->assertJsonPath('data.billing.has_active_subscription', true)
            ->assertJsonPath('data.billing.has_paid_subscription', false)
            ->assertJsonPath('data.billing.billing_enforced', false);

        $dashboard = $this->withToken($this->ownerToken($user))
            ->getJson('/api/v1/dashboard/overview');
        $dashboard->assertStatus(200);
    }

    public function test_billing_status_reports_can_manage_billing_for_owner(): void
    {
        ['user' => $owner] = $this->createCompanyWithOwner();

        $response = $this->withToken($this->ownerToken($owner))
            ->getJson('/api/v1/billing/status');

        $response->assertOk()
            ->assertJsonPath('data.can_manage_billing', true)
            ->assertJsonPath('data.viewer_role', 'owner');
    }

    public function test_billing_status_reports_cannot_manage_billing_for_agent(): void
    {
        ['company' => $company] = $this->createCompanyWithOwner();

        $agent = User::factory()->create([
            'onboarding_completed_at' => now(),
        ]);
        $company->users()->attach($agent->id, [
            'role' => 'agent',
            'joined_at' => now(),
        ]);

        $response = $this->withToken($this->ownerToken($agent))
            ->getJson('/api/v1/billing/status');

        $response->assertOk()
            ->assertJsonPath('data.can_manage_billing', false)
            ->assertJsonPath('data.viewer_role', 'agent');
    }

    public function test_agent_cannot_access_payment_method_setup(): void
    {
        ['company' => $company] = $this->createCompanyWithOwner();

        $agent = User::factory()->create([
            'onboarding_completed_at' => now(),
        ]);
        $company->users()->attach($agent->id, [
            'role' => 'agent',
            'joined_at' => now(),
        ]);

        $this->withToken($this->ownerToken($agent))
            ->postJson('/api/v1/billing/payment-methods/setup', [
                'company_id' => $company->id,
            ])
            ->assertStatus(422);
    }

    public function test_owner_can_list_payment_methods_without_stripe_customer(): void
    {
        ['user' => $owner, 'company' => $company] = $this->createCompanyWithOwner();

        $this->withToken($this->ownerToken($owner))
            ->getJson('/api/v1/billing/payment-methods?company_id=' . $company->id)
            ->assertOk()
            ->assertJsonPath('data.items', [])
            ->assertJsonPath('data.default_payment_method_id', null);
    }

    public function test_billing_portal_returns_specific_message_when_no_stripe_customer(): void
    {
        ['user' => $owner, 'company' => $company] = $this->createCompanyWithOwner();

        $this->withToken($this->ownerToken($owner))
            ->postJson('/api/v1/billing/portal', [
                'company_id' => $company->id,
            ])
            ->assertStatus(422)
            ->assertJsonPath('message', 'No billing profile exists for this company yet.')
            ->assertJsonPath('errors.billing.0', 'No billing profile exists for this company yet.');
    }

    public function test_seat_limit_blocks_internal_user_creation_at_cap(): void
    {
        ['user' => $owner, 'company' => $company] = $this->createCompanyWithOwner();
        $this->activateCompanySubscription($company, 'up_to_5');

        for ($i = 0; $i < 4; $i++) {
            $company->users()->attach(User::factory()->create([
                'internal_role' => 'agent',
            ])->id, [
                'role' => 'agent',
                'joined_at' => now(),
            ]);
        }

        $service = app(CompanySeatLimitService::class);
        $this->expectException(ValidationException::class);
        $service->assertCanAddMember($company->fresh());
    }

    public function test_offline_payment_activation_sets_period_dates_and_enforces_seats(): void
    {
        ['company' => $company] = $this->createCompanyWithOwner();

        app(CompanySubscriptionService::class)->activateOfflinePayment(
            company: $company,
            planKey: 'up_to_5',
            interval: BillingInterval::MONTHLY,
            periodStart: now()->startOfDay(),
        );

        $company->refresh();

        $this->assertSame(SubscriptionStatus::ACTIVE->value, $company->subscription_status);
        $this->assertSame('up_to_5', $company->subscription_plan_key);
        $this->assertSame(now()->format('Y-m-d'), $company->subscription_current_period_start?->format('Y-m-d'));
        $this->assertSame(now()->startOfDay()->addMonth()->format('Y-m-d'), $company->subscription_current_period_end?->format('Y-m-d'));

        for ($i = 0; $i < 4; $i++) {
            $company->users()->attach(User::factory()->create([
                'internal_role' => 'agent',
            ])->id, [
                'role' => 'agent',
                'joined_at' => now(),
            ]);
        }

        $this->expectException(ValidationException::class);
        app(CompanySeatLimitService::class)->assertCanAddMember($company->fresh());
    }

    public function test_backdated_offline_plan_is_overdue_immediately_without_the_nightly_job(): void
    {
        Notification::fake();

        ['company' => $company, 'user' => $user] = $this->createCompanyWithOwner();

        // Monthly period that ended 3 days ago: inside the 7 day grace window.
        app(CompanySubscriptionService::class)->activateOfflinePayment(
            company: $company,
            planKey: 'up_to_5',
            interval: BillingInterval::MONTHLY,
            periodStart: now()->subMonth()->subDays(3),
        );

        $company->refresh();
        $this->assertSame(SubscriptionStatus::GRACE->value, $company->subscription_status);
        $this->assertSame(
            $company->subscription_current_period_end->copy()->addDays(7)->toDateString(),
            $company->subscription_grace_ends_at?->toDateString(),
        );

        $token = $this->ownerToken($user);

        $this->withToken($token)->getJson('/api/v1/billing/status')
            ->assertOk()
            ->assertJsonPath('data.subscription_status', SubscriptionStatus::GRACE->value)
            ->assertJsonPath('data.is_overdue', true)
            ->assertJsonPath('data.renewal_required', true)
            ->assertJsonPath('data.auto_renews', false);

        $this->withToken($token)->getJson('/api/v1/user/me')
            ->assertOk()
            ->assertJsonPath('data.billing.is_overdue', true)
            ->assertJsonPath('data.billing.has_active_subscription', true);

        // Overdue but still inside grace: the dashboard keeps working.
        $this->withToken($token)->getJson('/api/v1/dashboard/overview')->assertOk();
    }

    public function test_backdated_offline_plan_past_grace_is_suspended_and_blocked(): void
    {
        Notification::fake();

        ['company' => $company, 'user' => $user] = $this->createCompanyWithOwner();

        app(CompanySubscriptionService::class)->activateOfflinePayment(
            company: $company,
            planKey: 'up_to_5',
            interval: BillingInterval::MONTHLY,
            periodStart: now()->subMonths(2),
        );

        $this->assertSame(SubscriptionStatus::SUSPENDED->value, $company->fresh()->subscription_status);

        $this->withToken($this->ownerToken($user))
            ->getJson('/api/v1/dashboard/overview')
            ->assertStatus(402)
            ->assertJsonPath('code', 'subscription_suspended');
    }

    public function test_ended_period_is_reconciled_on_read_without_the_nightly_job(): void
    {
        Notification::fake();

        ['company' => $company, 'user' => $user] = $this->createCompanyWithOwner([
            'subscription_status' => SubscriptionStatus::ACTIVE->value,
            'subscription_plan_key' => 'up_to_5',
            'subscription_current_period_start' => now()->subMonth()->subDay(),
            'subscription_current_period_end' => now()->subDay(),
        ]);

        $this->withToken($this->ownerToken($user))->getJson('/api/v1/user/me')
            ->assertOk()
            ->assertJsonPath('data.billing.subscription_status', SubscriptionStatus::GRACE->value);

        $this->assertSame(SubscriptionStatus::GRACE->value, $company->fresh()->subscription_status);
    }

    public function test_renewing_an_overdue_account_restores_active(): void
    {
        Notification::fake();

        ['company' => $company, 'user' => $user] = $this->createCompanyWithOwner();
        $service = app(CompanySubscriptionService::class);

        $service->activateOfflinePayment($company, 'up_to_5', BillingInterval::MONTHLY, now()->subMonth()->subDays(2));
        $this->assertSame(SubscriptionStatus::GRACE->value, $company->fresh()->subscription_status);

        $service->activateOfflinePayment($company->fresh(), 'up_to_5', BillingInterval::MONTHLY, now());

        $fresh = $company->fresh();
        $this->assertSame(SubscriptionStatus::ACTIVE->value, $fresh->subscription_status);
        $this->assertNull($fresh->subscription_grace_ends_at);

        $this->withToken($this->ownerToken($user))->getJson('/api/v1/billing/status')
            ->assertOk()
            ->assertJsonPath('data.is_overdue', false)
            ->assertJsonPath('data.renewal_required', false);
    }

    public function test_stripe_past_due_gets_a_grace_window_before_blocking(): void
    {
        ['company' => $company, 'user' => $user] = $this->createCompanyWithOwner([
            'subscription_status' => SubscriptionStatus::ACTIVE->value,
            'subscription_plan_key' => 'up_to_5',
            'subscription_current_period_end' => now()->addDays(10),
        ]);

        app(CompanySubscriptionService::class)->syncFromStripeSubscription(
            $company,
            \Stripe\Subscription::constructFrom(['id' => 'sub_test', 'status' => 'past_due']),
        );

        $fresh = $company->fresh();
        $this->assertSame(SubscriptionStatus::PAST_DUE->value, $fresh->subscription_status);
        $this->assertNotNull($fresh->subscription_grace_ends_at);
        $this->assertTrue($fresh->subscription_grace_ends_at->isFuture());

        $this->withToken($this->ownerToken($user))->getJson('/api/v1/dashboard/overview')->assertOk();
    }

    /**
     * @return array{company: Company, owner: User, admin: User, supervisor: User, agent: User}
     */
    private function lockedWorkspaceWithTeam(array $companyAttributes = []): array
    {
        ['company' => $company, 'user' => $owner] = $this->createCompanyWithOwner(array_merge([
            'subscription_status' => SubscriptionStatus::SUSPENDED->value,
        ], $companyAttributes));
        $owner->forceFill(['name' => 'Clark Kent'])->save();

        $members = [];
        foreach (['admin' => 'Lois Lane', 'supervisor' => 'Jimmy Olsen', 'agent' => 'Perry White'] as $role => $name) {
            $members[$role] = User::factory()->create(['name' => $name, 'onboarding_completed_at' => now()]);
            $company->users()->attach($members[$role]->id, ['role' => $role, 'joined_at' => now()]);
        }

        return ['company' => $company, 'owner' => $owner] + $members;
    }

    public function test_workers_get_a_neutral_lock_with_contact_names_only(): void
    {
        ['supervisor' => $supervisor, 'agent' => $agent] = $this->lockedWorkspaceWithTeam();

        foreach ([$supervisor, $agent] as $worker) {
            $this->app['auth']->forgetGuards();
            $response = $this->withToken($this->ownerToken($worker))
                ->getJson('/api/v1/dashboard/overview');

            $response->assertStatus(402)
                ->assertJsonPath('code', 'workspace_paused')
                ->assertJsonPath('data.contacts', [
                    ['name' => 'Clark Kent', 'role' => 'owner'],
                    ['name' => 'Lois Lane', 'role' => 'admin'],
                ])
                ->assertJsonMissingPath('data.subscription_status')
                ->assertJsonMissingPath('data.grace_ends_at');

            $this->assertStringNotContainsStringIgnoringCase('subscription', (string) $response->json('message'));
            $this->assertStringNotContainsString('@', json_encode($response->json('data.contacts')));
        }
    }

    public function test_company_created_users_are_blocked_too(): void
    {
        // Agents, supervisors and admins created inside a company carry an
        // internal_role. They use the agent app (PWA / APK) and must be
        // blocked like everyone else, not skip the billing check.
        ['company' => $company, 'owner' => $owner] = $this->lockedWorkspaceWithTeam();

        $created = [];
        foreach (['agent', 'supervisor', 'admin'] as $role) {
            $created[$role] = User::factory()->create([
                'internal_role' => $role,
                'onboarding_completed_at' => now(),
            ]);
            $company->users()->attach($created[$role]->id, ['role' => $role, 'joined_at' => now()]);
        }

        foreach (['agent', 'supervisor'] as $role) {
            foreach (['/api/v1/dashboard/overview', '/api/v1/tracking/socket-authorization'] as $uri) {
                $this->app['auth']->forgetGuards();
                $this->withToken($this->ownerToken($created[$role]))
                    ->getJson($uri)
                    ->assertStatus(402)
                    ->assertJsonPath('code', 'workspace_paused');
            }
        }

        $this->app['auth']->forgetGuards();
        $this->withToken($this->ownerToken($created['admin']))
            ->getJson('/api/v1/dashboard/overview')
            ->assertStatus(402)
            ->assertJsonPath('code', 'subscription_suspended');
    }

    public function test_owner_and_admin_get_the_billing_lock(): void
    {
        ['owner' => $owner, 'admin' => $admin] = $this->lockedWorkspaceWithTeam();

        foreach ([$owner, $admin] as $manager) {
            $this->app['auth']->forgetGuards();
            $this->withToken($this->ownerToken($manager))
                ->getJson('/api/v1/dashboard/overview')
                ->assertStatus(402)
                ->assertJsonPath('code', 'subscription_suspended');
        }
    }

    public function test_grace_and_lock_emails_go_to_owner_and_admins_only(): void
    {
        Notification::fake();

        [
            'company' => $company, 'owner' => $owner, 'admin' => $admin,
            'supervisor' => $supervisor, 'agent' => $agent,
        ] = $this->lockedWorkspaceWithTeam(['subscription_status' => SubscriptionStatus::PENDING_PAYMENT->value]);

        app(CompanySubscriptionService::class)->activateOfflinePayment(
            $company, 'up_to_5', BillingInterval::MONTHLY, now()->subMonth()->subDays(2),
        );

        $this->assertSame(SubscriptionStatus::GRACE->value, $company->fresh()->subscription_status);
        Notification::assertSentTo([$owner, $admin], \App\Notifications\SubscriptionGraceStartedNotification::class);
        Notification::assertNotSentTo([$supervisor, $agent], \App\Notifications\SubscriptionGraceStartedNotification::class);
    }

    public function test_cancelled_stripe_plan_follows_the_same_grace_rules(): void
    {
        ['company' => $company] = $this->createCompanyWithOwner([
            'subscription_status' => SubscriptionStatus::ACTIVE->value,
            'subscription_plan_key' => 'up_to_5',
        ]);

        $service = app(CompanySubscriptionService::class);

        // Cancelled, but the paid period still runs: keep full access.
        $service->syncFromStripeSubscription($company, \Stripe\Subscription::constructFrom([
            'id' => 'sub_test', 'status' => 'canceled', 'current_period_end' => now()->addDays(4)->timestamp,
        ]));
        $this->assertSame(SubscriptionStatus::ACTIVE->value, $company->fresh()->subscription_status);

        // Paid period ended 2 days ago: grace, like an offline or payment link plan.
        $service->syncFromStripeSubscription($company->fresh(), \Stripe\Subscription::constructFrom([
            'id' => 'sub_test', 'status' => 'canceled', 'current_period_end' => now()->subDays(2)->timestamp,
        ]));
        $fresh = $company->fresh();
        $this->assertSame(SubscriptionStatus::GRACE->value, $fresh->subscription_status);
        $this->assertTrue($fresh->subscription_grace_ends_at->isFuture());
    }

    public function test_payment_link_generation_and_resolution(): void
    {
        ['company' => $company] = $this->createCompanyWithOwner();
        $service = app(PaymentLinkService::class);

        $result = $service->generate(
            company: $company,
            planKey: 'up_to_10',
            interval: BillingInterval::MONTHLY,
        );

        $this->assertNotEmpty($result['url']);
        $payload = $service->publicPayload($result['token']);
        $this->assertSame('Test Company', $payload['company_name']);
        $this->assertSame('up_to_10', $payload['plan_key']);
    }

    public function test_lifecycle_command_moves_expired_subscription_to_grace_and_then_suspended(): void
    {
        Notification::fake();

        ['company' => $company] = $this->createCompanyWithOwner([
            'subscription_status' => SubscriptionStatus::ACTIVE->value,
            'subscription_plan_key' => 'up_to_5',
            'subscription_current_period_end' => now()->subDay(),
        ]);

        app(SubscriptionLifecycleService::class)->process();

        $company->refresh();
        $this->assertSame(SubscriptionStatus::GRACE->value, $company->subscription_status);
        $this->assertNotNull($company->subscription_grace_ends_at);

        $company->forceFill([
            'subscription_grace_ends_at' => now()->subDay(),
        ])->save();

        app(SubscriptionLifecycleService::class)->process();

        $this->assertSame(SubscriptionStatus::SUSPENDED->value, $company->fresh()->subscription_status);
    }

    public function test_assigned_plan_is_a_default_not_a_lock_in_the_catalog(): void
    {
        ['user' => $user] = $this->createCompanyWithOwner([
            'assigned_plan_key' => 'up_to_10',
        ]);

        $response = $this->withToken($this->ownerToken($user))
            ->getJson('/api/v1/billing/plans');

        $response->assertOk();
        $keys = array_column($response->json('data.plans'), 'key');
        $this->assertContains('up_to_10', $keys);
        $this->assertTrue($response->json('data.billing_status.can_choose_plan'));
        $this->assertSame('up_to_10', $response->json('data.billing_status.assigned_plan_key'));
    }

    public function test_checkout_returns_validation_error_when_stripe_is_not_configured(): void
    {
        ['user' => $user] = $this->createCompanyWithOwner();

        config()->set('cashier.key', '');
        config()->set('cashier.secret', '');

        $response = $this->withToken($this->ownerToken($user))
            ->postJson('/api/v1/billing/checkout', [
                'plan_key' => 'up_to_5',
                'interval' => 'monthly',
                'context' => 'onboarding',
            ]);

        $response->assertStatus(422)
            ->assertJsonPath('errors.billing.0', 'Billing is temporarily unavailable. Please contact support to complete your subscription.');
    }

    public function test_payment_link_checkout_returns_validation_error_when_stripe_is_not_configured(): void
    {
        ['company' => $company] = $this->createCompanyWithOwner();

        config()->set('cashier.key', '');
        config()->set('cashier.secret', '');

        $token = app(PaymentLinkService::class)->generate(
            company: $company,
            planKey: 'up_to_10',
            interval: BillingInterval::MONTHLY,
        )['token'];

        $response = $this->postJson('/api/v1/billing/payment-link/' . $token . '/checkout');

        $response->assertStatus(422)
            ->assertJsonPath('errors.billing.0', 'Billing is temporarily unavailable. Please contact support to complete your subscription.');
    }

    public function test_soft_deleted_users_do_not_consume_seats(): void
    {
        ['company' => $company] = $this->createCompanyWithOwner();
        $this->activateCompanySubscription($company, 'up_to_5');

        $member = User::factory()->create(['internal_role' => 'agent']);
        $company->users()->attach($member->id, [
            'role' => 'agent',
            'joined_at' => now(),
        ]);

        $service = app(CompanySeatLimitService::class);
        $this->assertSame(2, $service->countMembers($company->fresh()));

        $member->delete();

        $this->assertSame(1, $service->countMembers($company->fresh()));
    }

    public function test_missing_plan_key_on_active_company_blocks_adds(): void
    {
        ['company' => $company] = $this->createCompanyWithOwner([
            'subscription_status' => SubscriptionStatus::ACTIVE->value,
            'subscription_plan_key' => null,
        ]);

        $this->expectException(ValidationException::class);
        $this->expectExceptionMessage('Subscription plan is not configured');

        app(CompanySeatLimitService::class)->assertCanAddMember($company->fresh());
    }

    public function test_cannot_switch_to_plan_below_current_seat_usage(): void
    {
        ['company' => $company] = $this->createCompanyWithOwner();
        $this->activateCompanySubscription($company, 'up_to_10');

        for ($i = 0; $i < 6; $i++) {
            $company->users()->attach(User::factory()->create([
                'internal_role' => 'agent',
            ])->id, [
                'role' => 'agent',
                'joined_at' => now(),
            ]);
        }

        $this->expectException(ValidationException::class);
        $this->expectExceptionMessage('Remove');

        app(CompanySeatLimitService::class)->assertCanSwitchToPlan($company->fresh(), 'up_to_5');
    }

    public function test_change_plan_requires_active_stripe_subscription(): void
    {
        ['user' => $user, 'company' => $company] = $this->createCompanyWithOwner();
        $this->activateCompanySubscription($company, 'up_to_5');

        config()->set('cashier.key', 'pk_test_x');
        config()->set('cashier.secret', 'sk_test_x');

        $response = $this->withToken($this->ownerToken($user))
            ->postJson('/api/v1/billing/change-plan', [
                'plan_key' => 'up_to_10',
                'interval' => 'monthly',
            ]);

        $response->assertStatus(422)
            ->assertJsonPath(
                'errors.plan_key.0',
                'No active Stripe subscription found. Use checkout to start or convert your plan.',
            );
    }

    public function test_checkout_upgrade_rejected_when_active_stripe_subscription_exists(): void
    {
        ['user' => $user, 'company' => $company] = $this->createCompanyWithOwner([
            'stripe_id' => 'cus_test_seats',
        ]);
        $this->activateCompanySubscription($company, 'up_to_5');

        DB::table('subscriptions')->insert([
            'company_id' => $company->id,
            'type' => 'default',
            'stripe_id' => 'sub_test_seats_' . $company->id,
            'stripe_status' => 'active',
            'stripe_price' => 'price_test',
            'quantity' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $response = $this->withToken($this->ownerToken($user))
            ->postJson('/api/v1/billing/checkout', [
                'plan_key' => 'up_to_10',
                'interval' => 'monthly',
                'context' => 'upgrade',
            ]);

        $response->assertStatus(422)
            ->assertJsonPath(
                'errors.plan_key.0',
                'You already have an active Stripe subscription. Use Change plan to switch plans.',
            );
    }

    public function test_assigned_plan_allows_other_plans_and_intervals_on_change_plan(): void
    {
        ['user' => $user, 'company' => $company] = $this->createCompanyWithOwner([
            'assigned_plan_key' => 'up_to_5',
            'assigned_billing_interval' => 'monthly',
            'stripe_id' => 'cus_locked',
        ]);
        $this->activateCompanySubscription($company, 'up_to_5');

        DB::table('subscriptions')->insert([
            'company_id' => $company->id,
            'type' => 'default',
            'stripe_id' => 'sub_locked_' . $company->id,
            'stripe_status' => 'active',
            'stripe_price' => 'price_test',
            'quantity' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        config()->set('cashier.key', 'pk_test_x');
        config()->set('cashier.secret', 'sk_test_x');

        foreach ([['up_to_10', 'monthly'], ['up_to_5', 'annual']] as [$planKey, $interval]) {
            $response = $this->withToken($this->ownerToken($user))
                ->postJson('/api/v1/billing/change-plan', [
                    'plan_key' => $planKey,
                    'interval' => $interval,
                ]);

            // It may still fail further on (no real Stripe in tests), but never
            // because the plan or interval differs from the assigned one.
            $this->assertNotSame(
                'Your account is assigned to a specific plan. Please select the assigned plan.',
                $response->json('errors.plan_key.0'),
            );
            $this->assertNull($response->json('errors.interval.0'));
        }
    }

    public function test_checkout_upgrade_context_allowed_for_offline_paid_without_stripe_sub(): void
    {
        ['user' => $user, 'company' => $company] = $this->createCompanyWithOwner([
            'subscription_status' => SubscriptionStatus::ACTIVE->value,
            'subscription_plan_key' => 'up_to_5',
            'subscription_billing_interval' => 'monthly',
            'subscription_current_period_start' => now(),
            'subscription_current_period_end' => now()->addMonth(),
            // Unlocked offline-paid (no assigned_plan_key) can self-serve upgrade via checkout.
            'assigned_plan_key' => null,
            'assigned_billing_interval' => null,
        ]);

        config()->set('cashier.key', '');
        config()->set('cashier.secret', '');

        $response = $this->withToken($this->ownerToken($user))
            ->postJson('/api/v1/billing/checkout', [
                'plan_key' => 'up_to_10',
                'interval' => 'monthly',
                'context' => 'upgrade',
            ]);

        // Offline paid has no Cashier sub, so upgrade checkout is allowed until Stripe config fails.
        $response->assertStatus(422)
            ->assertJsonPath('errors.billing.0', 'Billing is temporarily unavailable. Please contact support to complete your subscription.');
    }

    public function test_admin_can_update_offline_plan_for_company(): void
    {
        $this->withoutMiddleware(PreventRequestForgery::class);

        ['company' => $company] = $this->createCompanyWithOwner();
        $this->activateCompanySubscription($company, 'up_to_5');

        $admin = Admin::create([
            'name' => 'Billing Admin',
            'email' => 'billing-admin@example.com',
            'password' => 'StrongPass123!',
            'role' => 'super_admin',
            'is_active' => true,
        ]);

        $this->actingAs($admin, 'admin')
            ->post(route('admin.billing.companies.offline-plan.update', $company), [
                'plan_key' => 'up_to_10',
                'interval' => 'annual',
                'payment_start_date' => '2026-06-01',
            ])
            ->assertRedirect();

        $company->refresh();
        $this->assertSame('up_to_10', $company->subscription_plan_key);
        $this->assertSame('annual', $company->subscription_billing_interval);
        $this->assertSame('2026-06-01', $company->subscription_current_period_start?->format('Y-m-d'));
        $this->assertSame('2027-06-01', $company->subscription_current_period_end?->format('Y-m-d'));
        $this->assertSame(10, app(CompanySeatLimitService::class)->seatLimit($company));
    }

    public function test_demo_company_with_plan_key_can_add_past_seat_limit(): void
    {
        ['company' => $company] = $this->createCompanyWithOwner([
            'is_demo' => true,
            'subscription_status' => SubscriptionStatus::GRACE->value,
            'subscription_plan_key' => 'up_to_5',
            'subscription_grace_ends_at' => '2038-01-01 00:00:00',
        ]);
        $this->attachAgents($company, 4);

        $usage = app(CompanySeatLimitService::class)->usage($company->fresh());

        $this->assertNull($usage['limit']);
        $this->assertNull($usage['remaining']);
        app(CompanySeatLimitService::class)->assertCanAddMember($company->fresh());
    }

    public function test_long_lived_grace_without_demo_flag_can_add_past_seat_limit(): void
    {
        ['company' => $farGrace] = $this->createCompanyWithOwner([
            'is_demo' => false,
            'subscription_status' => SubscriptionStatus::GRACE->value,
            'subscription_plan_key' => 'up_to_5',
            'subscription_grace_ends_at' => '2038-01-01 00:00:00',
        ]);
        ['company' => $openGrace] = $this->createCompanyWithOwner([
            'is_demo' => false,
            'subscription_status' => SubscriptionStatus::GRACE->value,
            'subscription_plan_key' => 'up_to_5',
            'subscription_grace_ends_at' => null,
        ]);

        $this->attachAgents($farGrace, 4);
        $this->attachAgents($openGrace, 4);

        $service = app(CompanySeatLimitService::class);
        $service->assertCanAddMember($farGrace->fresh());
        $service->assertCanAddMember($openGrace->fresh());
        $this->assertNull($service->seatLimit($farGrace->fresh()));
        $this->assertNull($service->seatLimit($openGrace->fresh()));
    }

    public function test_short_grace_still_blocks_adds_at_seat_cap(): void
    {
        ['company' => $company] = $this->createCompanyWithOwner([
            'is_demo' => false,
            'subscription_status' => SubscriptionStatus::GRACE->value,
            'subscription_plan_key' => 'up_to_5',
            'subscription_grace_ends_at' => now()->addDays(3),
        ]);
        $this->attachAgents($company, 4);

        $this->expectException(ValidationException::class);
        $this->expectExceptionMessage('Your plan allows up to 5 users');

        app(CompanySeatLimitService::class)->assertCanAddMember($company->fresh());
    }

    public function test_lifecycle_delete_frees_a_seat_at_the_cap(): void
    {
        ['user' => $owner, 'company' => $company] = $this->createCompanyWithOwner();
        $this->activateCompanySubscription($company, 'up_to_5');
        $member = $this->attachAgents($company, 4);
        $service = app(CompanySeatLimitService::class);

        try {
            $service->assertCanAddMember($company->fresh());
            $this->fail('Expected the plan seat cap to block another member.');
        } catch (ValidationException $exception) {
            $this->assertStringContainsString('Your plan allows up to 5 users', $exception->getMessage());
        }

        app(InternalUserLifecycleService::class)->delete($owner, $member, (int) $company->id);

        $service->assertCanAddMember($company->fresh());
        $this->assertSoftDeleted('users', ['id' => $member->id]);
        $this->assertDatabaseMissing('company_users', [
            'company_id' => $company->id,
            'user_id' => $member->id,
        ]);
    }

    public function test_admin_delete_frees_the_seat_and_detaches_membership(): void
    {
        ['company' => $company] = $this->createCompanyWithOwner();
        $this->activateCompanySubscription($company, 'up_to_5');
        $member = $this->attachAgents($company, 1);
        $service = app(CompanySeatLimitService::class);

        $this->assertSame(2, $service->countMembers($company->fresh()));

        app(UserAdminService::class)->delete($member);

        $this->assertSame(1, $service->countMembers($company->fresh()));
        $this->assertSoftDeleted('users', ['id' => $member->id]);
        $this->assertDatabaseMissing('company_users', [
            'company_id' => $company->id,
            'user_id' => $member->id,
        ]);
    }

    public function test_removing_demo_clears_long_lived_grace_and_restores_the_seat_cap(): void
    {
        ['company' => $complimentary] = $this->createCompanyWithOwner([
            'subscription_plan_key' => 'up_to_5',
        ]);
        $complimentary = app(DemoCompanyService::class)->markAsDemo($complimentary);
        $this->attachAgents($complimentary, 4);
        app(CompanySeatLimitService::class)->assertCanAddMember($complimentary->fresh());

        $complimentary = app(DemoCompanyService::class)->unmarkDemo($complimentary->fresh());

        $this->assertFalse((bool) $complimentary->is_demo);
        $this->assertSame(SubscriptionStatus::NONE->value, $complimentary->subscription_status);
        $this->assertNull($complimentary->subscription_grace_ends_at);
        $this->assertFalse($complimentary->hasComplimentaryAccess());

        try {
            app(CompanySeatLimitService::class)->assertCanAddMember($complimentary);
            $this->fail('Expected subscription access to be required after demo access is removed.');
        } catch (ValidationException $exception) {
            $this->assertStringContainsString('active subscription is required', $exception->getMessage());
        }

        ['company' => $paidDemo] = $this->createCompanyWithOwner();
        $paidDemo = $this->activateCompanySubscription($paidDemo, 'up_to_5');
        $paidDemo->forceFill(['is_demo' => true])->save();
        $this->attachAgents($paidDemo, 4);
        app(CompanySeatLimitService::class)->assertCanAddMember($paidDemo->fresh());

        $paidDemo = app(DemoCompanyService::class)->unmarkDemo($paidDemo->fresh());

        $this->assertSame(SubscriptionStatus::ACTIVE->value, $paidDemo->subscription_status);
        $this->assertFalse($paidDemo->hasComplimentaryAccess());

        try {
            app(CompanySeatLimitService::class)->assertCanAddMember($paidDemo);
            $this->fail('Expected the paid plan seat cap to apply after demo access is removed.');
        } catch (ValidationException $exception) {
            $this->assertStringContainsString('Your plan allows up to 5 users', $exception->getMessage());
        }
    }

    private function attachAgents(Company $company, int $count): User
    {
        $member = null;

        for ($i = 0; $i < $count; $i++) {
            $member = User::factory()->create([
                'internal_role' => 'agent',
            ]);
            $company->users()->attach($member->id, [
                'role' => 'agent',
                'joined_at' => now(),
            ]);
        }

        return $member;
    }
}
