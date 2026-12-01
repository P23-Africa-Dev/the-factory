<?php

declare(strict_types=1);

namespace App\Services\Email\Providers;

use App\Models\EmailReplyRoute;
use App\Services\Email\EmailAccountDTO;
use App\Services\Email\EmailMessageDTO;
use App\Services\Email\EmailProviderInterface;
use App\Services\Email\ParsedEmailDTO;
use Illuminate\Mail\Message;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\Mailer\Transport\Smtp\EsmtpTransport;

/**
 * Generic IMAP/SMTP provider for any business email.
 */
class ImapSmtpProvider implements EmailProviderInterface
{
    public function send(EmailAccountDTO $account, EmailMessageDTO $message): array
    {
        $this->assertProvider($account, 'imap_smtp');
        $this->assertActive($account);

        if ($account->sendViaPlatform) {
            return $this->sendViaPlatform($account, $message);
        }

        $this->assertSmtpConfig($account);
        $this->assertSmtpPortReachable($account);

        $mailerName = 'imap_smtp_' . $account->id;

        config([
            'mail.mailers.' . $mailerName => [
                'transport' => 'smtp',
                'host' => $account->smtpHost,
                'port' => $account->smtpPort,
                'encryption' => $account->smtpEncryption,
                'username' => $account->smtpUsername ?? $account->email,
                'password' => $account->smtpPassword,
                'timeout' => 30,
            ],
        ]);

        // The queue worker is long-lived and Laravel caches mailers by name, so
        // drop any instance built from this account's previous SMTP settings.
        Mail::purge($mailerName);

        $messageId = $this->newMessageId($account->email);

        try {
            $this->deliver(
                $mailerName,
                $message,
                $messageId,
                fromEmail: $account->email,
                fromName: $account->displayName ?? $account->email,
                replyTo: null,
            );

            return [
                'id' => 'smtp-' . $messageId,
                'threadId' => $message->threadId ?? $this->threadIdFor($messageId),
            ];
        } catch (\Throwable $e) {
            Log::error('SMTP send failed.', [
                'account_id' => $account->id,
                'error' => $e->getMessage(),
            ]);

            throw ValidationException::withMessages([
                'integration' => ['SMTP send failed. Check your SMTP settings and try again.'],
            ]);
        }
    }

    /**
     * Temporary path while outbound SMTP ports are blocked on our host: send
     * through the platform mailer (Resend, over HTTPS) as "<Name> via Factory23"
     * with Reply-To set to the user's own address, then save a copy in the
     * user's Sent folder over IMAP so their mailbox still has the conversation.
     */
    private function sendViaPlatform(EmailAccountDTO $account, EmailMessageDTO $message): array
    {
        $settings = self::platformSendSettings();

        if (! $settings['enabled'] || $settings['from_address'] === '') {
            throw ValidationException::withMessages([
                'integration' => ['Sending through Factory23 is not available right now. Contact support.'],
            ]);
        }

        // With a reply domain, send from a per-email address that we receive
        // (Resend inbound), so replies from apps that ignore Reply-To still
        // come back to the CRM. Otherwise send from the fixed platform address.
        $fromAddress = $settings['from_address'];
        $messageId = $this->newMessageId($settings['reply_domain'] !== '' ? 'x@' . $settings['reply_domain'] : $fromAddress);

        if ($settings['reply_domain'] !== '') {
            $route = EmailReplyRoute::query()->create([
                'token' => strtolower(Str::random(24)),
                'company_id' => $account->companyId,
                'email_account_id' => $account->id,
                'provider_message_id' => 'platform-' . $messageId,
                'message_id_header' => $messageId,
            ]);
            $fromAddress = self::replyAddressFor((string) $route->token, $settings['reply_domain']);
        }

        $senderName = trim((string) ($account->displayName ?: strstr($account->email, '@', true) ?: $account->email));

        try {
            $sent = $this->deliver(
                $settings['mailer'],
                $message,
                $messageId,
                fromEmail: $fromAddress,
                fromName: $senderName . ' via ' . $settings['brand'],
                replyTo: $account->email,
                replyToName: $account->displayName,
            );
        } catch (\Throwable $e) {
            Log::error('Platform (via Factory23) send failed.', [
                'account_id' => $account->id,
                'error' => $e->getMessage(),
            ]);

            throw ValidationException::withMessages([
                'integration' => ['Sending through Factory23 failed. Please try again in a moment.'],
            ]);
        }

        $raw = $sent?->toString();
        if (is_string($raw) && $raw !== '') {
            $this->appendToSentFolder($account, $raw);
        }

        return [
            'id' => 'platform-' . $messageId,
            'threadId' => $message->threadId ?? $this->threadIdFor($messageId),
        ];
    }

    /**
     * @return array{enabled:bool,mailer:string,from_address:string,brand:string,reply_domain:string}
     */
    public static function platformSendSettings(): array
    {
        $config = config('services.email_accounts.platform_send', []);
        $config = is_array($config) ? $config : [];

        return [
            'enabled' => (bool) ($config['enabled'] ?? false),
            'mailer' => (string) ($config['mailer'] ?? 'resend'),
            'from_address' => strtolower(trim((string) ($config['from_address'] ?? ''))),
            'brand' => trim((string) ($config['brand'] ?? 'Factory23')) ?: 'Factory23',
            'reply_domain' => strtolower(trim((string) ($config['reply_domain'] ?? ''))),
        ];
    }

