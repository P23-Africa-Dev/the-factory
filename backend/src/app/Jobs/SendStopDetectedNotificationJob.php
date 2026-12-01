<?php

declare(strict_types=1);

namespace App\Jobs;

use App\Enums\NotificationCategory;
use App\Enums\NotificationPriority;
use App\Models\FieldActivitySession;
use App\Models\FieldStop;
use App\Services\Notification\NotificationService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/**
 * "You've stopped near … What are you doing here?" — one push per detected
 * stop on an active field trip, skipped when the person already recorded it.
 * Tapping it opens the quick-record card for that stop (/?stop={id}).
 */
class SendStopDetectedNotificationJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 2;

    public function __construct(public readonly int $stopId) {}

    /**
     * "You've stopped at 12 Allen Ave" / "on Ilogbo Road" / "near F587+PFJ":
     * where the person is, never a landmark that only happens to be nearby.
     */
    public static function title(FieldStop $stop): string
    {
        $address = trim((string) $stop->address);
        $place = $stop->placePayload();
        $text = match ($place['precision'] ?? null) {
            'street' => "You've stopped on ".trim(explode(',', $address)[0]),
            'area' => "You've stopped near ".trim((string) $place['plus_code'].(! empty($place['locality']) ? ' '.$place['locality'] : '')),
            default => $address !== '' ? "You've stopped at ".$address : "You've stopped",
        };

        return mb_substr($text, 0, 110);
    }

    public function handle(NotificationService $notifications): void
    {
        $stop = FieldStop::query()->find($this->stopId);
        if ($stop === null || $stop->record_status !== FieldStop::RECORD_PENDING) {
            return;
        }
        $trip = FieldActivitySession::query()->find($stop->field_activity_session_id);
        if ($trip === null || ! $trip->isFieldTrip() || ! $trip->isActive()) {
            return;
        }

        $notifications->notifyUser((int) $stop->user_id, [
            'company_id' => (int) $stop->company_id,
            'type' => 'field_trip.stop_detected',
            'category' => NotificationCategory::TRACKING->value,
            'title' => self::title($stop),
            'message' => 'What are you doing here? Tap to record it in a few seconds.',
            'reference_type' => FieldStop::class,
            'reference_id' => (int) $stop->id,
            'action_url' => '/?stop='.$stop->id,
            'action_route' => 'field-trip.stop',
            'priority' => NotificationPriority::NORMAL->value,
            'created_by_user_id' => null,
            'metadata' => [
                'field_stop_id' => (int) $stop->id,
                'field_activity_session_id' => (int) $trip->id,
            ],
            'dedupe_key' => 'field-trip-stop-detected:'.$stop->id,
        ]);
    }
}
