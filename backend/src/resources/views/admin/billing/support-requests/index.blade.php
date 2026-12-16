@extends('layouts.admin')

@section('title', 'Payment Requests')
@section('page-title', 'Payment Requests')

@section('breadcrumb')
    <li class="breadcrumb-item"><a href="{{ route('admin.billing.index') }}" class="text-decoration-none"
            style="color:var(--text-muted)">Billing</a></li>
    <li class="breadcrumb-item active">Payment requests</li>
@endsection

@section('content')
    @php
        $badge = static fn (string $s) => match ($s) {
            'in_progress' => 'badge-pending',
            'resolved' => 'badge-approved',
            default => 'badge-rejected',
        };
        $open = (int) ($counts['open'] ?? 0);
        $inProgress = (int) ($counts['in_progress'] ?? 0);
        $resolved = (int) ($counts['resolved'] ?? 0);
        $tabs = [
            'active' => 'Needs follow up (' . ($open + $inProgress) . ')',
            'open' => "Open ($open)",
            'in_progress' => "In progress ($inProgress)",
            'resolved' => "Resolved ($resolved)",
            'all' => 'All',
        ];
    @endphp

    <p class="mb-3" style="font-size:.82rem;color:var(--text-secondary)">
        Workspace owners and admins who tapped "Need help paying? Contact Factory23" on a renewal screen.
        Each request is also emailed to {{ config('billing.support_email') }}.
    </p>

    <div class="d-flex flex-wrap gap-2 mb-3">
        @foreach ($tabs as $key => $label)
            <a href="{{ route('admin.billing.support-requests.index', ['status' => $key]) }}"
                class="btn btn-sm {{ $status === $key ? 'btn-primary' : 'btn-outline-secondary' }}">{{ $label }}</a>
        @endforeach
    </div>

    <div class="metric-card p-0 overflow-hidden">
        <div class="table-responsive">
            <table class="table admin-table mb-0">
                <thead>
                    <tr>
                        <th>Company</th>
                        <th>Requested by</th>
                        <th>Reason</th>
                        <th>Billing</th>
                        <th>Status</th>
                        <th>Received</th>
                        <th class="text-end"></th>
                    </tr>
                </thead>
                <tbody>
                    @forelse ($requests as $item)
                        <tr>
                            <td>
                                <div class="fw-semibold">{{ $item->company?->name ?? 'Deleted company' }}</div>
                                <div style="font-size:.75rem;color:var(--text-muted)">{{ $item->company?->company_id }}</div>
                            </td>
                            <td>
                                <div>{{ $item->requestedBy?->name ?? '—' }}</div>
                                <div style="font-size:.75rem;color:var(--text-muted)">{{ $item->requestedBy?->email }}</div>
                            </td>
                            <td style="font-size:.82rem">{{ $item->reasonLabel() }}</td>
                            <td style="font-size:.8rem">
                                {{ ucfirst(str_replace('_', ' ', (string) $item->subscription_status)) ?: '—' }}
                                <div style="font-size:.75rem;color:var(--text-muted)">{{ $item->plan_key }} {{ $item->billing_interval }}</div>
                            </td>
                            <td><span class="badge-status {{ $badge($item->status) }}">{{ $item->statusLabel() }}</span></td>
                            <td style="font-size:.8rem">{{ $item->created_at?->format('M j, Y H:i') }}</td>
                            <td class="text-end">
                                <a href="{{ route('admin.billing.support-requests.show', $item) }}" class="btn btn-sm btn-outline-primary">Open</a>
                            </td>
                        </tr>
                    @empty
                        <tr>
                            <td colspan="7" class="text-center py-4" style="color:var(--text-muted)">No requests here.</td>
                        </tr>
                    @endforelse
                </tbody>
            </table>
        </div>
    </div>

    <div class="mt-3">{{ $requests->links() }}</div>
@endsection
