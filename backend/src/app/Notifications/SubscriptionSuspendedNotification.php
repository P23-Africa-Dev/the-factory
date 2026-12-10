<?php

declare(strict_types=1);

namespace App\Notifications;

use App\Notifications\Concerns\UsesFactory23MailBranding;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Notification;

class SubscriptionSuspendedNotification extends Notification
{
    use Queueable;
    use UsesFactory23MailBranding;

    public function __construct(
        private readonly string $companyName,
    ) {}

    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): \Illuminate\Notifications\Messages\MailMessage
    {
        return $this->factory23Mail()
            ->subject("Your {$this->companyName} workspace is locked")
            ->greeting("Hello {$notifiable->name},")
            ->line("The Factory23 plan for {$this->companyName} wasn't renewed during the grace period, so the workspace is now locked for everyone on your team, including agents.")
            ->line('All your data is safe. Renew now and everyone gets access back straight away.')
            ->action('Renew now', $this->factory23FrontendUrl('subscribe?reason=expired'))
            ->salutation($this->factory23Salutation());
    }
}