    public static function replyAddressFor(string $token, string $domain): string
    {
        return 'r-' . $token . '@' . $domain;
    }

    /**
     * The route token in a reply address (r-{token}@<reply domain>), or null.
     */
    public static function replyTokenFrom(string $address, string $domain): ?string
    {
        $address = strtolower(trim($address));
        if (preg_match('/<([^>]+)>/', $address, $m)) {
            $address = trim($m[1]);
        }

        if ($domain === '' || ! preg_match('/^r-([a-z0-9]{8,64})@' . preg_quote($domain, '/') . '$/', $address, $m)) {
            return null;
        }

        return $m[1];
    }

    /**
     * Outbound SMTP ports our host blocks (DigitalOcean: 25, 465, 587).
     */
    public static function isSmtpPortBlocked(?int $port): bool
    {
        if ($port === null || $port < 1) {
            return false;
        }

        $blocked = config('services.email_accounts.smtp_blocked_ports', []);

        return is_array($blocked) && in_array($port, array_map('intval', $blocked), true);
    }

    private function assertSmtpPortReachable(EmailAccountDTO $account): void
    {
        if (! self::isSmtpPortBlocked($account->smtpPort)) {
            return;
        }

        // Fail at once with a clear reason instead of a 30s timeout per retry.
        throw ValidationException::withMessages([
            'integration' => [
                'Our servers cannot reach outgoing mail port ' . $account->smtpPort . '. '
                . 'Turn on "Send through Factory23" for this account, use port 2525 if your email provider offers it, '
                . 'or connect with Google or Microsoft.',
            ],
        ]);
    }

    private function deliver(
        string $mailerName,
        EmailMessageDTO $message,
        string $messageId,
        string $fromEmail,
        string $fromName,
        ?string $replyTo,
        ?string $replyToName = null,
    ): ?\Illuminate\Mail\SentMessage {
        $html = $message->bodyHtml ?? nl2br(e((string) ($message->bodyText ?? '')));
        $text = $message->bodyText ?? strip_tags((string) ($message->bodyHtml ?? ''));

        return Mail::mailer($mailerName)->html($html, function (Message $mail) use ($message, $text, $messageId, $fromEmail, $fromName, $replyTo, $replyToName): void {
            $mail->from($fromEmail, $fromName)->subject($message->subject);

            if ($replyTo !== null && $replyTo !== '') {
                $mail->replyTo($replyTo, $replyToName);
            }

            foreach ($message->to as $recipient) {
                $mail->to($recipient['email'], $recipient['name'] ?? null);
            }
            foreach ($message->cc as $recipient) {
                $mail->cc($recipient['email'], $recipient['name'] ?? null);
            }
            foreach ($message->bcc as $recipient) {
                $mail->bcc($recipient['email'], $recipient['name'] ?? null);
            }

            $mail->text($text);

            foreach ($message->attachments as $attachment) {
                $mail->attachData(
                    $attachment['content'],
                    $attachment['filename'],
                    ['mime' => $attachment['mime_type']],
                );
            }

            $headers = $mail->getSymfonyMessage()->getHeaders();
            $headers->addIdHeader('Message-ID', $messageId);

            foreach ($message->extraHeaders as $header) {
                if (str_contains($header, ':')) {
                    [$name, $value] = array_map('trim', explode(':', $header, 2));
                    if ($name !== '' && $value !== '' && strtolower($name) !== 'message-id') {
                        $headers->addTextHeader($name, $value);
                    }
                }
            }
        });
    }

    private function newMessageId(string $senderEmail): string
    {
        $domain = trim((string) substr((string) strrchr($senderEmail, '@'), 1)) ?: 'thefactory23.com';

        return bin2hex(random_bytes(12)) . '.' . time() . '@' . $domain;
    }

    /**
     * Thread key shared by an outgoing email and every reply to it: replies
     * carry the original Message-ID first in References / In-Reply-To.
     */
    private function threadIdFor(string $rootMessageId): string
    {
        return 'imap-' . md5(trim($rootMessageId, " \t<>"));
    }

    /**
     * Save a copy of a platform-sent email in the user's Sent folder. Best
     * effort: a failure here never fails the send itself.
     */
    protected function appendToSentFolder(EmailAccountDTO $account, string $rawMime): void
    {
        if (! function_exists('imap_open') || trim((string) $account->imapHost) === '') {
            return;
        }

        try {
            $connection = $this->openImapConnection($account, '');
            $root = $this->imapServerRef($account);
            $folders = @imap_list($connection, $root, '*') ?: [];
            $sent = $this->pickSentFolder($folders, $root);

            if ($sent === null) {
                Log::info('No Sent folder found for IMAP account; skipping sent copy.', ['account_id' => $account->id]);
                @imap_close($connection);

                return;
            }

            if (! @imap_append($connection, $sent, str_replace(["\r\n", "\n"], ["\n", "\r\n"], $rawMime), '\\Seen')) {
                Log::warning('Could not save platform-sent email to Sent folder.', [
                    'account_id' => $account->id,
                    'error' => $this->collectImapErrors(),
                ]);
            }

            @imap_close($connection);
        } catch (\Throwable $e) {
            Log::warning('Could not save platform-sent email to Sent folder.', [
                'account_id' => $account->id,
                'error' => $e->getMessage(),
            ]);
        }
    }

