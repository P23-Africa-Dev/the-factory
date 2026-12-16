<?php

declare(strict_types=1);

namespace App\Notifications;

use App\Notifications\Concerns\UsesFactory23MailBranding;
use Carbon\CarbonInterface;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Notification;
use Illuminate\Support\HtmlString;

class SubscriptionGraceStartedNotification extends Notification
{
    use Queueable;
    use UsesFactory23MailBranding;

    public function __construct(
        private readonly string $companyName,
        private readonly CarbonInterface $graceEndsAt,
    ) {}

    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): \Illuminate\Notifications\Messages\MailMessage
    {
        // The grace window ends at the start of the lock day, so the last day
        // the team still has access is the day before it.
        $lastDay = $this->graceEndsAt->copy()->subSecond()->format('l, F j, Y');
        $lockDay = $this->graceEndsAt->format('l, F j, Y');

        return $this->factory23Mail()
            ->subject("Your {$this->companyName} subscription is overdue")
            ->greeting("Hello {$notifiable->name},")
            ->line("The Factory23 plan for {$this->companyName} has ended. Your team still has full access during a short grace period.")
            ->line(new HtmlString(
                '<p style="margin:16px 0;padding:12px 16px;background:#FFFBEB;border:1px solid #FDE68A;border-radius:10px;color:#92400E;font-size:14px;">'
                . "Renew by <strong>{$lastDay}</strong> to keep using Factory23. If it isn't renewed, your workspace will be locked on <strong>{$lockDay}</strong> for everyone on your team, including agents, until you renew."
                . '</p>'
            ))
            ->line('Your data stays safe, and access comes back as soon as you renew.')
            ->action('Renew now', $this->factory23FrontendUrl('subscribe?reason=expired'))
            ->salutation($this->factory23Salutation());
    }
}
