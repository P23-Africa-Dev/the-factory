<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Maps a per-email reply address (r-{token}@<reply domain>) back to the
 * company, mailbox and CRM message it was sent from.
 */
class EmailReplyRoute extends Model
{
    protected $fillable = [
        'token',
        'company_id',
        'email_account_id',
        'provider_message_id',
        'message_id_header',
    ];

    public function emailAccount(): BelongsTo
    {
        return $this->belongsTo(EmailAccount::class)->withTrashed();
    }
}
