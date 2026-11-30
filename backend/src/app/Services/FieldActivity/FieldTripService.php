<?php

declare(strict_types=1);

namespace App\Services\FieldActivity;

use App\Enums\FieldActivitySessionStatus;
use App\Enums\FieldMovementState;
use App\Enums\NotificationCategory;
use App\Enums\NotificationPriority;
use App\Models\Company;
use App\Models\FieldActivitySession;
use App\Models\FieldStop;
use App\Models\User;
use App\Services\Attendance\AttendanceAccessService;
use App\Services\Notification\NotificationService;
use App\Support\ClientTime;
use App\Support\CompanyClock;
use App\Support\GeoDistance;
use Carbon\Carbon;
use Illuminate\Database\QueryException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Throwable;

/**
 * Field Trips: tracking started on demand with "Start Field Trip" and ended with
 * "End Field Trip". Independent of clock-in and of the work day; any number per
 * day; available to agents and managers. One trip may be active per user.
 *
 * A trip is a FieldActivitySession with source = field_trip, so routes, stop
 * detection, live map and Journey History are shared with the existing engine.
 */
class FieldTripService
{
    /** No point for this long → one "we lost your location" push. */
    public const SIGNAL_LOST_AFTER_SECONDS = 600;

    public function __construct(
        private readonly AttendanceAccessService $accessService,
        private readonly FieldActivitySettingService $settingService,
        private readonly FieldActivitySessionService $sessionService,
        private readonly FieldActivityRealtimeService $realtimeService,
        private readonly NotificationService $notificationService,
    ) {}

    /**
     * @param  array<string, mixed>  $data  client_trip_id, latitude, longitude, accuracy_meters, recorded_at, company_id
     * @return array<string, mixed>
     */
    public function start(User $user, array $data): array
    {
        $company = $this->resolveEnabledCompany($user, $data['company_id'] ?? null);
        $clientTripId = isset($data['client_trip_id']) ? (string) $data['client_trip_id'] : null;

        // Idempotent replay (offline queue / double tap).
        if ($clientTripId !== null) {
            $replayed = FieldActivitySession::query()
                ->where('company_id', $company->id)
                ->where('client_trip_id', $clientTripId)
                ->first();
            if ($replayed !== null) {
                if ((int) $replayed->user_id !== (int) $user->id) {
                    throw ValidationException::withMessages(['client_trip_id' => ['This trip id is already in use.']]);
                }

                return $this->payload($replayed, created: false);
            }
        }

        $active = $this->activeFor((int) $company->id, (int) $user->id);
        if ($active === null) {
            $this->assertNoReportDue($company, $user);
        }
        if ($active !== null) {
            // One trip at a time: return the running one instead of failing.
            return $this->payload($active, created: false);
        }

        $startedAt = ClientTime::parse($data['recorded_at'] ?? null);
        if ($startedAt->gt(now()->addSeconds(120))) {
            $startedAt = now();
        }
        // An offline start replayed later keeps its real start time, within reason.
        if ($startedAt->lt(now()->subDay())) {
            $startedAt = now();
        }

        $lat = isset($data['latitude']) ? (float) $data['latitude'] : null;
        $lng = isset($data['longitude']) ? (float) $data['longitude'] : null;
        $hasFix = $lat !== null && $lng !== null && GeoDistance::isValidCoordinate($lat, $lng);
        $accuracy = isset($data['accuracy_meters']) ? (float) $data['accuracy_meters'] : null;
        $meta = $hasFix ? ['start' => ['latitude' => $lat, 'longitude' => $lng]] : [];
        $destination = self::cleanDestination($data['destination'] ?? null);
        if ($destination !== null) {
            $meta['destination'] = $destination;
        }

        try {
            $session = DB::transaction(function () use ($company, $user, $clientTripId, $startedAt, $hasFix, $lat, $lng, $accuracy, $meta): FieldActivitySession {
                $session = FieldActivitySession::query()->create([
                    'company_id' => $company->id,
                    'user_id' => $user->id,
                    'attendance_record_id' => null,
                    'source' => FieldActivitySession::SOURCE_FIELD_TRIP,
                    'client_trip_id' => $clientTripId,
                    'status' => FieldActivitySessionStatus::ACTIVE,
                    'started_at' => $startedAt,
                    'last_latitude' => $hasFix ? $lat : null,
                    'last_longitude' => $hasFix ? $lng : null,
                    'last_accuracy_meters' => $hasFix ? $accuracy : null,
                    'last_recorded_at' => $startedAt,
                    'last_received_at' => now(),
                    'last_movement_state' => FieldMovementState::STOPPED,
                    'meta' => $meta,
                ]);

                if ($hasFix) {
                    $this->sessionService->seedInitialPoint($session, (float) $lat, (float) $lng, $accuracy, $startedAt);
                }

                return $session;
            });
        } catch (QueryException $e) {
            // Lost a race with a concurrent start (one active trip per user per
            // company, or the same client_trip_id): return the winner.
            $existing = $this->activeFor((int) $company->id, (int) $user->id);
            if ($existing !== null) {
                return $this->payload($existing, created: false);
            }
            if ($clientTripId !== null) {
                $replayed = FieldActivitySession::query()
                    ->where('company_id', $company->id)
                    ->where('client_trip_id', $clientTripId)
                    ->first();
                if ($replayed !== null && (int) $replayed->user_id === (int) $user->id) {
                    return $this->payload($replayed, created: false);
                }
            }
            if (! $this->isUniqueViolation($e)) {
                throw $e;
            }

            Log::warning('field_trip.start_conflict', [
                'company_id' => $company->id,
                'user_id' => $user->id,
                'message' => $e->getMessage(),
            ]);

            throw new ConflictHttpException('Another field trip is already running for your account. End it before starting a new one.', $e);
        }

        $session = $session->fresh() ?? $session;
        $this->realtimeService->publishTripLifecycle($session, 'trip_started');

        Log::info('field_trip.started', [
            'session_id' => $session->id,
            'company_id' => $session->company_id,
            'user_id' => $session->user_id,
            'has_fix' => $hasFix,
        ]);

        return $this->payload($session, created: true);
    }

