<?php

declare(strict_types=1);

namespace App\Jobs;

use App\Models\CrmEmailMessage;
use App\Models\EmailReplyRoute;
use App\Services\Crm\CrmEmailService;
use App\Services\Email\Providers\ImapSmtpProvider;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Mail\Message;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * A reply arrived at a reply-routing address (Resend inbound). Fetch it, file
 * it under the lead's conversation in the CRM, and forward a copy to the
 * user's own mailbox (Reply-To the lead, so they can answer from there).
 */
class ProcessInboundReplyJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    private const RESEND_API = 'https://api.resend.com';

    private const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

    public int $tries = 4;

    /** @var list<int> */
    public array $backoff = [30, 120, 600];

    public function __construct(
        public readonly string $emailId,
        public readonly string $token,
    ) {
        $this->onQueue('email-sync');
    }

    public function handle(CrmEmailService $crmEmailService): void
    {
        $route = EmailReplyRoute::query()->where('token', $this->token)->first();

        if ($route === null) {
            Log::info('Inbound reply for unknown routing address ignored.', ['email_id' => $this->emailId]);

            return;
        }

        $alreadyStored = CrmEmailMessage::withTrashed()
            ->where('company_id', $route->company_id)
            ->where('gmail_message_id', CrmEmailService::inboundProviderMessageId($this->emailId))
            ->exists();

        if ($alreadyStored) {
            return;
        }

        $original = CrmEmailMessage::query()
            ->where('company_id', $route->company_id)
            ->where('gmail_message_id', $route->provider_message_id)
            ->first();

        if ($original === null) {
            Log::warning('Inbound reply: original CRM email not found.', [
                'email_id' => $this->emailId,
                'route_id' => $route->id,
            ]);

            return;
        }

        $apiKey = (string) config('services.email_accounts.platform_send.inbound_api_key', '');
        $response = Http::withToken($apiKey)
            ->acceptJson()
            ->timeout(30)
            ->get(self::RESEND_API.'/emails/receiving/'.rawurlencode($this->emailId));

        if (! $response->successful()) {
            // 401/403 = the key cannot read received emails (needs full access).
            Log::error('Inbound reply: could not fetch the received email from Resend.', [
                'email_id' => $this->emailId,
                'status' => $response->status(),
            ]);

            $response->throw();
        }

        /** @var array<string,mixed> $email */
        $email = $response->json();
        $attachments = $this->downloadAttachments($apiKey);

        $message = $crmEmailService->recordInboundReply($original, $email, $attachments, $this->emailId);

        $this->forwardToMailbox($route, $original, $email, $attachments);

        Log::info('Inbound reply filed in CRM.', [
            'email_id' => $this->emailId,
            'crm_message_id' => $message->id,
            'company_id' => $route->company_id,
        ]);
    }

    /**
     * @return list<array{filename:string,mime_type:string,content:string}>
     */
    private function downloadAttachments(string $apiKey): array
    {
        try {
            $response = Http::withToken($apiKey)
                ->acceptJson()
                ->timeout(30)
                ->get(self::RESEND_API.'/emails/receiving/'.rawurlencode($this->emailId).'/attachments');

            if (! $response->successful()) {
                return [];
            }

            $items = $response->json('data');
            $items = is_array($items) ? $items : [];
            $files = [];
            $total = 0;

            foreach ($items as $item) {
                $url = is_array($item) ? (string) ($item['download_url'] ?? '') : '';
                $size = is_array($item) ? (int) ($item['size'] ?? 0) : 0;

                if ($url === '' || $total + $size > self::MAX_ATTACHMENT_BYTES) {
                    continue;
                }

                $file = Http::timeout(60)->get($url);
                if (! $file->successful() || strlen($file->body()) + $total > self::MAX_ATTACHMENT_BYTES) {
                    continue;
                }

                $total += strlen($file->body());
                $files[] = [
                    'filename' => (string) ($item['filename'] ?? 'attachment'),
                    'mime_type' => (string) ($item['content_type'] ?? 'application/octet-stream'),
                    'content' => $file->body(),
                ];
            }

            return $files;
        } catch (\Throwable $exception) {
            Log::warning('Inbound reply: attachments could not be downloaded.', [
                'email_id' => $this->emailId,
                'error' => $exception->getMessage(),
            ]);

            return [];
        }
    }

    /**
     * @param  array<string,mixed>  $email
     * @param  list<array{filename:string,mime_type:string,content:string}>  $attachments
     */
    private function forwardToMailbox(EmailReplyRoute $route, CrmEmailMessage $original, array $email, array $attachments): void
    {
        $account = $route->emailAccount;
        $mailbox = $account?->email ?? (string) $original->gmail_account_email;
        $settings = ImapSmtpProvider::platformSendSettings();

        if ($mailbox === '' || $settings['reply_domain'] === '') {
            return;
        }

        [$senderName, $senderEmail] = CrmEmailService::parseAddress((string) ($email['from'] ?? ''));

        // The user answered from their own mailbox: it is already there.
        if ($senderEmail === '' || $senderEmail === strtolower($mailbox)) {
            return;
        }
        $subject = (string) ($email['subject'] ?? $original->subject ?? '');
        $html = (string) ($email['html'] ?? '');
        $text = (string) ($email['text'] ?? '');
        $note = 'Reply from '.($senderName ?: $senderEmail).' to your CRM email, delivered via Factory23. '
            .'Replying to this message goes straight to '.$senderEmail.'.';

        try {
            Mail::mailer($settings['mailer'])->html(
                '<p style="color:#6b7280;font-size:12px">'.e($note).'</p>'
                    .($html !== '' ? $html : nl2br(e($text))),
                function (Message $mail) use ($route, $settings, $mailbox, $senderName, $senderEmail, $subject, $text, $note, $attachments): void {
                    $mail->from(
                        ImapSmtpProvider::replyAddressFor((string) $route->token, $settings['reply_domain']),
                        trim(($senderName ?: $senderEmail).' via '.$settings['brand']),
                    )
                        ->to($mailbox)
                        ->replyTo($senderEmail, $senderName ?: null)
                        ->subject($subject)
                        ->text($note."\n\n".$text);

                    foreach ($attachments as $attachment) {
                        $mail->attachData($attachment['content'], $attachment['filename'], ['mime' => $attachment['mime_type']]);
                    }

                    $headers = $mail->getSymfonyMessage()->getHeaders();
                    // Lets IMAP sync recognise this copy and not import it again.
                    $headers->addTextHeader('X-Factory23-Relay', 'inbound-reply');
                    $headers->addTextHeader('In-Reply-To', '<'.$route->message_id_header.'>');
                    $headers->addTextHeader('References', '<'.$route->message_id_header.'>');
                },
            );
        } catch (\Throwable $exception) {
            // The reply is already in the CRM; a failed copy must not retry the job.
            Log::warning('Inbound reply: forwarding to the user mailbox failed.', [
                'email_id' => $this->emailId,
                'error' => $exception->getMessage(),
            ]);
        }
    }
}
