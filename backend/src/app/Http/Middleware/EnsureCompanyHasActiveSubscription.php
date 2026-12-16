<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Enums\SubscriptionStatus;
use App\Models\User;
use App\Services\Billing\BillingEnforcementSettingService;
use App\Services\Billing\SubscriptionStateReconciler;
use App\Services\Company\CompanyContextService;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureCompanyHasActiveSubscription
{
    public function __construct(
        private readonly CompanyContextService $companyContext,
        private readonly BillingEnforcementSettingService $billingEnforcement,
        private readonly SubscriptionStateReconciler $reconciler,
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        if ($request->attributes->has('support_access_session')) {
            return $next($request);
        }

        if (! $this->billingEnforcement->isEnabled()) {
            return $next($request);
        }

        if (app()->environment('testing') && ! config('billing.enforce_in_tests')) {
            return $next($request);
        }

        $user = $request->user();

        if (! $user instanceof User) {
            return $next($request);
        }

        // Note: `internal_role` is set on every agent, supervisor and admin a
        // company creates (it is not a Factory23 staff flag), so it must not
        // skip this check. Factory23 staff use the separate admin guard, and
        // support sessions are let through above.

        if ($this->isExempt($request)) {
            return $next($request);
        }

        try {
            ['company' => $company] = $this->companyContext->resolve($user, $this->companyIdFromRequest($request));
        } catch (\Throwable) {
            return $next($request);
        }

        // Apply any period or grace expiry right now rather than waiting for
        // the nightly billing job, so access matches the dates immediately.
        try {
            $this->reconciler->reconcile($company);
        } catch (\Throwable) {
            // Fall through: the date aware access check below still applies.
        }

        if ($company->hasEffectiveSubscriptionAccess()) {
            return $next($request);
        }

        $status = $company->subscriptionStatusEnum();

        // Supervisors, members and agents are not told about billing. They get
        // a neutral notice and the names of the people who can restore access.
        if (! $company->isBillingManager($user)) {
            return self::workspacePausedResponse($company->name, $company->workspaceContacts());
        }

        $code = match ($status) {
            SubscriptionStatus::SUSPENDED => 'subscription_suspended',
            SubscriptionStatus::GRACE => 'subscription_grace_expired',
            SubscriptionStatus::PAST_DUE => 'subscription_past_due',
            default => 'subscription_required',
        };

        $message = match ($status) {
            SubscriptionStatus::SUSPENDED => 'Your subscription has expired. Please renew to restore access to your dashboard.',
            SubscriptionStatus::GRACE => 'Your grace period has ended. Please renew to restore access to your dashboard.',
            SubscriptionStatus::PAST_DUE => 'Your last payment failed. Please update your billing to restore dashboard access.',
            default => 'A subscription is required before you can access the dashboard.',
        };

        return self::blockedResponse(
            message: $message,
            code: $code,
            companyName: $company->name,
            subscriptionStatus: $status->value,
            assignedPlanKey: $company->assigned_plan_key,
            graceEndsAt: $company->subscription_grace_ends_at,
            canChoosePlan: $company->canChoosePlan(),
        );
    }

    private function isExempt(Request $request): bool
    {
        if ($request->is('api/v1/billing*')) {
            return true;
        }

        if ($request->is('api/v1/map-credits*')) {
            return true;
        }

        if ($request->is('api/v1/map/poi-display*')) {
            return true;
        }

        if ($request->is('api/v1/user/me')) {
            return true;
        }

        if ($request->is('api/v1/auth/logout')) {
            return true;
        }

        if ($request->is('api/v1/onboarding/workspace')) {
            return true;
        }

        return false;
    }

    private function companyIdFromRequest(Request $request): ?int
    {
        $companyId = $request->header('X-Company-Id') ?? $request->input('company_id');

        return $companyId !== null ? (int) $companyId : null;
    }

    /**
     * @param  list<array{name: string, role: string}>  $contacts
     */
    public static function workspacePausedResponse(string $companyName, array $contacts): JsonResponse
    {
        return response()->json([
            'success' => false,
            'message' => "Access to {$companyName} has been paused because of an issue with the workspace account. Contact your workspace owner or admin to restore access.",
            'data' => [
                'company_name' => $companyName,
                'contacts' => $contacts,
            ],
            'errors' => null,
            'code' => 'workspace_paused',
        ], 402);
    }

    public static function blockedResponse(
        string $message,
        string $code,
        string $companyName,
        string $subscriptionStatus,
        ?string $assignedPlanKey,
        ?\Carbon\CarbonInterface $graceEndsAt,
        bool $canChoosePlan,
    ): JsonResponse {
        return response()->json([
            'success' => false,
            'message' => $message,
            'data' => [
                'company_name' => $companyName,
                'subscription_status' => $subscriptionStatus,
                'assigned_plan_key' => $assignedPlanKey,
                'grace_ends_at' => $graceEndsAt?->toIso8601String(),
                'can_choose_plan' => $canChoosePlan,
            ],
            'errors' => null,
            'code' => $code,
        ], 402);
    }
}