    /**
     * @param  array<string, mixed>  $data  latitude, longitude, accuracy_meters, recorded_at, company_id
     * @return array<string, mixed>
     */
    public function end(User $user, FieldActivitySession $trip, array $data): array
    {
        $this->assertOwnTrip($user, $trip, $data['company_id'] ?? null);

        if (! $trip->isActive()) {
            // Already ended (double tap, auto-end, offline replay): report it.
            return $this->payload($trip, created: false);
        }

        // A final position, if sent, becomes the last trail point.
        if (isset($data['latitude'], $data['longitude'])) {
            try {
                $this->sessionService->recordPoints($user, $trip, [
                    'company_id' => $trip->company_id,
                    'points' => [[
                        'latitude' => $data['latitude'],
                        'longitude' => $data['longitude'],
                        'accuracy_meters' => $data['accuracy_meters'] ?? null,
                        'recorded_at' => $data['recorded_at'] ?? null,
                    ]],
                ], FieldActivitySessionService::ENDPOINT_FIELD_TRIP);
            } catch (Throwable $e) {
                Log::debug('field_trip.end_point_skipped', ['session_id' => $trip->id, 'message' => $e->getMessage()]);
            }
            $trip = $trip->fresh() ?? $trip;
        }

        $endedAt = ClientTime::parse($data['recorded_at'] ?? null);
        if ($endedAt->gt(now()->addSeconds(120))) {
            $endedAt = now();
        }

        $meta = is_array($trip->meta) ? $trip->meta : [];
        if ($trip->last_latitude !== null && $trip->last_longitude !== null) {
            $meta['end'] = ['latitude' => (float) $trip->last_latitude, 'longitude' => (float) $trip->last_longitude];
            $trip->forceFill(['meta' => $meta])->save();
        }

        $ended = $this->sessionService->completeSessionIfActive(
            $trip,
            $endedAt,
            autoClosed: false,
            withNarrative: false,
            endReason: FieldActivitySession::END_REASON_USER,
        );

        $trip = $trip->fresh() ?? $trip;
        // Only the request that actually ended it announces it (double taps,
        // a concurrent auto-end).
        if ($ended !== null) {
            $this->realtimeService->publishTripLifecycle($trip, 'trip_ended');
        }

        return $this->payload($trip, created: false);
    }

