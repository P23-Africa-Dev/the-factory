<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PaymentSupportRequest extends Model
{
    public const STATUS_OPEN = 'open';
    public const STATUS_IN_PROGRESS = 'in_progress';
    public const STATUS_RESOLVED = 'resolved';

    public const STATUSES = [self::STATUS_OPEN, self::STATUS_IN_PROGRESS, self::STATUS_RESOLVED];

    /** Reasons offered in the app, with the label shown to support. */
    public const REASONS = [
        'managed_by_factory23' => 'Wants Factory23 to handle their payment',
        'card_payment_issue' => 'Having trouble paying by card (Stripe)',
        'other' => 'Something else',
    ];

    protected $fillable = [
        'company_id',
        'requested_by_user_id',
        'reason',
        'message',
        'status',
        'subscription_status',
        'plan_key',
        'billing_interval',
        'period_ends_at',
        'handled_by_admin_id',
        'admin_notes',
        'resolved_at',
    ];

    protected function casts(): array
    {
        return [
            'period_ends_at' => 'datetime',
            'resolved_at' => 'datetime',
        ];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function requestedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'requested_by_user_id');
    }

    public function handledBy(): BelongsTo
    {
        return $this->belongsTo(Admin::class, 'handled_by_admin_id');
    }

    public function reasonLabel(): string
    {
        return self::REASONS[$this->reason] ?? $this->reason;
    }

    public function isOpen(): bool
    {
        return $this->status !== self::STATUS_RESOLVED;
    }

    public function statusLabel(): string
    {
        return match ($this->status) {
            self::STATUS_IN_PROGRESS => 'In progress',
            self::STATUS_RESOLVED => 'Resolved',
            default => 'Open',
        };
    }
}
