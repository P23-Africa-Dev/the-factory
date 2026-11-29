<?php

declare(strict_types=1);

namespace Tests\Feature\Email;

use App\Enums\CrmEmailDirection;
use App\Enums\CrmEmailStatus;
use App\Http\Controllers\Api\V1\ResendInboundWebhookController;
use App\Jobs\ProcessInboundReplyJob;
use App\Jobs\SyncLeadEmailsJob;
use App\Models\Company;
use App\Models\CrmEmailAttachment;
use App\Models\CrmEmailMessage;
use App\Models\CrmEmailThread;
use App\Models\EmailAccount;
use App\Models\EmailReplyRoute;
use App\Models\Lead;
use App\Models\LeadPipeline;
use App\Models\User;
use App\Services\Crm\CrmEmailService;
use App\Services\Email\EmailMessageDTO;
use App\Services\Email\Providers\ImapSmtpProvider;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Mockery;
use Symfony\Component\Mime\Email;
use Tests\TestCase;

/**
 * Reply routing: "via Factory23" emails are sent from r-{token}@<reply domain>
 * so replies from apps that ignore Reply-To still reach the CRM (Resend
 * inbound) and are forwarded to the user's own mailbox.
 */
class EmailReplyRoutingTest extends TestCase
{
    use RefreshDatabase;

