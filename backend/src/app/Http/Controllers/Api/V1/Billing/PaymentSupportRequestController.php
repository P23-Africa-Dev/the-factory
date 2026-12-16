<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1\Billing;

use App\Http\Controllers\Controller;
use App\Models\PaymentSupportRequest;
use App\Services\Billing\CompanySubscriptionService;
use App\Services\Billing\PaymentSupportRequestService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** "Need help paying? Contact Factory23" from the renewal screens. Owner and admin only. */
class PaymentSupportRequestController extends Controller
{
    public function __invoke(
        Request $request,
        CompanySubscriptionService $subscriptions,
        PaymentSupportRequestService $supportRequests,
    ): JsonResponse {
        $validated = $request->validate([
            'reason' => ['required', 'string', Rule::in(array_keys(PaymentSupportRequest::REASONS))],
            'message' => ['nullable', 'string', 'max:1000'],
        ]);

        $user = $request->user();
        $company = $subscriptions->billableCompanyForManagement($user);

        ['request' => $supportRequest, 'created' => $created] = $supportRequests->submit(
            company: $company,
            user: $user,
            reason: (string) $validated['reason'],
            message: isset($validated['message']) ? (string) $validated['message'] : null,
        );

        return response()->json([
            'success' => true,
            'message' => $created
                ? 'Request sent. The Factory23 team will be in touch.'
                : 'You already have a request open. The Factory23 team will be in touch.',
            'data' => [
                'id' => (int) $supportRequest->id,
                'status' => (string) $supportRequest->status,
                'reason' => (string) $supportRequest->reason,
                'created_at' => $supportRequest->created_at?->toIso8601String(),
                'already_open' => ! $created,
            ],
            'errors' => null,
        ], $created ? 201 : 200);
    }
}