    /**
     * @return array<string, mixed>
     */
    public function current(User $user, ?int $companyId = null): array
    {
        $context = $this->accessService->resolve($user, $companyId);
        $company = $context->company;
        $active = $this->activeFor((int) $company->id, (int) $user->id);

        [$dayStart, $dayEnd] = CompanyClock::dayBounds($company);
        $today = FieldActivitySession::query()
            ->where('company_id', $company->id)
            ->where('user_id', $user->id)
            ->where('source', FieldActivitySession::SOURCE_FIELD_TRIP)
            ->whereBetween('started_at', [$dayStart, $dayEnd])
            ->selectRaw('COUNT(*) as trips, COALESCE(SUM(distance_meters),0) as distance_meters, COALESCE(SUM(stop_count),0) as stop_count')
            ->first();

        return [
            'enabled' => $this->settingService->isEnabledForCompany($company),
            'can_manage_settings' => $context->canManageAttendance(),
            'trip' => $active ? $this->serializeTrip($active) : null,
            'today' => [
                'trip_count' => (int) ($today->trips ?? 0),
                'distance_meters' => (int) ($today->distance_meters ?? 0),
                'stop_count' => (int) ($today->stop_count ?? 0),
            ],
            'settings' => [
                'stop_dwell_seconds' => $this->settingService->stopDwellSeconds($company),
                'trip_reminder_seconds' => $this->settingService->tripReminderSeconds($company),
                'trip_auto_end_seconds' => $this->settingService->tripAutoEndSeconds($company),
                'moving_interval_seconds' => (int) config('field_activity.moving_interval_seconds', 30),
                'stationary_interval_seconds' => (int) config('field_activity.stationary_interval_seconds', 60),
                'trip_report_policy' => $this->settingService->tripReportPolicy($company),
            ],
            // The newest trip whose report is still due (home banner / Start gate).
            'report_due' => $this->reportDueSummary((int) $company->id, (int) $user->id),
        ];
    }

    /**
     * @return array{trip_id: int, pending_stop_count: int, due_count: int, ended_at: ?string}|null
     */
    private function reportDueSummary(int $companyId, int $userId): ?array
    {
        $due = FieldActivitySession::query()
            ->where('company_id', $companyId)
            ->where('user_id', $userId)
            ->where('source', FieldActivitySession::SOURCE_FIELD_TRIP)
            ->where('report_status', FieldActivitySession::REPORT_DUE)
            ->orderByDesc('started_at')
            ->get(['id', 'ended_at']);
        if ($due->isEmpty()) {
            return null;
        }
        $first = $due->first();

        return [
            'trip_id' => (int) $first->id,
            'pending_stop_count' => FieldStop::query()
                ->where('field_activity_session_id', $first->id)
                ->where('record_status', FieldStop::RECORD_PENDING)
                ->count(),
            'due_count' => $due->count(),
            'ended_at' => $first->ended_at?->toIso8601String(),
        ];
    }

    /**
     * Scheduler pass (every 5 minutes): long-trip reminders, signal-lost pushes and
     * auto-end after the company's no-location limit. Never tied to the work day.
     *
     * @return array{reminded: int, signal_lost: int, auto_ended: int}
     */
    public function monitor(?Carbon $now = null): array
    {
        $now ??= now();
        $result = ['reminded' => 0, 'signal_lost' => 0, 'auto_ended' => 0];

        FieldActivitySession::query()
            ->where('source', FieldActivitySession::SOURCE_FIELD_TRIP)
            ->where('status', FieldActivitySessionStatus::ACTIVE)
            ->with('company')
            ->orderBy('id')
            ->chunkById(200, function ($trips) use ($now, &$result): void {
                foreach ($trips as $trip) {
                    try {
                        $outcome = $this->monitorTrip($trip, $now);
                        if ($outcome !== null) {
                            $result[$outcome]++;
                        }
                    } catch (Throwable $e) {
                        report($e);
                    }
                }
            });

        $result['report_reminded'] = $this->remindDueReports($now);

        return $result;
    }

