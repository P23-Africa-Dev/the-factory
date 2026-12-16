<?php

declare(strict_types=1);

namespace Tests\Feature\Billing;

use App\Enums\SubscriptionStatus;
use App\Models\Admin;
use App\Models\PaymentSupportRequest;
use App\Models\User;
use App\Notifications\PaymentSupportRequestedNotification;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\Notification;
use Tests\Support\ActivatesCompanySubscription;
use Tests\TestCase;

class PaymentSupportRequestTest extends TestCase
{
    use ActivatesCompanySubscription;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withBillingEnforcement();
        config(['billing.support_email' => 'billing-help@example.com']);
    }

    private function lockedCompany(): array
    {
        return $this->createCompanyWithOwner([
            'subscription_status' => SubscriptionStatus::SUSPENDED->value,
            'subscription_plan_key' => 'up_to_5',
            'subscription_billing_interval' => 'monthly',
            'subscription_current_period_end' => now()->subDays(10),
        ]);
    }

    public function test_owner_request_is_saved_and_emailed_to_billing_support(): void
    {
        Notification::fake();
        ['company' => $company, 'user' => $owner] = $this->lockedCompany();

        $this->withToken($this->ownerToken($owner))
            ->postJson('/api/v1/billing/support-request', [
                'reason' => 'managed_by_factory23',
                'message' => 'We usually pay by bank transfer.',
            ])
            ->assertCreated()
            ->assertJsonPath('data.already_open', false);

        $request = PaymentSupportRequest::query()->sole();
        $this->assertSame($company->id, $request->company_id);
        $this->assertSame($owner->id, $request->requested_by_user_id);
        $this->assertSame('open', $request->status);
        $this->assertSame('suspended', $request->subscription_status);
        $this->assertSame('up_to_5', $request->plan_key);

        Notification::assertSentOnDemand(
            PaymentSupportRequestedNotification::class,
            fn ($notification, $channels, AnonymousNotifiable $notifiable) => $notifiable->routes['mail'] === 'billing-help@example.com',
        );

        $this->withToken($this->ownerToken($owner))
            ->getJson('/api/v1/billing/status')
            ->assertOk()
            ->assertJsonPath('data.payment_support_request.id', $request->id);
    }

    public function test_support_email_renders_with_the_request_details(): void
    {
        ['company' => $company, 'user' => $owner] = $this->lockedCompany();
        $request = PaymentSupportRequest::query()->create([
            'company_id' => $company->id,
            'requested_by_user_id' => $owner->id,
            'reason' => 'managed_by_factory23',
            'message' => 'We usually pay by bank transfer.',
            'status' => 'open',
            'subscription_status' => 'suspended',
            'plan_key' => 'up_to_5',
            'billing_interval' => 'monthly',
        ]);

        $html = (string) (new PaymentSupportRequestedNotification($request))
            ->toMail(new AnonymousNotifiable())
            ->render();

        $this->assertStringContainsString($company->name, $html);
        $this->assertStringContainsString($owner->email, $html);
        $this->assertStringContainsString('Wants Factory23 to handle their payment', $html);
        $this->assertStringContainsString('We usually pay by bank transfer.', $html);
        $this->assertStringContainsString(route('admin.billing.support-requests.show', $request), $html);
    }

    public function test_repeat_taps_do_not_create_duplicates_or_extra_emails(): void
    {
        Notification::fake();
        ['user' => $owner] = $this->lockedCompany();
        $token = $this->ownerToken($owner);

        $this->withToken($token)->postJson('/api/v1/billing/support-request', ['reason' => 'card_payment_issue'])->assertCreated();
        $this->withToken($token)->postJson('/api/v1/billing/support-request', ['reason' => 'other'])
            ->assertOk()
            ->assertJsonPath('data.already_open', true);

        $this->assertSame(1, PaymentSupportRequest::query()->count());
        Notification::assertSentOnDemandTimes(PaymentSupportRequestedNotification::class, 1);
    }

    public function test_workers_cannot_send_payment_requests(): void
    {
        Notification::fake();
        ['company' => $company] = $this->lockedCompany();
        $agent = User::factory()->create(['internal_role' => 'agent', 'onboarding_completed_at' => now()]);
        $company->users()->attach($agent->id, ['role' => 'agent', 'joined_at' => now()]);

        $this->withToken($this->ownerToken($agent))
            ->postJson('/api/v1/billing/support-request', ['reason' => 'other'])
            ->assertStatus(422);

        $this->assertSame(0, PaymentSupportRequest::query()->count());
        Notification::assertNothingSent();
    }

    public function test_control_dashboard_lists_and_follows_up_requests(): void
    {
        $this->withoutMiddleware(PreventRequestForgery::class);
        Notification::fake();
        ['company' => $company, 'user' => $owner] = $this->lockedCompany();

        $this->withToken($this->ownerToken($owner))
            ->postJson('/api/v1/billing/support-request', ['reason' => 'card_payment_issue'])
            ->assertCreated();
        $request = PaymentSupportRequest::query()->sole();

        $admin = Admin::create([
            'name' => 'Billing Admin',
            'email' => 'billing-admin@example.com',
            'password' => 'StrongPass123!',
            'role' => 'super_admin',
            'is_active' => true,
        ]);

        $this->actingAs($admin, 'admin')
            ->get(route('admin.billing.support-requests.index'))
            ->assertOk()
            ->assertSee($company->name);

        $this->actingAs($admin, 'admin')
            ->get(route('admin.billing.support-requests.show', $request))
            ->assertOk()
            ->assertSee($owner->email);

        $this->actingAs($admin, 'admin')
            ->patch(route('admin.billing.support-requests.update', $request), [
                'status' => 'resolved',
                'admin_notes' => 'Called the owner, payment link sent.',
            ])
            ->assertRedirect();

        $request->refresh();
        $this->assertSame('resolved', $request->status);
        $this->assertSame($admin->id, $request->handled_by_admin_id);
        $this->assertNotNull($request->resolved_at);

        // Once resolved, the workspace can ask again.
        $this->withToken($this->ownerToken($owner))
            ->postJson('/api/v1/billing/support-request', ['reason' => 'other'])
            ->assertCreated();
    }
}
