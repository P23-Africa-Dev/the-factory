<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin\Billing;

use App\Http\Controllers\Controller;
use App\Models\Admin;
use App\Models\PaymentSupportRequest;
use App\Services\Admin\AdminActionLogger;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\View\View;

/** Follow up on "Need help paying? Contact Factory23" requests. */
class AdminPaymentSupportRequestController extends Controller
{
    public function __construct(private readonly AdminActionLogger $actionLogger) {}

    public function index(Request $request): View
    {
        $status = (string) $request->query('status', 'active');

        $query = PaymentSupportRequest::query()
            ->with(['company:id,name,company_id,subscription_status', 'requestedBy:id,name,email', 'handledBy:id,name'])
            ->latest('id');

        match ($status) {
            'active' => $query->where('status', '!=', PaymentSupportRequest::STATUS_RESOLVED),
            'all' => null,
            default => in_array($status, PaymentSupportRequest::STATUSES, true)
                ? $query->where('status', $status)
                : $query->where('status', '!=', PaymentSupportRequest::STATUS_RESOLVED),
        };

        $counts = PaymentSupportRequest::query()
            ->selectRaw('status, count(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status');

        return view('admin.billing.support-requests.index', [
            'requests' => $query->paginate(25)->withQueryString(),
            'status' => $status,
            'counts' => $counts,
        ]);
    }

    public function show(PaymentSupportRequest $supportRequest): View
    {
        $supportRequest->load(['company', 'requestedBy', 'handledBy']);

        $role = $supportRequest->requestedBy && $supportRequest->company
            ? $supportRequest->company->users()->whereKey($supportRequest->requestedBy->id)->first()?->pivot?->role
            : null;

        return view('admin.billing.support-requests.show', [
            'supportRequest' => $supportRequest,
            'requesterRole' => $role,
            'ownerUser' => $supportRequest->company?->owner(),
        ]);
    }

    public function update(Request $request, PaymentSupportRequest $supportRequest): RedirectResponse
    {
        $admin = auth('admin')->user();

        if (! $admin instanceof Admin) {
            abort(403, 'Unauthorized.');
        }

        $validated = $request->validate([
            'status' => ['required', 'string', Rule::in(PaymentSupportRequest::STATUSES)],
            'admin_notes' => ['nullable', 'string', 'max:5000'],
        ]);

        $status = (string) $validated['status'];

        $supportRequest->forceFill([
            'status' => $status,
            'admin_notes' => $validated['admin_notes'] ?? null,
            'handled_by_admin_id' => $status === PaymentSupportRequest::STATUS_OPEN
                ? $supportRequest->handled_by_admin_id
                : $admin->id,
            'resolved_at' => $status === PaymentSupportRequest::STATUS_RESOLVED
                ? ($supportRequest->resolved_at ?? now())
                : null,
        ])->save();

        $this->actionLogger->log('billing.payment_support_request.updated', 'payment_support_request', (string) $supportRequest->id, [
            'company_id' => (int) $supportRequest->company_id,
            'status' => $status,
        ]);

        return back()->with('status', 'Request updated.');
    }
}