    /**
     * Trip report still due: remind 2 h after the trip ended, then once at
     * 08:00 the next morning (company time). Never more than twice.
     */
    private function remindDueReports(Carbon $now): int
    {
        $sent = 0;
        FieldActivitySession::query()
            ->where('source', FieldActivitySession::SOURCE_FIELD_TRIP)
            ->where('report_status', FieldActivitySession::REPORT_DUE)
            ->where('report_reminders_sent', '<', 2)
            ->whereNotNull('ended_at')
            ->where('ended_at', '<=', $now->copy()->subHours(2))
            ->orderBy('id')
            ->chunkById(200, function ($trips) use ($now, &$sent): void {
                foreach ($trips as $trip) {
                    $nth = (int) $trip->report_reminders_sent;
                    if ($nth === 1) {
                        $tz = CompanyClock::timezone((int) $trip->company_id);
                        $morning = $trip->ended_at->copy()->setTimezone($tz)->addDay()->setTime(8, 0);
                        if ($now->copy()->setTimezone($tz)->lt($morning)) {
                            continue;
                        }
                    }
                    $pending = FieldStop::query()
                        ->where('field_activity_session_id', $trip->id)
                        ->where('record_status', FieldStop::RECORD_PENDING)
                        ->count();
                    try {
                        $this->notificationService->notifyUser((int) $trip->user_id, [
                            'company_id' => (int) $trip->company_id,
                            'type' => 'field_trip.report_due',
                            'category' => NotificationCategory::TRACKING->value,
                            'title' => 'Finish your trip report',
                            'message' => $pending > 0
                                ? sprintf('%d %s from your last field trip still %s details.', $pending, $pending === 1 ? 'stop' : 'stops', $pending === 1 ? 'needs' : 'need')
                                : 'Your last field trip is ready to submit.',
                            'reference_type' => FieldActivitySession::class,
                            'reference_id' => (int) $trip->id,
                            'action_url' => '/field-trips/'.$trip->id.'/review',
                            'action_route' => 'field-trip.review',
                            'priority' => NotificationPriority::NORMAL->value,
                            'created_by_user_id' => null,
                            'metadata' => ['field_activity_session_id' => (int) $trip->id],
                            'dedupe_key' => 'field-trip-report-due:'.$trip->id.':'.($nth + 1),
                        ]);
                    } catch (Throwable $e) {
                        Log::warning('field_trip.report_reminder_failed', ['session_id' => $trip->id, 'message' => $e->getMessage()]);
                    }
                    $trip->forceFill(['report_reminders_sent' => $nth + 1, 'report_last_reminded_at' => $now])->save();
                    $sent++;
                }
            });

        return $sent;
    }

    private function monitorTrip(FieldActivitySession $trip, Carbon $now): ?string
    {
        $company = $trip->company;
        // Server receive time, not the device's recorded_at: a phone with a wrong
        // clock must not look silent (or alive) because of it.
        $lastSignal = $trip->last_received_at ?? $trip->last_recorded_at ?? $trip->started_at ?? $now;
        $silentFor = $lastSignal->diffInSeconds($now, false);

        // (c) Auto-end after the company's no-location limit (default 2 h).
        if ($silentFor >= $this->settingService->tripAutoEndSeconds($company)) {
            // Ends at the last known position time (device clock, not after now).
            $endedAt = ($trip->last_recorded_at ?? $lastSignal)->copy();
            if ($endedAt->gt($now)) {
                $endedAt = $now->copy();
            }
            $ended = $this->sessionService->completeSessionIfActive(
                $trip,
                $endedAt,
                autoClosed: true,
                withNarrative: false,
                endReason: FieldActivitySession::END_REASON_AUTO_NO_SIGNAL,
            );
            if ($ended === null) {
                return null; // ended concurrently (user tapped End)
            }
            $trip = $trip->fresh() ?? $trip;
            $this->realtimeService->publishTripLifecycle($trip, 'trip_ended');
            $limit = $this->humanDuration($this->settingService->tripAutoEndSeconds($company));
            $this->notify($trip, 'field_trip.auto_ended', 'Field trip ended',
                sprintf('We ended your field trip because we had no location for %s. It is saved in your Journey History.', $limit),
                'field-trip-auto-ended:'.$trip->id, NotificationPriority::NORMAL);
            $this->notifyManagers($trip, 'field_trip.auto_ended', 'Field trip auto-ended',
                sprintf('%s\'s field trip ended automatically after %s without a location.', $this->personName($trip), $limit),
                'field-trip-auto-ended:'.$trip->id, NotificationPriority::NORMAL,
                '/field-activity/journeys/'.$trip->id);

            return 'auto_ended';
        }

        // (b) Signal lost: one push per silence (cleared when points arrive again).
        if ($silentFor >= self::SIGNAL_LOST_AFTER_SECONDS
            && ($trip->signal_lost_notified_at === null || $trip->signal_lost_notified_at->lt($lastSignal))) {
            $trip->forceFill(['signal_lost_notified_at' => $now])->save();
            $dedupe = 'field-trip-signal-lost:'.$trip->id.':'.$lastSignal->getTimestamp();
            $this->notify($trip, 'field_trip.signal_lost', 'We lost your location',
                'Your field trip is still running but we have not received your location for a while. Open Factory23 to keep tracking.',
                $dedupe, NotificationPriority::HIGH);
            $this->notifyManagers($trip, 'field_trip.signal_lost', 'Location lost on a field trip',
                sprintf('We have not received %s\'s location for %s. Their field trip is still running.', $this->personName($trip), $this->humanDuration((int) $silentFor)),
                $dedupe, NotificationPriority::NORMAL, '/map');

            return 'signal_lost';
        }

        // (a) Long-trip reminder, repeating every N hours (default 5 h).
        $reminderEvery = $this->settingService->tripReminderSeconds($company);
        $since = $trip->last_reminded_at ?? $trip->started_at ?? $now;
        if ($since->diffInSeconds($now, false) >= $reminderEvery) {
            $trip->forceFill(['last_reminded_at' => $now])->save();
            $elapsed = ($trip->started_at ?? $now)->diffInSeconds($now);
            $this->notify($trip, 'field_trip.reminder', 'Still on your field trip?',
                sprintf('You have been on a field trip for %s. Tap to end it if you are done.', $this->humanDuration((int) $elapsed)),
                'field-trip-reminder:'.$trip->id.':'.$now->getTimestamp(), NotificationPriority::NORMAL);

            return 'reminded';
        }

        return null;
    }

