<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Models\FieldStop;
use App\Services\FieldActivity\FieldLocationIntelligenceService;
use Illuminate\Console\Command;

/**
 * Re-resolve the precise place of recent stops (house address, street or plus
 * code, plus the nearest landmark), replacing addresses that named a landmark
 * instead of the spot. Places corrected or entered by people, and stops matched
 * to a company location, customer, task or meeting, are left alone.
 */
class RefreshStopPlacesCommand extends Command
{
    protected $signature = 'field-activity:refresh-stop-places
                            {--days=30 : Stops that arrived in the last N days}
                            {--company= : Only this company id}
                            {--session= : Only this trip / session id}
                            {--sleep=200 : Milliseconds between lookups (provider rate limits)}
                            {--dry-run : Show what would change, change nothing}';

    protected $description = 'Re-resolve precise stop addresses (house / street / plus code + landmark)';

    public function handle(FieldLocationIntelligenceService $intelligence): int
    {
        $dry = (bool) $this->option('dry-run');
        $query = FieldStop::query()
            ->where('arrived_at', '>=', now()->subDays(max(1, (int) $this->option('days'))))
            ->where(fn ($q) => $q->whereNull('source')->orWhere('source', FieldStop::SOURCE_DETECTED))
            ->where(fn ($q) => $q->whereNull('location_status')->orWhere('location_status', '!=', FieldStop::LOCATION_CORRECTED))
            // Matched to something we know the address of: that address is right.
            ->whereNull('company_location_id')
            ->whereNull('task_id')
            ->whereNull('meeting_id')
            ->orderBy('id');
        if ($this->option('company')) {
            $query->where('company_id', (int) $this->option('company'));
        }
        if ($this->option('session')) {
            $query->where('field_activity_session_id', (int) $this->option('session'));
        }

        $total = (clone $query)->count();
        $this->info(($dry ? '[dry run] ' : '')."stops to refresh: {$total}");
        $changed = 0;

        $query->chunkById(100, function ($stops) use ($intelligence, $dry, &$changed): void {
            foreach ($stops as $stop) {
                /** @var FieldStop $stop */
                $before = (string) $stop->address;
                if ($dry) {
                    $this->line("#{$stop->id} {$before}");

                    continue;
                }
                $fresh = $intelligence->refreshPlace($stop, force: true);
                $place = $fresh->placePayload();
                $landmark = is_array($place['landmark'] ?? null) ? " · near {$place['landmark']['name']} ({$place['landmark']['distance_m']} m)" : '';
                $this->line("#{$stop->id} {$before}  →  {$fresh->address} [{$place['precision']}] {$place['plus_code']}{$landmark}");
                if ($before !== (string) $fresh->address) {
                    $changed++;
                }
                usleep(max(0, (int) $this->option('sleep')) * 1000);
            }
        });

        $this->info(($dry ? '[dry run] ' : '')."done, addresses changed: {$changed}");

        return self::SUCCESS;
    }
}