    /**
     * @param  list<string>  $folders  Full IMAP mailbox refs from imap_list().
     */
    public function pickSentFolder(array $folders, string $root): ?string
    {
        $candidates = ['sent', 'sent items', 'sent messages', 'sent mail', 'inbox.sent', 'inbox/sent', '[gmail]/sent mail'];
        $byName = [];

        foreach ($folders as $folder) {
            $name = function_exists('imap_utf7_decode')
                ? (string) (@imap_utf7_decode(substr($folder, strlen($root))) ?: substr($folder, strlen($root)))
                : substr($folder, strlen($root));
            $byName[strtolower($name)] = $folder;
        }

        foreach ($candidates as $candidate) {
            if (isset($byName[$candidate])) {
                return $byName[$candidate];
            }
        }

        foreach ($byName as $lower => $folder) {
            if (preg_match('/(^|[.\/])sent( items| messages| mail)?$/', $lower)) {
                return $folder;
            }
        }

        return null;
    }

    public function listMessages(EmailAccountDTO $account, string $query, ?string $pageToken = null, int $maxResults = 25): array
    {
        $this->assertProvider($account, 'imap_smtp');
        $this->assertActive($account);
        $this->assertImapConfig($account);

        if (! function_exists('imap_open')) {
            throw ValidationException::withMessages([
                'integration' => ['IMAP extension is not available on this server.'],
            ]);
        }

        $mailbox = $this->openImapConnection($account, 'INBOX');

        try {
            $searchCriteria = $this->buildImapSearch($query);
            $messageNumbers = imap_search($mailbox, $searchCriteria, SE_UID);

            if ($messageNumbers === false) {
                imap_close($mailbox);

                return ['messages' => [], 'nextPageToken' => null];
            }

            rsort($messageNumbers, SORT_NUMERIC);
            $offset = $pageToken !== null ? (int) $pageToken : 0;
            $slice = array_slice($messageNumbers, $offset, $maxResults);

            $messages = [];
            foreach ($slice as $uid) {
                $messages[] = ['id' => (string) $uid, 'uid' => $uid];
            }

            $nextPageToken = ($offset + $maxResults) < count($messageNumbers)
                ? (string) ($offset + $maxResults)
                : null;

            imap_close($mailbox);

            return [
                'messages' => $messages,
                'nextPageToken' => $nextPageToken,
            ];
        } catch (\Throwable $e) {
            @imap_close($mailbox);
            Log::error('IMAP list messages failed.', [
                'email' => $account->email,
                'error' => $e->getMessage(),
            ]);

            return ['messages' => [], 'nextPageToken' => null];
        }
    }

    public function getMessage(EmailAccountDTO $account, string $messageId): array
    {
        $this->assertProvider($account, 'imap_smtp');
        $this->assertActive($account);
        $this->assertImapConfig($account);

        $mailbox = $this->openImapConnection($account, 'INBOX');

        try {
            $uid = (int) $messageId;
            $headers = imap_fetchheader($mailbox, $uid, FT_UID) ?: '';
            $structure = imap_fetchstructure($mailbox, $uid, FT_UID);
            $parsed = $this->parseStructureParts($mailbox, $uid, $structure);

            imap_close($mailbox);

            return [
                'id' => $messageId,
                'uid' => $uid,
                'headers' => $headers,
                'body' => $parsed['text'] ?? '',
                'body_html' => $parsed['html'] ?? null,
                'body_text' => $parsed['text'] ?? null,
                'attachments' => $parsed['attachments'] ?? [],
                'structure' => $structure ? (array) $structure : [],
            ];
        } catch (\Throwable $e) {
            @imap_close($mailbox);
            throw $e;
        }
    }

    public function getThread(EmailAccountDTO $account, string $threadId): array
    {
        return ['id' => $threadId, 'messages' => []];
    }

    public function getAttachment(EmailAccountDTO $account, string $messageId, string $attachmentId): string
    {
        $this->assertProvider($account, 'imap_smtp');
        $this->assertActive($account);
        $this->assertImapConfig($account);

        $mailbox = $this->openImapConnection($account, 'INBOX');

        try {
            $uid = (int) $messageId;
            $partNum = (string) $attachmentId;
            $raw = imap_fetchbody($mailbox, $uid, $partNum, FT_UID) ?: '';
            $structure = imap_fetchstructure($mailbox, $uid, FT_UID);

            $encoding = 0;
            if ($structure !== false) {
                $part = $this->findPartByNumber($structure, $partNum);
                $encoding = (int) ($part->encoding ?? 0);
            }

            imap_close($mailbox);

            return match ($encoding) {
                3 => base64_decode($raw) ?: '',
                4 => quoted_printable_decode($raw),
                default => $raw,
            };
        } catch (\Throwable $e) {
            @imap_close($mailbox);
            throw $e;
        }
    }