    /**
     * @return array<string, mixed>
     */
    /**
     * The place a trip was started toward from the map, or null.
     *
     * @return array{name: string, address: ?string, latitude: float, longitude: float}|null
     */
    public static function cleanDestination(mixed $d): ?array
    {
        if (! is_array($d) || ! isset($d['name'], $d['latitude'], $d['longitude'])) {
            return null;
        }
        $lat = (float) $d['latitude'];
        $lng = (float) $d['longitude'];
        if (! GeoDistance::isValidCoordinate($lat, $lng) || trim((string) $d['name']) === '') {
            return null;
        }

        return [
            'name' => mb_substr(trim((string) $d['name']), 0, 160),
            'address' => isset($d['address']) && trim((string) $d['address']) !== '' ? mb_substr(trim((string) $d['address']), 0, 255) : null,
            'latitude' => $lat,
            'longitude' => $lng,
        ];
    }

    /** @return array{name: string, address: ?string, latitude: float, longitude: float}|null */
    public static function destinationOf(FieldActivitySession $trip): ?array
    {
        return self::cleanDestination(is_array($trip->meta) ? ($trip->meta['destination'] ?? null) : null);
    }

    public function serializeTrip(FieldActivitySession $trip): array
    {
        $base = $this->sessionService->serializeSession($trip);
        $end = $trip->ended_at ?? now();

        return [
            ...$base,
            'elapsed_seconds' => $trip->started_at ? (int) $trip->started_at->diffInSeconds($end) : 0,
            'report_status' => (string) ($trip->report_status ?? FieldActivitySession::REPORT_NONE),
            'destination' => self::destinationOf($trip),
            'open_stop' => (bool) FieldStop::query()
                ->where('field_activity_session_id', $trip->id)
                ->whereNull('departed_at')
                ->exists(),
        ];
    }