    private const SECRET = 'whsec_dGVzdC1zaWduaW5nLXNlY3JldC0xMjM0NTY3ODk=';

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'mail.mailers.array' => ['transport' => 'array'],
            'services.email_accounts.smtp_blocked_ports' => [25, 465, 587],
            'services.email_accounts.platform_send' => [
                'enabled' => true,
                'mailer' => 'array',
                'from_address' => 'crm@thefactory23.com',
                'brand' => 'Factory23',
                'reply_domain' => 'reply.thefactory23.com',
                'inbound_webhook_secret' => self::SECRET,
                'inbound_api_key' => 're_test_full_access',
            ],
        ]);
    }

    public function test_platform_send_uses_a_per_email_reply_address_and_records_the_route(): void
    {
        [$company, $user] = $this->seedCompanyWithUser();
        $account = $this->seedImapAccount($company, $user);

        $provider = Mockery::mock(ImapSmtpProvider::class)->makePartial()->shouldAllowMockingProtectedMethods();
        $provider->shouldReceive('appendToSentFolder')->once();

        $result = $provider->send($account->toDTO(), new EmailMessageDTO(
            fromEmail: $account->email,
            fromName: 'Dev',
            to: [['email' => 'lead@example.com']],
            cc: [],
            bcc: [],
            subject: 'Test SMTP',
            bodyHtml: '<p>Hi</p>',
            bodyText: 'Hi',
        ));

        $route = EmailReplyRoute::query()->sole();
        $this->assertSame($result['id'], $route->provider_message_id);
        $this->assertSame($account->id, (int) $route->email_account_id);

        /** @var Email $sent */
        $sent = app('mail.manager')->mailer('array')->getSymfonyTransport()->messages()[0]->getOriginalMessage();
        $this->assertSame('r-'.$route->token.'@reply.thefactory23.com', $sent->getFrom()[0]->getAddress());
        $this->assertSame('Dev via Factory23', $sent->getFrom()[0]->getName());
        $this->assertSame('dev@johnson.example', $sent->getReplyTo()[0]->getAddress());
    }

    public function test_webhook_verifies_the_signature_and_queues_the_reply(): void
    {
        Bus::fake();
        $body = json_encode([
            'type' => 'email.received',
            'data' => [
                'email_id' => 'em_123',
                'from' => 'lead@example.com',
                'to' => ['Dev via Factory23 <r-abcdefgh12345678@reply.thefactory23.com>'],
            ],
        ]);

        $this->postSigned($body)->assertOk();
        Bus::assertDispatched(ProcessInboundReplyJob::class, fn (ProcessInboundReplyJob $job): bool => $job->emailId === 'em_123' && $job->token === 'abcdefgh12345678');

        $this->call('POST', '/api/v1/webhooks/resend/inbound', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_SVIX_ID' => 'msg_1',
            'HTTP_SVIX_TIMESTAMP' => (string) time(),
            'HTTP_SVIX_SIGNATURE' => 'v1,not-a-valid-signature',
        ], $body)->assertStatus(401);

        Bus::assertDispatchedTimes(ProcessInboundReplyJob::class, 1);
    }

    public function test_webhook_ignores_mail_not_sent_to_a_reply_address(): void
    {
        Bus::fake();
        $body = json_encode(['type' => 'email.received', 'data' => ['email_id' => 'em_9', 'to' => ['someone@reply.thefactory23.com']]]);

        $this->postSigned($body)->assertOk()->assertJsonPath('ignored', true);
        Bus::assertNotDispatched(ProcessInboundReplyJob::class);
    }

    public function test_webhook_refuses_when_no_signing_secret_is_configured(): void
    {
        config(['services.email_accounts.platform_send.inbound_webhook_secret' => null]);

        $this->postJson('/api/v1/webhooks/resend/inbound', ['type' => 'email.received'])->assertStatus(503);
    }

    public function test_inbound_reply_is_filed_with_the_lead_and_forwarded_to_the_mailbox(): void
    {
        Storage::fake('local');
        [$company, $user] = $this->seedCompanyWithUser();
        $account = $this->seedImapAccount($company, $user);
        [$lead, $thread, $original, $route] = $this->seedSentEmail($company, $user, $account);

        Http::fake([
            'api.resend.com/emails/receiving/em_555/attachments' => Http::response(['data' => [[
                'id' => 'att_1',
                'filename' => 'quote.pdf',
                'content_type' => 'application/pdf',
                'size' => 7,
                'download_url' => 'https://files.resend.test/att_1',
            ]]]),
            'api.resend.com/emails/receiving/em_555' => Http::response([
                'id' => 'em_555',
                'from' => 'lead@example.com',
                'to' => ['r-'.$route->token.'@reply.thefactory23.com'],
                'subject' => 'Re: Test SMTP',
                'text' => 'Got the email. Thanks!',
                'html' => '<p>Got the email. Thanks!</p>',
                'headers' => ['from' => 'Emmanuel Test <lead@example.com>'],
                'created_at' => now()->toIso8601String(),
            ]),
            'files.resend.test/*' => Http::response('PDFDATA'),
        ]);

        (new ProcessInboundReplyJob('em_555', $route->token))->handle(app(CrmEmailService::class));

        $reply = CrmEmailMessage::query()->where('gmail_message_id', 'resend-inbound-em_555')->sole();
        $this->assertSame($thread->id, (int) $reply->thread_id);
        $this->assertSame($lead->id, (int) $reply->lead_id);
        $this->assertSame(CrmEmailDirection::Received, $reply->direction);
        $this->assertSame('lead@example.com', $reply->from_email);
        $this->assertSame('Emmanuel Test', $reply->from_name);
        $this->assertFalse((bool) $reply->is_read);

        $attachment = CrmEmailAttachment::query()->where('message_id', $reply->id)->sole();
        $this->assertSame('quote.pdf', $attachment->filename);
        Storage::disk('local')->assertExists((string) $attachment->storage_path);

        $forwarded = app('mail.manager')->mailer('array')->getSymfonyTransport()->messages();
        $this->assertCount(1, $forwarded);
        /** @var Email $copy */
        $copy = $forwarded[0]->getOriginalMessage();
        $this->assertSame('dev@johnson.example', $copy->getTo()[0]->getAddress());
        $this->assertSame('lead@example.com', $copy->getReplyTo()[0]->getAddress());
        $this->assertSame('inbound-reply', $copy->getHeaders()->get('X-Factory23-Relay')->getBodyAsString());
        $this->assertCount(1, $copy->getAttachments());

        // Retried webhook / job: nothing is stored or forwarded twice.
        (new ProcessInboundReplyJob('em_555', $route->token))->handle(app(CrmEmailService::class));
        $this->assertSame(1, CrmEmailMessage::query()->where('gmail_message_id', 'resend-inbound-em_555')->count());
        $this->assertCount(1, app('mail.manager')->mailer('array')->getSymfonyTransport()->messages());
    }

    public function test_reply_from_the_mailbox_owner_is_recorded_as_sent_and_not_forwarded(): void
    {
        [$company, $user] = $this->seedCompanyWithUser();
        $account = $this->seedImapAccount($company, $user);
        [, , , $route] = $this->seedSentEmail($company, $user, $account);

        Http::fake([
            'api.resend.com/emails/receiving/em_777/attachments' => Http::response(['data' => []]),
            'api.resend.com/emails/receiving/em_777' => Http::response([
                'from' => 'dev@johnson.example',
                'to' => ['r-'.$route->token.'@reply.thefactory23.com'],
                'subject' => 'Re: Test SMTP',
                'text' => 'Following up',
            ]),
        ]);

        (new ProcessInboundReplyJob('em_777', $route->token))->handle(app(CrmEmailService::class));

        $message = CrmEmailMessage::query()->where('gmail_message_id', 'resend-inbound-em_777')->sole();
        $this->assertSame(CrmEmailDirection::Sent, $message->direction);
        $this->assertCount(0, app('mail.manager')->mailer('array')->getSymfonyTransport()->messages());
    }

    public function test_imap_sync_skips_the_forwarded_relay_copy(): void
    {
        [$company, $user] = $this->seedCompanyWithUser();
        $account = $this->seedImapAccount($company, $user);
        [$lead] = $this->seedSentEmail($company, $user, $account);

        $imap = Mockery::mock(ImapSmtpProvider::class);
        $imap->shouldReceive('listMessages')->andReturn(['messages' => [['id' => '901']], 'nextPageToken' => null]);
        $imap->shouldReceive('getMessage')->andReturn([
            'id' => '901',
            'headers' => "From: lead@example.com\r\nX-Factory23-Relay: inbound-reply\r\nSubject: Re: Test SMTP\r\n",
        ]);
        $imap->shouldNotReceive('parseMessage');
        $this->app->instance(ImapSmtpProvider::class, $imap);

        (new SyncLeadEmailsJob($company->id, $lead->id, $user->id))->handle(app(CrmEmailService::class));

        $this->assertSame(0, CrmEmailMessage::query()->where('gmail_message_id', '901')->count());
    }

    public function test_signature_check_matches_the_svix_scheme(): void
    {
        $body = '{"type":"email.received"}';
        $timestamp = (string) time();
        $signature = base64_encode(hash_hmac('sha256', 'msg_x.'.$timestamp.'.'.$body, base64_decode(substr(self::SECRET, 6)), true));

        $this->assertTrue(ResendInboundWebhookController::signatureIsValid(self::SECRET, 'msg_x', $timestamp, 'v1,bogus v1,'.$signature, $body));
        $this->assertFalse(ResendInboundWebhookController::signatureIsValid(self::SECRET, 'msg_x', (string) (time() - 3600), 'v1,'.$signature, $body));
        $this->assertFalse(ResendInboundWebhookController::signatureIsValid(self::SECRET, 'msg_x', $timestamp, 'v1,'.$signature, $body.' '));
    }

    private function postSigned(string $body): TestResponse
    {
        $id = 'msg_'.bin2hex(random_bytes(4));
        $timestamp = (string) time();
        $signature = base64_encode(hash_hmac('sha256', $id.'.'.$timestamp.'.'.$body, base64_decode(substr(self::SECRET, 6)), true));

        return $this->call('POST', '/api/v1/webhooks/resend/inbound', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_SVIX_ID' => $id,
            'HTTP_SVIX_TIMESTAMP' => $timestamp,
            'HTTP_SVIX_SIGNATURE' => 'v1,'.$signature,
        ], $body);
    }

    /**
     * @return array{0:Lead,1:CrmEmailThread,2:CrmEmailMessage,3:EmailReplyRoute}
     */
    private function seedSentEmail(Company $company, User $user, EmailAccount $account): array
    {
        $pipeline = LeadPipeline::query()->create([
            'company_id' => $company->id,
            'name' => 'Default Pipeline',
            'currency_code' => 'USD',
            'sort_order' => 0,
            'is_default' => true,
        ]);
        $lead = Lead::query()->create([
            'company_id' => $company->id,
            'pipeline_id' => $pipeline->id,
            'created_by_user_id' => $user->id,
            'name' => 'Emmanuel Test',
            'email' => 'lead@example.com',
            'status' => 'new',
            'priority' => 'medium',
        ]);
        $thread = CrmEmailThread::query()->create([
            'company_id' => $company->id,
            'lead_id' => $lead->id,
            'gmail_thread_id' => 'imap-root',
            'subject' => 'Test SMTP',
            'last_message_at' => now()->subMinute(),
            'unread_count' => 0,
            'message_count' => 1,
        ]);
        $original = CrmEmailMessage::query()->create([
            'company_id' => $company->id,
            'thread_id' => $thread->id,
            'lead_id' => $lead->id,
            'gmail_message_id' => 'platform-abc.1@reply.thefactory23.com',
            'gmail_thread_id' => 'imap-root',
            'direction' => CrmEmailDirection::Sent,
            'status' => CrmEmailStatus::Sent,
            'from_email' => $account->email,
            'to_recipients' => [['email' => 'lead@example.com']],
            'subject' => 'Test SMTP',
            'body_text' => 'Hi',
            'is_read' => true,
            'sent_by_user_id' => $user->id,
            'gmail_account_email' => $account->email,
            'sent_at' => now()->subMinute(),
        ]);
        $route = EmailReplyRoute::query()->create([
            'token' => 'tok'.bin2hex(random_bytes(8)),
            'company_id' => $company->id,
            'email_account_id' => $account->id,
            'provider_message_id' => 'platform-abc.1@reply.thefactory23.com',
            'message_id_header' => 'abc.1@reply.thefactory23.com',
        ]);

        return [$lead, $thread, $original, $route];
    }

    /**
     * @return array{0:Company,1:User}
     */
    private function seedCompanyWithUser(): array
    {
        $company = Company::create([
            'company_id' => 'FAC-RR001',
            'name' => 'Reply Routing Co',
            'country' => 'NG',
            'currency_code' => 'NGN',
            'team_size' => '11-50',
            'use_case' => 'CRM',
            'status' => 'active',
            'activated_at' => now(),
        ]);
        $user = User::factory()->create(['email_verified_at' => now()]);
        DB::table('company_users')->insert([
            'company_id' => $company->id,
            'user_id' => $user->id,
            'role' => 'admin',
            'joined_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return [$company, $user];
    }

    private function seedImapAccount(Company $company, User $user): EmailAccount
    {
        return EmailAccount::query()->create([
            'company_id' => $company->id,
            'user_id' => $user->id,
            'provider' => 'imap_smtp',
            'email' => 'dev@johnson.example',
            'display_name' => 'Dev',
            'smtp_host' => 'mail.johnson.example',
            'smtp_port' => 465,
            'smtp_encryption' => 'ssl',
            'smtp_password_encrypted' => 'secret',
            'send_via_platform' => true,
            'imap_host' => 'mail.johnson.example',
            'imap_port' => 993,
            'imap_encryption' => 'ssl',
            'imap_password_encrypted' => 'secret',
            'is_default' => true,
            'status' => 'active',
            'connected_at' => now(),
        ]);
    }
}
