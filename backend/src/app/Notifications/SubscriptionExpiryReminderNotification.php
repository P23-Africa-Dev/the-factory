<?php

declare(strict_types=1);

namespace App\Notifications;

use App\Notifications\Concerns\UsesFactory23MailBranding;
use Carbon\CarbonInterface;
use Illuminate\Bus\Queueable;
use Illuminate\Notifications\Notification;
use Illuminate\Support\HtmlString;

class SubscriptionExpiryReminderNotification extends Notification
{
    use Queueable;
    use UsesFactory23MailBranding;

    public function __construct(
        private readonly string $companyName,
        private readonly int $daysRemaining,
        private readonly ?CarbonInterface $periodEnd,
        private readonly bool $inGracePeriod = false,
        // Stripe charges the saved card automatically; every other plan
        // (offline, payment link, cancelled) has to be renewed by hand.
        private readonly bool $autoRenews = false,
    ) {}

    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): \Illuminate\Notifications\Messages\MailMessage
    {
        $endDate = $this->periodEnd?->format('F j, Y') ?? 'soon';
        $daysLabel = $this->daysRemaining === 1 ? '1 day' : "{$this->daysRemaining} days";
        $subject = $this->inGracePeriod
            ? "{$daysLabel} left to renew {$this->companyName}"
            : ($this->autoRenews
                ? "Reminder: {$this->companyName} subscription renews in {$daysLabel}"
                : "Reminder: {$this->companyName} plan ends in {$daysLabel}");

        $message = $this->factory23Mail()
            ->subject($subject)
            ->greeting("Hello {$notifiable->name},");

        if ($this->inGracePeriod) {
            // In grace, periodEnd is the grace end: the start of the lock day.
            $lastDay = $this->periodEnd?->copy()->subSecond()->format('l, F j, Y') ?? 'soon';
            $lockDay = $this->periodEnd?->format('l, F j, Y') ?? 'soon';

            return $message
                ->line("The Factory23 subscription for {$this->companyName} is overdue. Your team still has full access for now.")
                ->line(new HtmlString(
                    '<p style="margin:16px 0;padding:12px 16px;background:#FEF2F2;border:1px solid #FECACA;border-radius:10px;color:#991B1B;font-size:14px;">'
                    . "Renew by <strong>{$lastDay}</strong>. If it isn't renewed, your workspace will be locked on <strong>{$lockDay}</strong> for everyone on your team, including agents, until you renew."
                    . '</p>'
                ))
                ->line('Your data stays safe, and access comes back as soon as you renew.')
                ->action('Renew now', $this->factory23FrontendUrl('subscribe?reason=expired'))
                ->salutation($this->factory23Salutation());
        }

        return $message
            ->line($this->autoRenews
                ? "Your Factory23 subscription for {$this->companyName} renews automatically on {$endDate}."
                : "Your Factory23 plan for {$this->companyName} ends on {$endDate} and won't renew on its own.")
            ->line($this->factory23DetailTable([
                'Company' => $this->companyName,
                $this->autoRenews ? 'Renewal date' : 'End date' => $endDate,
                'Days remaining' => (string) $this->daysRemaining,
            ]))
            ->line($this->autoRenews
                ? 'Make sure your payment method is up to date so the renewal goes through.'
                : 'Renew before then to keep your team working without interruption.')
            ->salutation($this->factory23Salutation());
    }
}
