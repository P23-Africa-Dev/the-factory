<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Enums\LeadFieldStatus;
use App\Models\Company;
use App\Models\Lead;
use App\Models\LeadFieldDefinition;
use Illuminate\Console\Command;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Custom lead fields created before lead-field management existed were all switched
 * to "universal" by the 2026_11_24 migration, so they show on every add-lead and
 * import form.
 *
 * They are recognised by when they became universal: active + universal + approved,
 * with no review stamp or one older than the cutoff (--before, default: when lead-field
 * management reached production, 2026-11-24 13:20 UTC). The old system stamped a
 * reviewer too, so the stamp alone can't tell them apart; anything approved after the
 * cutoff was a deliberate choice in the new system and is left alone.
 *
 * For each such field:
 *  - no lead (archived leads included) has a value for it -> the field is deleted;
 *  - otherwise it stays as a lead-only field, so existing leads keep their values
 *    but it no longer appears on the forms.
 *
 * Dry run by default; pass --apply to make the changes.
 */
class CleanupLegacyLeadFieldsCommand extends Command
{
    protected $signature = 'crm:cleanup-legacy-lead-fields
        {company? : Limit to one company: numeric ID, public company ID, or exact name}
        {--apply : Make the changes (without it, only report what would change)}
        {--before=2026-11-24 13:20:00 : UTC time lead-field management went live; fields made universal before it are legacy}';

    protected $description = 'Remove pre-management custom lead fields from every form: delete unused ones, make the rest lead-only';

    public function handle(): int
    {
        $companyArg = $this->argument('company');
        $company = null;
        if (is_string($companyArg) && $companyArg !== '') {
            $company = $this->resolveCompany($companyArg);
            if (! $company) {
                $this->error('Company not found.');

                return self::FAILURE;
            }
        }

        try {
            $cutoff = Carbon::parse((string) $this->option('before'), 'UTC')
                ->setTimezone((string) config('app.timezone'));
        } catch (\Throwable) {
            $this->error('Invalid --before time. Use e.g. "2026-11-24 13:20:00" (UTC).');

            return self::FAILURE;
        }

        $this->line('Legacy = made universal before ' . $cutoff->copy()->utc()->toDateTimeString() . ' UTC.');

        $fields = $this->legacyUniversalFields($company?->id, $cutoff);

        if ($fields->isEmpty()) {
            $this->info('No legacy universal lead fields found. Nothing to do.');

            return self::SUCCESS;
        }

        $companyNames = Company::query()
            ->whereIn('id', $fields->pluck('company_id')->unique()->all())
            ->pluck('name', 'id');

        $plan = $fields->map(function (LeadFieldDefinition $field) use ($companyNames): array {
            $used = $this->leadsWithValue($field);

            return [
                'field' => $field,
                'company' => (string) ($companyNames[$field->company_id] ?? ('#' . $field->company_id)),
                'leads' => $used,
                'action' => $used > 0 ? 'make lead-only' : 'delete',
            ];
        });

        $this->table(
            ['Company', 'Field', 'Key', 'Type', 'Leads with a value', 'Action'],
            $plan->map(static fn (array $row): array => [
                $row['company'],
                $row['field']->label,
                $row['field']->key,
                $row['field']->type?->value ?? (string) $row['field']->type,
                $row['leads'],
                $row['action'],
            ])->all(),
        );

        $toDelete = $plan->where('action', 'delete');
        $toDemote = $plan->where('action', 'make lead-only');
        $this->line(sprintf(
            '%d field(s): %d to delete (no data), %d to make lead-only (data kept on existing leads).',
            $plan->count(),
            $toDelete->count(),
            $toDemote->count(),
        ));

        if (! $this->option('apply')) {
            $this->warn('Dry run: nothing changed. Run again with --apply to make these changes.');

            return self::SUCCESS;
        }

        DB::transaction(function () use ($toDelete, $toDemote): void {
            foreach ($toDemote as $row) {
                /** @var LeadFieldDefinition $field */
                $field = $row['field'];
                // Same as a manager switching "Use on every new lead" off.
                $field->fill([
                    'is_universal' => false,
                    'universal_request_status' => null,
                    'is_required' => false,
                    'show_on_create' => false,
                    'show_in_list' => false,
                ]);
                $field->save();
            }

            foreach ($toDelete as $row) {
                // Re-check inside the transaction in case a lead got a value meanwhile.
                if ($this->leadsWithValue($row['field']) > 0) {
                    $row['field']->fill([
                        'is_universal' => false,
                        'universal_request_status' => null,
                        'is_required' => false,
                        'show_on_create' => false,
                        'show_in_list' => false,
                    ])->save();

                    continue;
                }

                $row['field']->delete();
            }
        });

        $this->info(sprintf(
            'Done: %d deleted, %d made lead-only.',
            $toDelete->count(),
            $toDemote->count(),
        ));

        return self::SUCCESS;
    }

    /**
     * @return Collection<int, LeadFieldDefinition>
     */
    private function legacyUniversalFields(?int $companyId, Carbon $cutoff): Collection
    {
        return LeadFieldDefinition::query()
            ->where('status', LeadFieldStatus::ACTIVE->value)
            ->where('is_universal', true)
            ->where('universal_request_status', 'approved')
            ->where(static function (Builder $query) use ($cutoff): void {
                $query->whereNull('reviewed_at')
                    ->orWhere('reviewed_at', '<', $cutoff);
            })
            ->when($companyId !== null, static fn (Builder $query) => $query->where('company_id', $companyId))
            ->orderBy('company_id')
            ->orderBy('sort_order')
            ->orderBy('id')
            ->get();
    }

    /**
     * Leads (archived ones included) holding a non-empty value for the field.
     */
    private function leadsWithValue(LeadFieldDefinition $field): int
    {
        $key = (string) $field->key;
        if (preg_match('/^[a-z0-9_]+$/', $key) !== 1) {
            // Unusual key: never delete, just report as used.
            return PHP_INT_MAX;
        }

        $count = 0;
        Lead::withTrashed()
            ->where('company_id', $field->company_id)
            ->whereNotNull("custom_fields->{$key}")
            ->select(['id', 'custom_fields'])
            ->orderBy('id')
            ->chunkById(500, function (Collection $leads) use ($key, &$count): void {
                foreach ($leads as $lead) {
                    $value = is_array($lead->custom_fields) ? ($lead->custom_fields[$key] ?? null) : null;
                    if ($value === null || $value === '' || $value === []) {
                        continue;
                    }
                    $count++;
                }
            });

        return $count;
    }

    private function resolveCompany(string $value): ?Company
    {
        return Company::query()
            ->where(function ($query) use ($value): void {
                if (ctype_digit($value)) {
                    $query->whereKey((int) $value);
                }
                $query->orWhere('company_id', $value)
                    ->orWhereRaw('LOWER(name) = ?', [mb_strtolower($value)]);
            })
            ->first();
    }
}