    public function markAsRead(EmailAccountDTO $account, string $messageId): void
    {
        $this->assertProvider($account, 'imap_smtp');
        $this->assertActive($account);
        $this->assertImapConfig($account);

        $mailbox = $this->openImapConnection($account, 'INBOX');

        try {
            imap_setflag_full($mailbox, (string) ((int) $messageId), '\\Seen', ST_UID);
        } finally {
            imap_close($mailbox);
        }
    }

    public function trashMessage(EmailAccountDTO $account, string $messageId): void
    {
        $this->assertProvider($account, 'imap_smtp');
        $this->assertActive($account);
        $this->assertImapConfig($account);

        $mailbox = $this->openImapConnection($account, 'INBOX');

        try {
            imap_delete($mailbox, (string) ((int) $messageId), FT_UID);
            imap_expunge($mailbox);
        } finally {
            imap_close($mailbox);
        }
    }

    public function listHistory(EmailAccountDTO $account, string $startHistoryId): array
    {
        return [
            'history' => [],
            'historyId' => $startHistoryId !== '' ? $startHistoryId : (string) time(),
        ];
    }

    public function getProfile(EmailAccountDTO $account): array
    {
        $this->assertProvider($account, 'imap_smtp');
        $this->assertActive($account);
        $this->assertImapConfig($account);

        $mailbox = $this->openImapConnection($account, 'INBOX');
        $check = imap_check($mailbox);
        imap_close($mailbox);

        return [
            'email' => $account->email,
            'mailbox' => $check ? (array) $check : [],
            'historyId' => (string) time(),
        ];
    }

    /**
     * Fast, structured IMAP/SMTP health check.
     *
     * @return array{
     *   ok:bool,
     *   message:string,
     *   smtp:?array{ok:bool,code:string,message:string,fix:?string},
     *   imap:?array{ok:bool,code:string,message:string,fix:?string}
     * }
     */
    public function diagnoseConnection(EmailAccountDTO $account): array
    {
        $this->assertProvider($account, 'imap_smtp');

        $smtp = null;
        $imap = null;

        if ($account->smtpHost !== null && $account->smtpPort !== null) {
            $smtp = $this->diagnoseSmtp($account);
        }

        if ($account->imapHost !== null && $account->imapPort !== null) {
            $imap = $this->diagnoseImap($account);
        }

        if ($smtp === null && $imap === null) {
            return [
                'ok' => false,
                'message' => 'IMAP/SMTP settings are incomplete. Add host and port for both, then try again.',
                'smtp' => null,
                'imap' => null,
            ];
        }

        // Sending requires SMTP. Missing PHP IMAP extension is a server limitation, not bad credentials.
        $smtpOk = $smtp === null || ($smtp['ok'] === true);
        $imapOk = $imap === null
            || ($imap['ok'] === true)
            || ($imap['code'] === 'extension_missing');

        $ok = $smtpOk && $imapOk;
        $message = $this->buildDiagnosisSummary($ok, $smtp, $imap);

        return [
            'ok' => $ok,
            'message' => $message,
            'smtp' => $smtp,
            'imap' => $imap,
        ];
    }

    public function testConnection(EmailAccountDTO $account): bool
    {
        $diagnosis = $this->diagnoseConnection($account);

        if (! $diagnosis['ok']) {
            throw ValidationException::withMessages([
                'connection' => [$diagnosis['message']],
            ]);
        }

        return true;
    }

    /**
     * @return array{ok:bool,code:string,message:string,fix:?string}
     */
    private function diagnoseSmtp(EmailAccountDTO $account): array
    {
        if ($account->sendViaPlatform) {
            $settings = self::platformSendSettings();

            return $settings['enabled'] && $settings['from_address'] !== ''
                ? [
                    'ok' => true,
                    'code' => 'platform',
                    'message' => 'Outgoing email is sent through Factory23 on your behalf; replies go to your mailbox.',
                    'fix' => null,
                ]
                : [
                    'ok' => false,
                    'code' => 'platform_unavailable',
                    'message' => 'Sending through Factory23 is not available right now.',
                    'fix' => 'Contact support, or connect with Google or Microsoft.',
                ];
        }

        if (trim((string) ($account->smtpPassword ?? '')) === '') {
            return [
                'ok' => false,
                'code' => 'missing_password',
                'message' => 'SMTP password is required.',
                'fix' => 'Enter your email password and try again. Some providers need an app password instead of your normal password.',
            ];
        }

        if (self::isSmtpPortBlocked($account->smtpPort)) {
            return [
                'ok' => false,
                'code' => 'port_blocked',
                'message' => 'Our servers cannot reach outgoing mail port ' . $account->smtpPort . '.',
                'fix' => 'Turn on "Send through Factory23" for this account, use port 2525 if your email provider offers it, or connect with Google or Microsoft.',
            ];
        }

        $host = trim((string) $account->smtpHost);
        $port = (int) ($account->smtpPort ?? 0);
        $encryption = strtolower(trim((string) ($account->smtpEncryption ?? '')));
        $username = trim((string) ($account->smtpUsername ?? $account->email));
        $password = (string) $account->smtpPassword;

        if ($host === '' || $port < 1) {
            return [
                'ok' => false,
                'code' => 'invalid_host',
                'message' => 'SMTP host or port is invalid.',
                'fix' => 'Check the outgoing mail host and port from your email provider, then try again.',
            ];
        }

        $implicitSsl = $encryption === 'ssl' || $port === 465;
        $timeoutSeconds = 6.0;

        try {
            $this->probeMailHost($host, $port, $implicitSsl, $timeoutSeconds, 'SMTP');

            $transport = new EsmtpTransport($host, $port, $implicitSsl);
            $transport->setUsername($username);
            $transport->setPassword($password);
            /** @var \Symfony\Component\Mailer\Transport\Smtp\Stream\SocketStream $stream */
            $stream = $transport->getStream();
            $stream->setTimeout($timeoutSeconds);
            $transport->start();
            $transport->stop();

            return [
                'ok' => true,
                'code' => 'ok',
                'message' => 'Outgoing email connected successfully.',
                'fix' => null,
            ];
        } catch (\Throwable $e) {
            Log::warning('SMTP connection test failed.', [
                'email' => $account->email,
                'host' => $host,
                'port' => $port,
                'encryption' => $encryption,
                'error' => $e->getMessage(),
            ]);

            return $this->classifyMailFailure($e->getMessage(), 'SMTP', $host, $port, $encryption);
        }
    }

