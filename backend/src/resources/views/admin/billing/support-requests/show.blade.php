@extends('layouts.admin')

@section('title', 'Payment Request')
@section('page-title', 'Payment Request')

@section('breadcrumb')
    <li class="breadcrumb-item"><a href="{{ route('admin.billing.index') }}" class="text-decoration-none"
            style="color:var(--text-muted)">Billing</a></li>
    <li class="breadcrumb-item"><a href="{{ route('admin.billing.support-requests.index') }}" class="text-decoration-none"
            style="color:var(--text-muted)">Payment requests</a></li>
    <li class="breadcrumb-item active">#{{ $supportRequest->id }}</li>
@endsection

@section('content')
    @php
        $company = $supportRequest->company;
        $requester = $supportRequest->requestedBy;
    @endphp

    @if (session('status'))
        <div class="alert alert-success" style="font-size:.85rem">{{ session('status') }}</div>
    @endif

    <div class="row g-3">
        <div class="col-lg-7">
            <div class="metric-card p-4 mb-3">
                <div class="section-label"><i class="bi bi-life-preserver"></i>Request</div>
                <div class="detail-row">
                    <div class="detail-label">Reason</div>
                    <div class="detail-value">{{ $supportRequest->reasonLabel() }}</div>
                </div>
                <div class="detail-row">
                    <div class="detail-label">Message</div>
                    <div class="detail-value" style="white-space:pre-line">{{ $supportRequest->message ?: '—' }}</div>
                </div>
                <div class="detail-row">
                    <div class="detail-label">Received</div>
                    <div class="detail-value">{{ $supportRequest->created_at?->format('M j, Y H:i') }}</div>
                </div>
                <div class="detail-row">
                    <div class="detail-label">Status</div>
                    <div class="detail-value">{{ $supportRequest->statusLabel() }}
                        @if ($supportRequest->handledBy)
                            · {{ $supportRequest->handledBy->name }}
                        @endif
                        @if ($supportRequest->resolved_at)
                            · resolved {{ $supportRequest->resolved_at->format('M j, Y') }}
                        @endif
                    </div>
                </div>
            </div>

            <div class="metric-card p-4">
                <div class="section-label"><i class="bi bi-pencil-square"></i>Follow up</div>
                <form method="POST" action="{{ route('admin.billing.support-requests.update', $supportRequest) }}" class="d-grid gap-2">
                    @csrf
                    @method('PATCH')
                    <select name="status" class="form-select form-select-sm">
                        @foreach (\App\Models\PaymentSupportRequest::STATUSES as $value)
                            <option value="{{ $value }}" @selected(old('status', $supportRequest->status) === $value)>
                                {{ ucfirst(str_replace('_', ' ', $value)) }}
                            </option>
                        @endforeach
                    </select>
                    <textarea name="admin_notes" rows="4" class="form-control form-control-sm"
                        placeholder="Notes for the team, for example: called the owner, payment link sent">{{ old('admin_notes', $supportRequest->admin_notes) }}</textarea>
                    <button type="submit" class="btn btn-sm btn-primary">Save</button>
                </form>
                <p class="mt-2 mb-0" style="font-size:.75rem;color:var(--text-muted)">
                    To take payment, open the owner below and use Update plan (offline) or Generate Payment Link.
                </p>
            </div>
        </div>

        <div class="col-lg-5">
            <div class="metric-card p-4 mb-3">
                <div class="section-label"><i class="bi bi-building"></i>Workspace</div>
                <div class="detail-row">
                    <div class="detail-label">Company</div>
                    <div class="detail-value">{{ $company?->name ?? 'Deleted company' }}</div>
                </div>
                <div class="detail-row">
                    <div class="detail-label">Status now</div>
                    <div class="detail-value">{{ ucfirst(str_replace('_', ' ', (string) $company?->subscription_status)) }}</div>
                </div>
                <div class="detail-row">
                    <div class="detail-label">At request</div>
                    <div class="detail-value">
                        {{ ucfirst(str_replace('_', ' ', (string) $supportRequest->subscription_status)) }},
                        {{ $supportRequest->plan_key ?? '—' }} {{ $supportRequest->billing_interval }}
                        @if ($supportRequest->period_ends_at)
                            , ended {{ $supportRequest->period_ends_at->format('M j, Y') }}
                        @endif
                    </div>
                </div>
                @if ($ownerUser)
                    <a href="{{ route('admin.users.show', $ownerUser) }}" class="btn btn-sm btn-outline-primary w-100 mt-2">
                        <i class="bi bi-person me-1"></i>Open owner {{ $ownerUser->name }}
                    </a>
                @endif
            </div>

            <div class="metric-card p-4">
                <div class="section-label"><i class="bi bi-person-lines-fill"></i>Contact</div>
                <div class="detail-row">
                    <div class="detail-label">Name</div>
                    <div class="detail-value">{{ $requester?->name ?? '—' }}
                        @if ($requesterRole)
                            ({{ $requesterRole }})
                        @endif
                    </div>
                </div>
                <div class="detail-row">
                    <div class="detail-label">Email</div>
                    <div class="detail-value">
                        @if ($requester?->email)
                            <a href="mailto:{{ $requester->email }}">{{ $requester->email }}</a>
                        @else
                            —
                        @endif
                    </div>
                </div>
                <div class="detail-row">
                    <div class="detail-label">Phone</div>
                    <div class="detail-value">{{ $requester?->phone_number ?: '—' }}</div>
                </div>
            </div>
        </div>
    </div>
@endsection