    /**
     * Store the phone's latest tracking health report on the trip (meta.health).
     * Lets managers and support see why a route is short: GPS off, permission
     * revoked, uploads failing, app killed… Accepted for ended trips too (the
     * final report often arrives right after End).
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function recordHealth(User $user, FieldActivitySession $trip, array $data): array
    {
        $this->assertOwnTrip($user, $trip, $data['company_id'] ?? null);

        $report = array_filter([
            'source' => $data['source'] ?? null,
            'app_version' => $data['app_version'] ?? null,
            'app_state' => $data['app_state'] ?? null,
            'permission' => $data['permission'] ?? null,
            'precise' => $data['precise'] ?? null,
            'location_services_on' => $data['location_services_on'] ?? null,
            'battery_optimized' => $data['battery_optimized'] ?? null,
            'fixes' => $data['fixes'] ?? null,
            'last_fix_at' => $data['last_fix_at'] ?? null,
            'last_accuracy_m' => $data['last_accuracy_m'] ?? null,
            'queued' => $data['queued'] ?? null,
            'uploaded' => $data['uploaded'] ?? null,
            'failed_uploads' => $data['failed_uploads'] ?? null,
            'last_error' => isset($data['last_error']) ? mb_substr((string) $data['last_error'], 0, 300) : null,
            'reported_at' => $data['reported_at'] ?? null,
        ], static fn ($v) => $v !== null);
        $report['received_at'] = now()->toIso8601String();

        // Merge into meta without a lost-update race against point ingest.
        DB::transaction(function () use ($trip, $report): void {
            /** @var FieldActivitySession $locked */
            $locked = FieldActivitySession::query()->whereKey($trip->id)->lockForUpdate()->firstOrFail();
            $meta = is_array($locked->meta) ? $locked->meta : [];
            $meta['health'] = $report;
            $locked->meta = $meta;
            $locked->save();
        });

        return ['health' => $report];
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(FieldActivitySession $trip, bool $created): array
    {
        return [
            'trip' => $this->serializeTrip($trip->fresh() ?? $trip),
            'created' => $created,
        ];
    }

    /**
     * Field Activity was turned off: end every running trip of the company
     * cleanly (stops finalized, summary built, "trip ended" published).
     */
    public function endAllForCompany(Company $company, string $endReason = FieldActivitySession::END_REASON_DISABLED): int
    {
        $ended = 0;

        FieldActivitySession::query()
            ->where('company_id', $company->id)
            ->where('status', FieldActivitySessionStatus::ACTIVE)
            ->orderBy('id')
            ->get()
            ->each(function (FieldActivitySession $trip) use ($endReason, &$ended): void {
                try {
                    $summary = $this->sessionService->completeSessionIfActive(
                        $trip,
                        $trip->last_recorded_at ?? now(),
                        autoClosed: true,
                        withNarrative: false,
                        endReason: $endReason,
                    );
                    if ($summary !== null) {
                        $ended++;
                        $this->realtimeService->publishTripLifecycle($trip->fresh() ?? $trip, 'trip_ended');
                    }
                } catch (Throwable $e) {
                    report($e);
                }
            });

        return $ended;
    }

    private function activeFor(int $companyId, int $userId): ?FieldActivitySession
    {
        return FieldActivitySession::query()
            ->where('company_id', $companyId)
            ->where('user_id', $userId)
            ->where('status', FieldActivitySessionStatus::ACTIVE)
            ->orderByDesc('id')
            ->first();
    }

    private function resolveEnabledCompany(User $user, mixed $companyId): Company
    {
        $context = $this->accessService->resolve($user, is_numeric($companyId) ? (int) $companyId : null);
        if (! $this->settingService->isEnabledForCompany($context->company)) {
            throw ValidationException::withMessages([
                'field_activity' => ['Field trips are turned off for your organization. Ask an owner or admin to enable Field Activity.'],
            ]);
        }

        return $context->company;
    }

    private function assertOwnTrip(User $user, FieldActivitySession $trip, mixed $companyId): void
    {
        $context = $this->accessService->resolve($user, is_numeric($companyId) ? (int) $companyId : (int) $trip->company_id);
        if ((int) $trip->company_id !== (int) $context->company->id || (int) $trip->user_id !== (int) $user->id) {
            throw ValidationException::withMessages(['trip' => ['Field trip not found.']]);
        }
    }

    private function notify(FieldActivitySession $trip, string $type, string $title, string $message, string $dedupeKey, NotificationPriority $priority): void
    {
        try {
            $this->notificationService->notifyUser((int) $trip->user_id, [
                'company_id' => (int) $trip->company_id,
                'type' => $type,
                'category' => NotificationCategory::TRACKING->value,
                'title' => $title,
                'message' => $message,
                'reference_type' => FieldActivitySession::class,
                'reference_id' => (int) $trip->id,
                'action_url' => '/?field_trip=1',
                'action_route' => 'field-trip.current',
                'priority' => $priority->value,
                'created_by_user_id' => null,
                'metadata' => ['field_activity_session_id' => (int) $trip->id],
                'dedupe_key' => $dedupeKey,
            ]);
        } catch (Throwable $e) {
            Log::warning('field_trip.notify_failed', ['session_id' => $trip->id, 'type' => $type, 'message' => $e->getMessage()]);
        }
    }

    /**
     * The company requires the last trip's report before a new trip: refuse with
     * 409 report_due and the trip to finish (the app opens its review).
     */
    private function assertNoReportDue(Company $company, User $user): void
    {
        if ($this->settingService->tripReportPolicy($company) !== 'required') {
            return;
        }
        $due = FieldActivitySession::query()
            ->where('company_id', $company->id)
            ->where('user_id', $user->id)
            ->where('source', FieldActivitySession::SOURCE_FIELD_TRIP)
            ->where('report_status', FieldActivitySession::REPORT_DUE)
            ->orderByDesc('started_at')
            ->first(['id']);
        if ($due === null) {
            return;
        }

        throw new HttpResponseException(response()->json([
            'success' => false,
            'message' => 'Finish your last trip report before starting a new trip.',
            'code' => 'report_due',
            'data' => ['trip_id' => (int) $due->id],
            'errors' => ['trip' => ['Finish your last trip report before starting a new trip.']],
        ], 409));
    }

    /** Tell the person's supervisor, owners and admins (used by trip reports). */
    public function notifyManagersAbout(FieldActivitySession $trip, string $type, string $title, string $message, string $dedupeKey, NotificationPriority $priority, string $actionUrl): void
    {
        $this->notifyManagers($trip, $type, $title, $message, $dedupeKey, $priority, $actionUrl);
    }

    /**
     * The person's own supervisor plus the company's owners and admins (never
     * the person themself). Each copy gets its own dedupe key: notifications
     * dedupe globally on the key.
     */
    private function notifyManagers(FieldActivitySession $trip, string $type, string $title, string $message, string $dedupeKey, NotificationPriority $priority, string $actionUrl): void
    {
        foreach ($this->managerIdsFor($trip) as $managerId) {
            try {
                $this->notificationService->notifyUser($managerId, [
                    'company_id' => (int) $trip->company_id,
                    'type' => $type,
                    'category' => NotificationCategory::TRACKING->value,
                    'title' => $title,
                    'message' => $message,
                    'reference_type' => FieldActivitySession::class,
                    'reference_id' => (int) $trip->id,
                    'action_url' => $actionUrl,
                    'action_route' => $actionUrl === '/map' ? 'map' : 'field-activity.journeys.show',
                    'priority' => $priority->value,
                    'created_by_user_id' => null,
                    'metadata' => [
                        'field_activity_session_id' => (int) $trip->id,
                        'agent_user_id' => (int) $trip->user_id,
                    ],
                    'dedupe_key' => $dedupeKey.':u'.$managerId,
                ]);
            } catch (Throwable $e) {
                Log::warning('field_trip.notify_manager_failed', ['session_id' => $trip->id, 'type' => $type, 'message' => $e->getMessage()]);
            }
        }
    }

    /**
     * @return list<int>
     */
    private function managerIdsFor(FieldActivitySession $trip): array
    {
        $ids = DB::table('company_users')
            ->where('company_id', $trip->company_id)
            ->whereIn('role', ['owner', 'admin'])
            ->pluck('user_id')
            ->map(static fn ($id): int => (int) $id)
            ->all();

        $supervisorId = $trip->user?->supervisor_user_id;
        if ($supervisorId !== null) {
            $isMember = DB::table('company_users')
                ->where('company_id', $trip->company_id)
                ->where('user_id', $supervisorId)
                ->exists();
            if ($isMember) {
                $ids[] = (int) $supervisorId;
            }
        }

        return array_values(array_diff(array_unique($ids), [(int) $trip->user_id]));
    }

    private function personName(FieldActivitySession $trip): string
    {
        $name = trim((string) ($trip->user?->name ?? ''));

        return $name !== '' ? $name : 'A team member';
    }

    private function isUniqueViolation(QueryException $e): bool
    {
        $sqlState = (string) ($e->errorInfo[0] ?? $e->getCode());
        $message = strtolower($e->getMessage());

        return $sqlState === '23000' || $sqlState === '23505'
            || str_contains($message, 'unique') || str_contains($message, 'duplicate');
    }

    private function humanDuration(int $seconds): string
    {
        $hours = intdiv($seconds, 3600);
        $minutes = intdiv($seconds % 3600, 60);
        if ($hours > 0 && $minutes > 0) {
            return "{$hours} h {$minutes} min";
        }

        return $hours > 0 ? ($hours === 1 ? '1 hour' : "{$hours} hours") : "{$minutes} min";
    }
}
