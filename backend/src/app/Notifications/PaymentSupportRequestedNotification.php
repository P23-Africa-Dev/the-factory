<?php

declare(strict_types=1);

namespace App\Notifications;

use App\Models\PaymentSupportRequest;
use App\Notifications\Concerns\UsesFactory23MailBranding;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/** Sent to the Factory23 billing support inbox when a workspace asks for payment help. */
class PaymentSupportRequestedNotification extends Notification
{
    use Queueable;
    use UsesFactory23MailBranding;

    public function __construct(private readonly PaymentSupportRequest $supportRequest) {}

    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $request = $this->supportRequest->loadMissing(['company', 'requestedBy']);
        $company = $request->company;
        $requester = $request->requestedBy;
        $role = $requester && $company
            ? (string) ($company->users()->whereKey($requester->id)->first()?->pivot?->role ?? '')
            : '';

        $mail = $this->factory23Mail()
            ->subject("Payment help requested: {$company?->name}")
            ->greeting('Hello Factory23 billing team,')
            ->line("{$company?->name} asked for help with their payment from the app.")
            ->line($this->factory23DetailTable(array_filter([
                'Company' => (string) $company?->name,
                'Company ID' => (string) $company?->company_id,
                'Requested by' => trim(($requester?->name ?? 'Unknown') . ($role !== '' ? " ({$role})" : '')),
                'Email' => (string) ($requester?->email ?? ''),
                'Phone' => (string) ($requester?->phone_number ?? ''),
                'Reason' => $request->reasonLabel(),
                'Subscription status' => str_replace('_', ' ', (string) $request->subscription_status),
                'Plan' => trim(((string) $request->plan_key) . ($request->billing_interval ? ", {$request->billing_interval}" : '')),
                'Period ends' => $request->period_ends_at?->format('M j, Y') ?? '',
            ], static fn (string $value): bool => $value !== '')));

        if ($request->message) {
            $mail->line('Message from the customer:')
                ->line('"' . $request->message . '"');
        }

        return $mail
            ->action('Open in control dashboard', route('admin.billing.support-requests.show', $request))
            ->salutation($this->factory23Salutation());
    }
}