    /**
     * @return array{ok:bool,code:string,message:string,fix:?string}
     */
    private function diagnoseImap(EmailAccountDTO $account): array
    {
        if (! function_exists('imap_open')) {
            return [
                'ok' => false,
                'code' => 'extension_missing',
                'message' => 'Inbox sync is temporarily unavailable.',
                'fix' => 'You can still send email if SMTP is working. Contact support if you need inbox sync enabled.',
            ];
        }

        if (trim((string) ($account->imapPassword ?? '')) === '') {
            return [
                'ok' => false,
                'code' => 'missing_password',
                'message' => 'IMAP password is required.',
                'fix' => 'Enter your email password and try again. Some providers need an app password instead of your normal password.',
            ];
        }

        $host = trim((string) ($account->imapHost ?? ''));
        $port = (int) ($account->imapPort ?? 0);
        $encryption = strtolower(trim((string) ($account->imapEncryption ?? '')));

        if ($host === '' || $port < 1) {
            return [
                'ok' => false,
                'code' => 'invalid_host',
                'message' => 'IMAP host or port is invalid.',
                'fix' => 'Check the incoming mail host and port from your email provider, then try again.',
            ];
        }

        $implicitSsl = $encryption === 'ssl' || $port === 993;

        try {
            $this->probeMailHost($host, $port, $implicitSsl, 6.0, 'IMAP');
            $mailbox = $this->openImapConnection($account, 'INBOX');
            imap_close($mailbox);

            return [
                'ok' => true,
                'code' => 'ok',
                'message' => 'Inbox connected successfully.',
                'fix' => null,
            ];
        } catch (ValidationException $e) {
            $raw = (string) (collect($e->errors())->flatten()->first() ?: $e->getMessage());

            return $this->classifyMailFailure($raw, 'IMAP', $host, $port, $encryption);
        } catch (\Throwable $e) {
            Log::warning('IMAP connection test failed.', [
                'email' => $account->email,
                'error' => $e->getMessage(),
            ]);

            return $this->classifyMailFailure($e->getMessage(), 'IMAP', $host, $port, $encryption);
        }
    }

    private function probeMailHost(string $host, int $port, bool $ssl, float $timeoutSeconds, string $channel): void
    {
        $target = sprintf('%s://%s:%d', $ssl ? 'ssl' : 'tcp', $host, $port);
        $errno = 0;
        $errstr = '';
        $context = stream_context_create([
            'ssl' => [
                'verify_peer' => false,
                'verify_peer_name' => false,
                'allow_self_signed' => true,
            ],
        ]);

        $socket = @stream_socket_client(
            $target,
            $errno,
            $errstr,
            $timeoutSeconds,
            STREAM_CLIENT_CONNECT,
            $context,
        );

        if ($socket === false) {
            $detail = trim($errstr !== '' ? $errstr : "errno {$errno}");
            throw new \RuntimeException("{$channel} probe failed for {$host}:{$port}: {$detail}");
        }

        fclose($socket);
    }

