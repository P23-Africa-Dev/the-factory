<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Jobs\ProcessInboundReplyJob;
use App\Services\Email\Providers\ImapSmtpProvider;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

/**
 * Resend inbound webhook (email.received) for CRM reply routing. Replies to
 * "via Factory23" emails arrive at r-{token}@<reply domain>; each is queued for
 * ProcessInboundReplyJob, which files it with the lead and forwards it to the
 * user's mailbox. Requests are verified with Resend's (Svix) signature.
 */
class ResendInboundWebhookController extends Controller
{
    private const TOLERANCE_SECONDS = 300;

    public function __invoke(Request $request): JsonResponse
    {
        $secret = (string) config('services.email_accounts.platform_send.inbound_webhook_secret', '');

        if ($secret === '') {
            Log::warning('Resend inbound webhook received but RESEND_INBOUND_WEBHOOK_SECRET is not set.');

            return response()->json(['ok' => false, 'message' => 'Inbound email is not configured.'], 503);
        }

        if (! self::signatureIsValid(
            $secret,
            (string) $request->header('svix-id', ''),
            (string) $request->header('svix-timestamp', ''),
            (string) $request->header('svix-signature', ''),
            $request->getContent(),
        )) {
            return response()->json(['ok' => false, 'message' => 'Invalid signature.'], 401);
        }

        $event = json_decode($request->getContent(), true);

        if (! is_array($event) || ($event['type'] ?? null) !== 'email.received') {
            return response()->json(['ok' => true, 'ignored' => true]);
        }

        $data = is_array($event['data'] ?? null) ? $event['data'] : [];
        $emailId = trim((string) ($data['email_id'] ?? ''));
        $domain = ImapSmtpProvider::platformSendSettings()['reply_domain'];

        $recipients = array_merge(
            is_array($data['to'] ?? null) ? $data['to'] : [],
            is_array($data['cc'] ?? null) ? $data['cc'] : [],
            is_array($data['received_for'] ?? null) ? $data['received_for'] : [],
        );

        $tokens = [];
        foreach ($recipients as $recipient) {
            $token = ImapSmtpProvider::replyTokenFrom((string) $recipient, $domain);
            if ($token !== null) {
                $tokens[$token] = true;
            }
        }

        if ($emailId === '' || $tokens === []) {
            Log::info('Resend inbound email ignored: no reply-routing address.', ['email_id' => $emailId]);

            return response()->json(['ok' => true, 'ignored' => true]);
        }

        // One reply goes to one thread; take the first routing address.
        ProcessInboundReplyJob::dispatch($emailId, (string) array_key_first($tokens));

        return response()->json(['ok' => true]);
    }

    /**
     * Svix scheme: base64 HMAC-SHA256 of "{id}.{timestamp}.{body}", keyed with
     * the base64-decoded secret (after "whsec_"); the header may list several
     * space-separated "v1,<signature>" values.
     */
    public static function signatureIsValid(string $secret, string $id, string $timestamp, string $signatureHeader, string $body): bool
    {
        if ($id === '' || $timestamp === '' || $signatureHeader === '' || ! ctype_digit($timestamp)) {
            return false;
        }

        if (abs(time() - (int) $timestamp) > self::TOLERANCE_SECONDS) {
            return false;
        }

        $key = base64_decode(str_starts_with($secret, 'whsec_') ? substr($secret, 6) : $secret, true);
        if ($key === false || $key === '') {
            return false;
        }

        $expected = base64_encode(hash_hmac('sha256', $id.'.'.$timestamp.'.'.$body, $key, true));

        foreach (preg_split('/\s+/', trim($signatureHeader)) ?: [] as $part) {
            [$version, $signature] = array_pad(explode(',', $part, 2), 2, '');
            if ($version === 'v1' && hash_equals($expected, $signature)) {
                return true;
            }
        }

        return false;
    }
}