    /**
     * @return array{ok:bool,code:string,message:string,fix:?string}
     */
    private function classifyMailFailure(
        string $raw,
        string $channel,
        string $host,
        int $port,
        string $encryption,
    ): array {
        $raw = trim(preg_replace('/\s+/', ' ', $raw) ?? $raw);
        $lower = strtolower($raw);
        $endpoint = "{$host}:{$port}" . ($encryption !== '' ? " ({$encryption})" : '');

        if (
            str_contains($lower, 'authentication')
            || str_contains($lower, 'authenticate')
            || str_contains($lower, 'invalid credentials')
            || str_contains($lower, 'login failure')
            || str_contains($lower, 'auth failed')
            || str_contains($lower, '535')
            || str_contains($lower, '534')
            || str_contains($lower, 'username and password not accepted')
        ) {
            return [
                'ok' => false,
                'code' => 'auth_failed',
                'message' => 'Email login failed.',
                'fix' => 'Check your email and password. If your provider uses two factor authentication, use an app password instead of your normal password.',
            ];
        }

        if (
            str_contains($lower, 'timed out')
            || str_contains($lower, 'timeout')
            || str_contains($lower, 'unable to connect')
        ) {
            return [
                'ok' => false,
                'code' => 'timeout',
                'message' => 'We could not connect to your mail server in time.',
                'fix' => 'Please confirm the host, port, and encryption are correct with your email provider, then try again. If everything looks right, contact support.',
            ];
        }

        if (
            str_contains($lower, 'connection refused')
            || str_contains($lower, 'failed to connect')
            || str_contains($lower, 'getaddrinfo')
            || str_contains($lower, 'name or service not known')
            || str_contains($lower, 'php_network_getaddresses')
            || str_contains($lower, 'probe failed')
        ) {
            return [
                'ok' => false,
                'code' => 'unreachable',
                'message' => 'We could not reach your mail server.',
                'fix' => 'Please double check the host name and port, then try again. If everything looks right, contact support.',
            ];
        }

        if (
            str_contains($lower, 'certificate')
            || (str_contains($lower, 'ssl') && str_contains($lower, 'error'))
        ) {
            return [
                'ok' => false,
                'code' => 'tls_error',
                'message' => 'Secure connection to your mail server failed.',
                'fix' => 'Make sure encryption matches the port from your provider (SSL for 465/993, TLS for 587/143).',
            ];
        }

        return [
            'ok' => false,
            'code' => 'failed',
            'message' => 'Email connection failed.',
            'fix' => 'Please review your host, port, encryption, and password, then try again.',
        ];
    }

    /**
     * @param  array{ok:bool,code:string,message:string,fix:?string}|null  $smtp
     * @param  array{ok:bool,code:string,message:string,fix:?string}|null  $imap
     */
    private function buildDiagnosisSummary(bool $ok, ?array $smtp, ?array $imap): string
    {
        if ($ok) {
            if ($smtp !== null && $smtp['ok'] && $imap !== null && ($imap['code'] ?? '') === 'extension_missing') {
                return 'Outgoing email is connected. Inbox sync is temporarily unavailable.';
            }

            $parts = [];
            if ($smtp !== null && $smtp['ok']) {
                $parts[] = 'Outgoing email (SMTP) connected successfully.';
            }
            if ($imap !== null && $imap['ok']) {
                $parts[] = 'Inbox (IMAP) connected successfully.';
            }

            return $parts !== [] ? implode(' ', $parts) : 'Email connection successful.';
        }

        $lines = [];

        // Prefer the actionable SMTP/IMAP credential or reachability issue.
        // Skip IMAP "extension_missing" noise when SMTP already failed.
        if ($smtp !== null && ! $smtp['ok']) {
            $line = $smtp['message'];
            if (! empty($smtp['fix'])) {
                $line .= ' ' . $smtp['fix'];
            }
            $lines[] = $line;
        }

        if ($imap !== null && ! $imap['ok'] && ($imap['code'] ?? '') !== 'extension_missing') {
            $line = $imap['message'];
            if (! empty($imap['fix'])) {
                $line .= ' ' . $imap['fix'];
            }
            $lines[] = $line;
        }

        // Only surface inbox-unavailable when SMTP is fine and IMAP couldn't run.
        if (
            ($smtp === null || $smtp['ok'])
            && $imap !== null
            && ($imap['code'] ?? '') === 'extension_missing'
        ) {
            $lines[] = 'Outgoing email is connected. Inbox sync is temporarily unavailable.';
        }

        return $lines !== [] ? implode("\n", $lines) : 'Email connection failed. Please check your settings and try again.';
    }

    public function parseMessage(array $rawMessage): ParsedEmailDTO
    {
        $headers = $rawMessage['headers'] ?? '';
        $bodyText = $rawMessage['body_text'] ?? $rawMessage['body'] ?? null;
        $bodyHtml = $rawMessage['body_html'] ?? null;

        $subject = '';
        $fromEmail = null;
        $fromName = null;
        $toRecipients = [];
        $ccRecipients = [];
        $messageIdHeader = '';

        if (preg_match('/^Subject:\s*(.+)$/im', $headers, $m)) {
            $subject = trim(function_exists('imap_utf8') ? imap_utf8($m[1]) : $m[1]);
        }
        if (preg_match('/^From:\s*(.+)$/im', $headers, $m) && function_exists('imap_rfc822_parse_adrlist')) {
            $from = imap_rfc822_parse_adrlist($m[1], '');
            if (! empty($from)) {
                $fromEmail = strtolower((string) ($from[0]->mailbox ?? '') . '@' . (string) ($from[0]->host ?? ''));
                $fromName = $from[0]->personal ?? null;
            }
        }
        if (preg_match('/^To:\s*(.+)$/im', $headers, $m) && function_exists('imap_rfc822_parse_adrlist')) {
            foreach (imap_rfc822_parse_adrlist($m[1], '') as $addr) {
                $toRecipients[] = [
                    'email' => strtolower((string) ($addr->mailbox ?? '') . '@' . (string) ($addr->host ?? '')),
                    'name' => $addr->personal ?? null,
                ];
            }
        }
        if (preg_match('/^Cc:\s*(.+)$/im', $headers, $m) && function_exists('imap_rfc822_parse_adrlist')) {
            foreach (imap_rfc822_parse_adrlist($m[1], '') as $addr) {
                $ccRecipients[] = [
                    'email' => strtolower((string) ($addr->mailbox ?? '') . '@' . (string) ($addr->host ?? '')),
                    'name' => $addr->personal ?? null,
                ];
            }
        }
        if (preg_match('/^Message-ID:\s*(.+)$/im', $headers, $m)) {
            $messageIdHeader = trim($m[1], " \t<>");
        }

        $sentAt = null;
        if (preg_match('/^Date:\s*(.+)$/im', $headers, $m)) {
            $ts = strtotime(trim($m[1]));
            $sentAt = $ts ? date('c', $ts) : null;
        }

        $attachments = [];
        foreach (is_array($rawMessage['attachments'] ?? null) ? $rawMessage['attachments'] : [] as $a) {
            if (! is_array($a)) {
                continue;
            }
            $attachments[] = [
                'attachment_id' => (string) ($a['part'] ?? ''),
                'filename' => (string) ($a['filename'] ?? 'attachment'),
                'mime_type' => (string) ($a['mime_type'] ?? 'application/octet-stream'),
                'size' => (int) ($a['size'] ?? 0),
            ];
        }

        // Replies list the conversation's first Message-ID first in References
        // (or in In-Reply-To), so threading on it groups a reply with the email
        // it answers. Fall back to the message's own id for a new conversation.
        $rootMessageId = '';
        if (preg_match('/^References:\s*((?:.+)(?:\r?\n[ \t].+)*)/im', $headers, $m)
            && preg_match('/<([^>]+)>/', $m[1], $ref)) {
            $rootMessageId = trim($ref[1]);
        } elseif (preg_match('/^In-Reply-To:\s*<([^>]+)>/im', $headers, $m)) {
            $rootMessageId = trim($m[1]);
        }

        $id = (string) ($rawMessage['id'] ?? '');
        $threadSeed = $rootMessageId !== '' ? $rootMessageId : ($messageIdHeader !== '' ? $messageIdHeader : $id);

        return new ParsedEmailDTO(
            messageId: $id,
            threadId: 'imap-' . md5($threadSeed),
            subject: $subject ?: null,
            fromName: $fromName,
            fromEmail: $fromEmail,
            toRecipients: $toRecipients,
            ccRecipients: $ccRecipients,
            bccRecipients: [],
            bodyHtml: $bodyHtml,
            bodyText: $bodyText,
            isRead: false,
            isStarred: false,
            sentAt: $sentAt,
            snippet: $bodyText ? mb_substr(strip_tags((string) $bodyText), 0, 180) : null,
            attachments: $attachments,
        );
    }

    private function buildImapSearch(string $query): string
    {
        $query = trim($query);

        if ($query === '' || strtoupper($query) === 'ALL') {
            return 'ALL';
        }

        if (preg_match('/^participants:(.+)$/i', $query, $m)) {
            $email = trim($m[1]);

            return 'OR FROM "' . $email . '" TO "' . $email . '"';
        }

        if (preg_match('/^from:(.+)$/i', $query, $m)) {
            return 'FROM "' . trim($m[1]) . '"';
        }

        if (preg_match('/^to:(.+)$/i', $query, $m)) {
            return 'TO "' . trim($m[1]) . '"';
        }

        // Never pass Gmail-style queries to IMAP.
        if (str_contains($query, ':') || str_contains($query, '(')) {
            return 'ALL';
        }

        return 'TEXT "' . addslashes($query) . '"';
    }

    /**
     * @return array{html:?string,text:?string,attachments:list<array{part:string,filename:string,mime_type:string,size:int}>}
     */
    private function parseStructureParts($mailbox, int $uid, mixed $structure): array
    {
        $result = ['html' => null, 'text' => null, 'attachments' => []];

        if ($structure === false || $structure === null) {
            $body = imap_body($mailbox, $uid, FT_UID) ?: '';
            $result['text'] = $body;

            return $result;
        }

        if (! isset($structure->parts) || ! is_array($structure->parts)) {
            $body = $this->decodePart(imap_body($mailbox, $uid, FT_UID) ?: '', (int) ($structure->encoding ?? 0));
            if (strtoupper((string) ($structure->subtype ?? '')) === 'HTML') {
                $result['html'] = $body;
            } else {
                $result['text'] = $body;
            }

            return $result;
        }

        $this->walkParts($mailbox, $uid, $structure->parts, '', $result);

        return $result;
    }

    /**
     * @param  array<int, object>  $parts
     * @param  array{html:?string,text:?string,attachments:list<array{part:string,filename:string,mime_type:string,size:int}>}  $result
     */
    private function walkParts($mailbox, int $uid, array $parts, string $prefix, array &$result): void
    {
        foreach ($parts as $index => $part) {
            $partNum = $prefix === '' ? (string) ($index + 1) : $prefix . '.' . ($index + 1);
            $type = (int) ($part->type ?? 0);
            $subtype = strtoupper((string) ($part->subtype ?? ''));
            $disposition = strtolower((string) ($part->disposition ?? ''));
            $filename = $this->partFilename($part);

            if ($filename !== null || $disposition === 'attachment') {
                $result['attachments'][] = [
                    'part' => $partNum,
                    'filename' => $filename ?? ('attachment-' . $partNum),
                    'mime_type' => strtolower((string) ($part->subtype ?? 'octet-stream')),
                    'size' => (int) ($part->bytes ?? 0),
                ];
            } elseif ($type === 0 && $subtype === 'HTML' && $result['html'] === null) {
                $result['html'] = $this->decodePart(imap_fetchbody($mailbox, $uid, $partNum, FT_UID) ?: '', (int) ($part->encoding ?? 0));
            } elseif ($type === 0 && $subtype === 'PLAIN' && $result['text'] === null) {
                $result['text'] = $this->decodePart(imap_fetchbody($mailbox, $uid, $partNum, FT_UID) ?: '', (int) ($part->encoding ?? 0));
            }

            if (isset($part->parts) && is_array($part->parts)) {
                $this->walkParts($mailbox, $uid, $part->parts, $partNum, $result);
            }
        }
    }

    private function partFilename(object $part): ?string
    {
        foreach ([$part->dparameters ?? [], $part->parameters ?? []] as $params) {
            if (! is_array($params)) {
                continue;
            }
            foreach ($params as $param) {
                if (strtolower((string) ($param->attribute ?? '')) === 'filename'
                    || strtolower((string) ($param->attribute ?? '')) === 'name') {
                    return (string) ($param->value ?? '');
                }
            }
        }

        return null;
    }

    private function decodePart(string $raw, int $encoding): string
    {
        return match ($encoding) {
            3 => base64_decode($raw) ?: '',
            4 => quoted_printable_decode($raw),
            default => $raw,
        };
    }

    private function findPartByNumber(object $structure, string $partNum): ?object
    {
        if (! isset($structure->parts) || ! is_array($structure->parts)) {
            return $structure;
        }

        $segments = explode('.', $partNum);
        $current = $structure;

        foreach ($segments as $segment) {
            $index = ((int) $segment) - 1;
            if (! isset($current->parts[$index])) {
                return null;
            }
            $current = $current->parts[$index];
        }

        return $current;
    }

    /**
     * @return \IMAP\Connection|resource
     */
    private function imapServerRef(EmailAccountDTO $account): string
    {
        $encryption = $account->imapEncryption === 'ssl' ? '/ssl' : ($account->imapEncryption === 'tls' ? '/tls' : '/notls');

        return sprintf('{%s:%d/imap%s/novalidate-cert}', $account->imapHost, $account->imapPort ?? 993, $encryption);
    }

    private function openImapConnection(EmailAccountDTO $account, string $mailbox)
    {
        if (! function_exists('imap_open')) {
            throw ValidationException::withMessages([
                'integration' => ['IMAP extension is not available on this server.'],
            ]);
        }

        $mailboxStr = $this->imapServerRef($account) . $mailbox;

        $connection = @imap_open(
            $mailboxStr,
            $account->imapUsername ?? $account->email,
            $account->imapPassword ?? '',
            0,
            1,
        );

        if ($connection === false) {
            $detail = $this->collectImapErrors();

            throw ValidationException::withMessages([
                'connection' => [$this->humanizeMailServerError($detail, 'IMAP')],
            ]);
        }

        return $connection;
    }

    /**
     * Turn a raw IMAP/SMTP server error into a short, user-facing message.
     */
    private function humanizeMailServerError(string $raw, string $channel): string
    {
        $classified = $this->classifyMailFailure($raw, $channel, '', 0, '');
        $message = $channel . ': ' . $classified['message'];

        return $classified['fix'] !== null && $classified['fix'] !== ''
            ? $message . ' ' . $classified['fix']
            : $message;
    }

    private function collectImapErrors(): string
    {
        $parts = [];

        if (function_exists('imap_errors')) {
            $errors = imap_errors();
            if (is_array($errors)) {
                foreach ($errors as $error) {
                    $error = trim((string) $error);
                    if ($error !== '') {
                        $parts[] = $error;
                    }
                }
            }
        }

        if ($parts === [] && function_exists('imap_last_error')) {
            $last = trim((string) imap_last_error());
            if ($last !== '') {
                $parts[] = $last;
            }
        }

        return implode(' ', $parts);
    }

    private function assertProvider(EmailAccountDTO $account, string $expected): void
    {
        if ($account->provider !== $expected) {
            throw ValidationException::withMessages([
                'provider' => ['Account is not an IMAP/SMTP account.'],
            ]);
        }
    }

    private function assertActive(EmailAccountDTO $account): void
    {
        if ($account->status !== 'active') {
            throw ValidationException::withMessages([
                'account' => ['Email account is not active. Please reconnect.'],
            ]);
        }
    }

    private function assertSmtpConfig(EmailAccountDTO $account): void
    {
        if ($account->smtpHost === null || $account->smtpPort === null) {
            throw ValidationException::withMessages([
                'account' => ['SMTP configuration is incomplete. Please update your account settings.'],
            ]);
        }
    }

    private function assertImapConfig(EmailAccountDTO $account): void
    {
        if ($account->imapHost === null || $account->imapPort === null) {
            throw ValidationException::withMessages([
                'account' => ['IMAP configuration is incomplete. Please update your account settings.'],
            ]);
        }
    }
}
