<?php

declare(strict_types=1);

namespace App\Services\Crm;

use App\Enums\NotificationCategory;
use App\Enums\NotificationPriority;
use App\Models\CompanyLocation;
use App\Models\Company;
use App\Models\Lead;
use App\Models\LeadActivity;
use App\Models\LeadFieldDefinition;
use App\Models\LeadLabel;
use App\Models\LeadNote;
use App\Models\LeadPipeline;
use App\Models\User;
use App\Services\Analytics\AggregateCacheService;
use App\Services\Company\CompanyContextService;
use App\Services\Security\SecurityAuditLogger;
use App\Services\Notification\NotificationService;
use App\Support\AvatarUrlResolver;
use App\Support\CompanyNameKey;
use App\Support\LeadCustomFieldValues;
use App\Support\LeadFieldNormalizer;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Illuminate\Contracts\Pagination\Paginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\XLSX\Writer as XlsxWriter;

class LeadService
{
    private const LEAD_EXPORT_HEADERS = [
        'Lead ID',
        'Name',
        'Email',
        'Phone',
        'Location',
        'Company Name',
        'Company Email',
        'Website',
        'Position',
        'Industry',
        'Profile URLs',
        'Source',
        'Status',
        'Priority',
        'Budget Amount',
        'Budget Currency',
        'Pipeline',
        'Assigned To',
        'Created By',
        'Created At',
        'Updated At',
    ];

    public function __construct(
        private readonly CompanyContextService $companyContextService,
        private readonly NotificationService $notificationService,
        private readonly MapSavedLeadBridgeService $mapSavedLeadBridgeService,
        private readonly SecurityAuditLogger $securityAudit,
        private readonly AggregateCacheService $aggregateCache,
    ) {}

    public function listForUser(User $user, array $filters): Paginator
    {
        $context = $this->companyContextService->resolve($user, $filters['company_id'] ?? null);
        $companyId = (int) $context['company']->id;
        $role = (string) $context['role'];
        $this->ensureDefaultCrmSetup($companyId);

        $query = $this->baseQuery($companyId);
        $this->applyLeadListFilters($query, $user, $role, $filters);

        $perPage = max(1, min((int) ($filters['per_page'] ?? 20), 100));

        $this->applyLeadListSort($query, (string) ($filters['sort'] ?? ''));

        return $query->paginate($perPage)->withQueryString();
    }

    /** Sort keys the lead list accepts; the first is the default. */
    public const LEAD_LIST_SORTS = [
        'newest',
        'oldest',
        'recent_activity',
        'budget_desc',
        'budget_asc',
        'name_asc',
        'name_desc',
        'priority',
    ];

    /**
     * Order the lead list. Every option ends on id so pages never shuffle.
     * Budgets sort by raw amount (no currency conversion), empty budgets last.
     */
    private function applyLeadListSort(Builder $query, string $sort): void
    {
        $budgetMissingLast = 'CASE WHEN leads.budget_amount IS NULL THEN 1 ELSE 0 END';

        match ($sort) {
            'oldest' => $query->orderBy('leads.created_at')->orderBy('leads.id'),
            'recent_activity' => $query->orderByDesc('leads.updated_at')->orderByDesc('leads.id'),
            'budget_desc' => $query->orderByRaw($budgetMissingLast)
                ->orderByDesc('leads.budget_amount')
                ->orderByDesc('leads.id'),
            'budget_asc' => $query->orderByRaw($budgetMissingLast)
                ->orderBy('leads.budget_amount')
                ->orderByDesc('leads.id'),
            'name_asc' => $query->orderBy('leads.name')->orderByDesc('leads.id'),
            'name_desc' => $query->orderByDesc('leads.name')->orderByDesc('leads.id'),
            'priority' => $query->orderByRaw(
                "CASE leads.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END"
            )->orderByDesc('leads.id'),
            default => $query->orderByDesc('leads.created_at')->orderByDesc('leads.id'),
        };
    }

    /**
     * @return Collection<int, User>
     */
    public function listAssignees(User $user, ?int $companyId = null): Collection
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $this->ensureCanManage((string) $context['role']);

        return User::query()
            ->select([
                'users.id',
                'users.name',
                'users.email',
                'company_users.role as company_role',
            ])
            ->join('company_users', 'company_users.user_id', '=', 'users.id')
            ->where('company_users.company_id', (int) $context['company']->id)
            ->whereIn('company_users.role', ['owner', 'admin', 'supervisor', 'agent'])
            ->where('users.is_active', true)
            ->orderBy('company_users.role')
            ->orderBy('users.name')
            ->get();
    }

    public function create(User $user, array $data): Lead
    {
        $context = $this->companyContextService->resolve($user, $data['company_id'] ?? null);
        $role = (string) $context['role'];
        $this->ensureCanCreateLeads($role);

        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);

        $requestedAssignee = $data['assigned_to_user_id'] ?? null;
        $assignedToUserId = $role === 'agent' || ! is_numeric($requestedAssignee) || (int) $requestedAssignee <= 0
            ? (int) $user->id
            : (int) $requestedAssignee;
        $pipelineId = (int) ($data['pipeline_id'] ?? 0);
        if ($pipelineId <= 0) {
            $pipelineId = $this->resolvePreferredPipelineId($user, $companyId);
        }

        $this->assertPipelineInCompany($companyId, $pipelineId);
        if (trim((string) ($data['status'] ?? '')) === '') {
            $data['status'] = $this->defaultLabelSlug($companyId);
        }
        $this->assertLabelExists($companyId, (string) $data['status']);

        if ($assignedToUserId !== null) {
            $this->assertMemberInCompany($companyId, $assignedToUserId, 'assigned_to_user_id');
        }

        $source = $this->normalizeLeadSource(
            array_key_exists('source', $data) ? ($data['source'] !== null ? (string) $data['source'] : null) : null,
            $role,
        );

        $contacts = $this->contactPayloads($data);
        $primaryContact = $contacts[0] ?? null;

        $lead = DB::transaction(function () use ($companyId, $pipelineId, $user, $assignedToUserId, $data, $source, $contacts, $primaryContact): Lead {
            $position = array_key_exists('position', $data)
                ? $this->nullableTrimmed($data['position'] ?? null)
                : ($primaryContact['position'] ?? null);
            $profileUrls = ! empty($data['profile_urls'])
                ? LeadFieldNormalizer::normalizeProfileUrls($data['profile_urls'])
                : ($primaryContact['profile_urls'] ?? null);

            $lead = Lead::create([
                'company_id' => $companyId,
                'pipeline_id' => $pipelineId,
                'company_location_id' => isset($data['company_location_id']) ? (int) $data['company_location_id'] : null,
                'created_by_user_id' => $user->id,
                'assigned_to_user_id' => $assignedToUserId,
                'name' => $data['name'],
                'email' => $data['email'] ?? null,
                'phone' => $data['phone'] ?? null,
                'location' => $data['location'] ?? null,
                'company_name' => $data['company_name'] ?? null,
                'company_email' => $data['company_email'] ?? null,
                'website' => isset($data['website']) ? LeadFieldNormalizer::normalizeWebsite((string) $data['website']) : null,
                'position' => $position,
                'industry' => $this->nullableTrimmed($data['industry'] ?? null),
                'profile_urls' => $profileUrls,
                'source' => $source,
                'status' => $data['status'],
                'priority' => $data['priority'],
                'budget_amount' => $data['budget_amount'] ?? null,
                'budget_currency' => isset($data['budget_currency']) && $data['budget_currency'] !== ''
                    ? strtoupper((string) $data['budget_currency'])
                    : null,
                'next_action' => $data['next_action'] ?? null,
                'last_interaction' => $data['last_interaction'] ?? null,
                'last_interaction_at' => $data['last_interaction_at'] ?? null,
                'meta' => $data['meta'] ?? null,
                'custom_fields' => $this->resolvedCustomFields($companyId, $data, [], 'create') ?? [],
            ]);

            $this->replaceContacts($lead, $contacts);

            return $lead;
        });

        if (empty($data['suppress_notifications'])) {
            $this->notifyLeadRecipients(
                lead: $lead,
                actor: $user,
                type: 'crm.lead_created',
                title: 'New CRM lead created',
                message: "Lead '{$lead->name}' has been created.",
                priority: NotificationPriority::HIGH->value,
            );
        }

        return $this->findForUser($user, $lead, $companyId);
    }

    /**
     * Find an existing CRM lead that matches email (preferred) or name+company.
     *
     * @return array{exists: bool, lead: ?Lead, match_reason: ?string}
     */
    public function checkDuplicate(User $user, array $filters): array
    {
        $context = $this->companyContextService->resolve($user, $filters['company_id'] ?? null);
        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);

        $email = strtolower(trim((string) ($filters['email'] ?? '')));
        $name = trim((string) ($filters['name'] ?? ''));
        $companyName = trim((string) ($filters['company_name'] ?? ''));

        if ($email !== '') {
            $byEmail = $this->baseQuery($companyId)
                ->whereRaw('LOWER(email) = ?', [$email])
                ->first();

            if ($byEmail) {
                return [
                    'exists' => true,
                    'lead' => $byEmail,
                    'match_reason' => 'email',
                ];
            }
        }

        if ($name !== '') {
            $query = $this->baseQuery($companyId)
                ->whereRaw('LOWER(name) = ?', [mb_strtolower($name)]);

            if ($companyName !== '') {
                $query->where(function (Builder $builder) use ($companyName): void {
                    $builder->whereRaw('LOWER(company_name) = ?', [mb_strtolower($companyName)])
                        ->orWhereNull('company_name')
                        ->orWhere('company_name', '');
                });
            }

            $byName = $query->first();
            if ($byName) {
                return [
                    'exists' => true,
                    'lead' => $byName,
                    'match_reason' => $companyName !== '' ? 'name_company' : 'name',
                ];
            }
        }

        return [
            'exists' => false,
            'lead' => null,
            'match_reason' => null,
        ];
    }

    /**
     * Prefix matches for the Add Lead form. Company-wide, including secondary contacts.
     *
     * @param  array<string, mixed>  $filters
     * @return list<array{id:int,name:string,email:?string,phone:?string,company_name:?string,matched_on:string,match_type:string,can_merge:bool}>
     */
    public function suggestDuplicates(User $user, array $filters): array
    {
        $context = $this->companyContextService->resolve($user, $filters['company_id'] ?? null);
        $companyId = (int) $context['company']->id;
        $role = (string) $context['role'];
        $this->ensureCanCreateLeads($role);

        $field = (string) ($filters['field'] ?? 'name');
        $allowedFields = ['name', 'email', 'phone', 'company_name', 'company_email'];
        if (! in_array($field, $allowedFields, true)) {
            $field = 'name';
        }

        $raw = trim((string) ($filters['q'] ?? ''));
        $phoneDigits = $this->normalizePhoneDigits($raw) ?? '';
        $needle = $field === 'phone' ? $phoneDigits : mb_strtolower($raw);
        $minimum = $field === 'phone' ? 4 : 2;

        if (mb_strlen($needle) < $minimum) {
            return [];
        }

        $like = $this->escapeLikePrefix($needle);
        $strippedLeadPhoneSql = $this->strippedPhoneSql('leads.phone');
        $strippedContactPhoneSql = $this->strippedPhoneSql('lead_contacts.phone');

        $leads = Lead::query()
            ->where('company_id', $companyId)
            ->with(['contacts:id,lead_id,name,email,phone,location,position,profile_urls,sort_order'])
            ->where(function (Builder $query) use ($field, $like, $phoneDigits, $strippedLeadPhoneSql, $strippedContactPhoneSql): void {
                if ($field === 'name') {
                    $query->whereRaw('LOWER(leads.name) LIKE ?', [$like])
                        ->orWhereHas('contacts', fn(Builder $contactQuery) => $contactQuery
                            ->whereRaw('LOWER(lead_contacts.name) LIKE ?', [$like]));
                } elseif ($field === 'email') {
                    $query->whereRaw('LOWER(leads.email) LIKE ?', [$like])
                        ->orWhereHas('contacts', fn(Builder $contactQuery) => $contactQuery
                            ->whereRaw('LOWER(lead_contacts.email) LIKE ?', [$like]));
                } elseif ($field === 'phone') {
                    $query->whereRaw("{$strippedLeadPhoneSql} LIKE ?", [$phoneDigits . '%'])
                        ->orWhereHas('contacts', fn(Builder $contactQuery) => $contactQuery
                            ->whereRaw("{$strippedContactPhoneSql} LIKE ?", [$phoneDigits . '%']));
                } elseif ($field === 'company_name') {
                    $query->whereRaw('LOWER(leads.company_name) LIKE ?', [$like]);
                } else {
                    $query->whereRaw('LOWER(leads.company_email) LIKE ?', [$like]);
                }
            })
            ->orderBy('name')
            ->limit(8)
            ->get();

        return $leads
            ->map(function (Lead $lead) use ($user, $role, $field, $needle, $phoneDigits): array {
                $match = $this->classifySuggestion($lead, $field, $needle, $phoneDigits);

                return [
                    'id' => (int) $lead->id,
                    'name' => (string) $lead->name,
                    'email' => $lead->email,
                    'phone' => $lead->phone,
                    'company_name' => $lead->company_name,
                    'matched_on' => $match['matched_on'],
                    'match_type' => $match['match_type'],
                    'can_merge' => $this->userCanMergeLead($user, $lead, $role),
                ];
            })
            ->sortBy(fn(array $row): int => $row['match_type'] === 'exact' ? 0 : 1)
            ->values()
            ->all();
    }

    /**
     * Preview a gap-fill merge of a new lead form into an existing lead. Does not write.
     *
     * @param  array<string, mixed>  $data
     * @return array{existing: array<string, mixed>, incoming: array<string, mixed>, result: array<string, mixed>, fields_changed: list<string>}
     */
    public function previewMergeFromCreate(User $user, Lead $lead, array $data): array
    {
        return $this->planMergeFromCreate($user, $lead, $data);
    }

    /**
     * Apply a gap-fill merge. Existing filled values and the lead name are kept.
     *
     * @param  array<string, mixed>  $data
     * @return array{existing: array<string, mixed>, incoming: array<string, mixed>, result: array<string, mixed>, fields_changed: list<string>, lead: Lead}
     */
    public function applyMergeFromCreate(User $user, Lead $lead, array $data): array
    {
        $plan = $this->planMergeFromCreate($user, $lead, $data);

        DB::transaction(function () use ($lead, $plan): void {
            if ($plan['updates'] !== []) {
                $lead->update($plan['updates']);
            }

            $primary = $lead->contacts()->where('sort_order', 0)->first();
            if ($primary !== null) {
                $contactUpdates = [];
                foreach (['email', 'phone', 'location'] as $field) {
                    if (array_key_exists($field, $plan['updates']) && $this->isBlankMergeValue($primary->{$field})) {
                        $contactUpdates[$field] = $plan['updates'][$field];
                    }
                }
                if ($contactUpdates !== []) {
                    $primary->update($contactUpdates);
                }
            }

            $nextSort = $lead->contacts()->max('sort_order');
            $sortOrder = $nextSort === null ? 0 : ((int) $nextSort + 1);
            foreach ($plan['contacts_to_add'] as $contact) {
                $lead->contacts()->create([
                    ...$contact,
                    'sort_order' => $sortOrder,
                ]);
                $sortOrder++;
            }
        });

        $companyId = (int) $lead->company_id;

        return [
            'existing' => $plan['existing'],
            'incoming' => $plan['incoming'],
            'result' => $plan['result'],
            'fields_changed' => $plan['fields_changed'],
            'lead' => $this->findForUser($user, $lead->fresh(), $companyId),
        ];
    }

    /**
     * Merge richer Sales Engine fields into an existing CRM lead without wiping filled values.
     *
     * @param  array<string, mixed>  $data
     * @return array{lead: Lead, updated: bool, fields_changed: list<string>}
     */
    public function merge(User $user, Lead $lead, array $data, string $strategy = 'better_quality'): array
    {
        $context = $this->companyContextService->resolve($user, $data['company_id'] ?? null);
        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);
        $this->assertLeadInCompany($lead, $companyId);
        $this->ensureCanCreateLeads((string) $context['role']);

        $mergeable = [
            'email',
            'phone',
            'location',
            'company_name',
            'company_email',
            'website',
            'position',
            'industry',
            'profile_urls',
            'next_action',
        ];

        $changed = [];
        $updates = [];

        foreach ($mergeable as $field) {
            if (! array_key_exists($field, $data)) {
                continue;
            }

            $incoming = $data[$field];
            if ($incoming === null || $incoming === '' || $incoming === []) {
                continue;
            }

            if ($field === 'website' && is_string($incoming)) {
                $incoming = LeadFieldNormalizer::normalizeWebsite($incoming);
                if ($incoming === null) {
                    continue;
                }
            }

            if ($field === 'profile_urls') {
                $incoming = LeadFieldNormalizer::normalizeProfileUrls($incoming);
                if ($incoming === []) {
                    continue;
                }
            }

            $existing = $lead->{$field};

            $shouldUpdate = match ($strategy) {
                'always_update' => true,
                'only_new_fields' => $existing === null || $existing === '' || $existing === [],
                default => $this->isBetterFieldValue($existing, $incoming, $field),
            };

            if (! $shouldUpdate) {
                continue;
            }

            $updates[$field] = $incoming;
            $changed[] = $field;
        }

        if ($updates !== []) {
            $lead->update($updates);
        }

        return [
            'lead' => $this->findForUser($user, $lead->fresh(), $companyId),
            'updated' => $changed !== [],
            'fields_changed' => $changed,
        ];
    }

    private function isBetterFieldValue(mixed $existing, mixed $incoming, string $field): bool
    {
        if ($existing === null || $existing === '' || $existing === []) {
            return true;
        }

        if ($field === 'email' && is_string($incoming) && filter_var($incoming, FILTER_VALIDATE_EMAIL)) {
            return ! is_string($existing) || ! filter_var($existing, FILTER_VALIDATE_EMAIL);
        }

        if ($field === 'website' && is_string($incoming)) {
            return ! is_string($existing) || LeadFieldNormalizer::normalizeWebsite((string) $existing) === null;
        }

        if ($field === 'profile_urls' && is_array($incoming)) {
            $existingUrls = is_array($existing) ? $existing : [];

            return count(array_diff($incoming, $existingUrls)) > 0;
        }

        if (is_string($incoming) && is_string($existing)) {
            return mb_strlen(trim($incoming)) > mb_strlen(trim($existing));
        }

        return false;
    }

    public function findForUser(User $user, Lead $lead, ?int $companyId = null): Lead
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $resolvedCompanyId = (int) $context['company']->id;
        $role = (string) $context['role'];
        $this->ensureDefaultCrmSetup($resolvedCompanyId);
        $this->assertLeadInCompany($lead, $resolvedCompanyId);

        if ($role === 'agent') {
            $this->assertAgentCanAccessLead($lead, (int) $user->id);
        }

        return $this->baseQuery($resolvedCompanyId)
            ->whereKey($lead->id)
            ->firstOrFail();
    }

    public function update(User $user, Lead $lead, array $data): Lead
    {
        $context = $this->companyContextService->resolve($user, $data['company_id'] ?? null);
        $role = (string) $context['role'];

        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);
        $this->assertLeadInCompany($lead, $companyId);

        if ($role === 'agent') {
            // Agents fully edit leads they uploaded or are assigned to, the same
            // fields as managers, except reassigning the lead.
            $this->assertAgentCanAccessLead($lead, (int) $user->id);

            $forbiddenFields = array_values(array_intersect(array_keys($data), ['meta', 'converted_at']));
            if (array_key_exists('assigned_to_user_id', $data)
                && (int) ($data['assigned_to_user_id'] ?? 0) !== (int) ($lead->assigned_to_user_id ?? 0)) {
                $forbiddenFields[] = 'assigned_to_user_id';
            }

            if ($forbiddenFields !== []) {
                throw ValidationException::withMessages([
                    'authorization' => ['Agents cannot reassign leads or change system fields.'],
                    'forbidden_fields' => $forbiddenFields,
                ]);
            }

            unset($data['assigned_to_user_id']);
        } else {
            $this->ensureCanManage($role);
        }

        if (array_key_exists('assigned_to_user_id', $data) && $data['assigned_to_user_id'] !== null) {
            $this->assertMemberInCompany($companyId, (int) $data['assigned_to_user_id'], 'assigned_to_user_id');
        }

        if (array_key_exists('pipeline_id', $data)) {
            $this->assertPipelineInCompany($companyId, (int) $data['pipeline_id']);
        }

        if (array_key_exists('status', $data) && $data['status'] !== null) {
            $this->assertLabelExists($companyId, (string) $data['status']);
        }

        $customFields = $this->resolvedCustomFields(
            $companyId,
            $data,
            is_array($lead->custom_fields) ? $lead->custom_fields : [],
            'update',
        );

        $contacts = array_key_exists('contacts', $data) ? $this->contactPayloads($data) : null;
        $primaryContact = $contacts[0] ?? null;

        // Map link: only act when the requested location differs from the current one.
        $requestedLocationId = array_key_exists('company_location_id', $data) && $data['company_location_id'] !== null
            ? (int) $data['company_location_id']
            : null;
        $currentLocationId = $lead->company_location_id !== null ? (int) $lead->company_location_id : null;
        $relinksLocation = array_key_exists('company_location_id', $data) && $requestedLocationId !== $currentLocationId;
        $newLocation = null;
        if ($relinksLocation && $requestedLocationId !== null) {
            $newLocation = CompanyLocation::query()
                ->where('company_id', $companyId)
                ->whereKey($requestedLocationId)
                ->first();
            if ($newLocation === null) {
                throw ValidationException::withMessages([
                    'company_location_id' => ['That map location is not in your organization.'],
                ]);
            }
        }

        $lead = DB::transaction(function () use ($lead, $data, $customFields, $contacts, $primaryContact, $relinksLocation, $newLocation): Lead {
            $position = array_key_exists('position', $data)
                ? $this->nullableTrimmed($data['position'])
                : ($contacts !== null ? ($primaryContact['position'] ?? null) : $lead->position);
            $profileUrls = array_key_exists('profile_urls', $data)
                ? (! empty($data['profile_urls']) ? LeadFieldNormalizer::normalizeProfileUrls($data['profile_urls']) : null)
                : ($contacts !== null ? ($primaryContact['profile_urls'] ?? null) : $lead->profile_urls);

            $lead->update([
                'pipeline_id' => array_key_exists('pipeline_id', $data) ? (int) $data['pipeline_id'] : $lead->pipeline_id,
                'assigned_to_user_id' => array_key_exists('assigned_to_user_id', $data)
                    ? ($data['assigned_to_user_id'] !== null ? (int) $data['assigned_to_user_id'] : null)
                    : $lead->assigned_to_user_id,
                'name' => $data['name'] ?? $lead->name,
                'email' => array_key_exists('email', $data) ? $data['email'] : $lead->email,
                'phone' => array_key_exists('phone', $data) ? $data['phone'] : $lead->phone,
                'location' => array_key_exists('location', $data) ? $data['location'] : $lead->location,
                'company_name' => array_key_exists('company_name', $data) ? $data['company_name'] : $lead->company_name,
                'company_email' => array_key_exists('company_email', $data) ? $data['company_email'] : $lead->company_email,
                'website' => array_key_exists('website', $data)
                    ? ($data['website'] !== null ? LeadFieldNormalizer::normalizeWebsite((string) $data['website']) : null)
                    : $lead->website,
                'position' => $position,
                'industry' => array_key_exists('industry', $data) ? $this->nullableTrimmed($data['industry']) : $lead->industry,
                'profile_urls' => $profileUrls,
                'source' => array_key_exists('source', $data) ? $data['source'] : $lead->source,
                'status' => $data['status'] ?? $lead->status,
                'priority' => $data['priority'] ?? $lead->priority,
                'budget_amount' => array_key_exists('budget_amount', $data) ? $data['budget_amount'] : $lead->budget_amount,
                'budget_currency' => array_key_exists('budget_currency', $data)
                    ? ($data['budget_currency'] !== null ? strtoupper((string) $data['budget_currency']) : null)
                    : $lead->budget_currency,
                'next_action' => array_key_exists('next_action', $data) ? $data['next_action'] : $lead->next_action,
                'last_interaction' => array_key_exists('last_interaction', $data) ? $data['last_interaction'] : $lead->last_interaction,
                'last_interaction_at' => array_key_exists('last_interaction_at', $data) ? $data['last_interaction_at'] : $lead->last_interaction_at,
                'meta' => array_key_exists('meta', $data) ? $data['meta'] : $lead->meta,
                'custom_fields' => $customFields ?? $lead->custom_fields,
                'converted_at' => array_key_exists('converted_at', $data) ? $data['converted_at'] : $lead->converted_at,
            ]);

            if (array_key_exists('contacts', $data)) {
                $this->replaceContacts($lead, $this->contactPayloads($data));
            } elseif ($this->containsPrimaryContactFields($data)) {
                $this->syncPrimaryContactFromLead($lead->fresh());
            }

            if ($relinksLocation) {
                $this->relinkLeadLocation($lead, $newLocation);
            }

            return $lead->fresh();
        });

        // A fresh link keeps the pin's own details; later edits sync lead -> pin as before.
        if (! $relinksLocation && $lead->company_location_id !== null) {
            $this->mapSavedLeadBridgeService->syncLeadToLocation($lead);
        }

        $this->notifyLeadRecipients(
            lead: $lead,
            actor: $user,
            type: 'crm.lead_updated',
            title: 'CRM lead updated',
            message: "Lead '{$lead->name}' has been updated.",
            priority: NotificationPriority::NORMAL->value,
        );

        return $this->findForUser($user, $lead->fresh(), $companyId);
    }

    /**
     * Point a lead at a different saved map location (or none), keeping both sides of the link in step.
     */
    private function relinkLeadLocation(Lead $lead, ?CompanyLocation $location): void
    {
        $this->mapSavedLeadBridgeService->unlinkLeadFromLocation($lead);

        $meta = is_array($lead->meta) ? $lead->meta : [];
        unset($meta['map']);

        if ($location === null) {
            $lead->update([
                'company_location_id' => null,
                'meta' => $meta === [] ? null : $meta,
            ]);

            return;
        }

        if ($location->crm_lead_id !== null && (int) $location->crm_lead_id !== (int) $lead->id) {
            Lead::query()->whereKey($location->crm_lead_id)->update(['company_location_id' => null]);
        }

        $meta['map'] = [
            'company_location_id' => $location->id,
            'latitude' => $location->latitude,
            'longitude' => $location->longitude,
            'location_type' => $location->type,
        ];

        $lead->update([
            'company_location_id' => $location->id,
            'meta' => $meta,
        ]);
        $location->update(['crm_lead_id' => $lead->id]);
    }

    public function delete(User $user, Lead $lead, ?int $companyId = null): void
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $role = (string) $context['role'];
        $resolvedCompanyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($resolvedCompanyId);
        $this->assertLeadInCompany($lead, $resolvedCompanyId);
        $this->ensureCanManage($role);

        $this->mapSavedLeadBridgeService->unlinkLeadFromLocation($lead);
        $lead->update(['company_location_id' => null]);
        $lead->delete();
    }

    /**
     * Delete several leads; one failure doesn't stop the rest.
     *
     * @param  array<int, int>  $leadIds
     * @return array{deleted_ids: array<int, int>, failed: array<int, array{id: int, message: string}>}
     */
    public function bulkDelete(User $user, array $leadIds, ?int $companyId = null): array
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $resolvedCompanyId = (int) $context['company']->id;
        $this->ensureCanManage((string) $context['role']);

        $ids = array_values(array_unique(array_filter(array_map('intval', $leadIds), static fn(int $id): bool => $id > 0)));
        $leads = Lead::query()
            ->where('company_id', $resolvedCompanyId)
            ->whereIn('id', $ids)
            ->get()
            ->keyBy('id');

        $deleted = [];
        $failed = [];

        foreach ($ids as $id) {
            $lead = $leads->get($id);
            if ($lead === null) {
                $failed[] = ['id' => $id, 'message' => 'Lead not found in this company.'];
                continue;
            }

            try {
                DB::transaction(function () use ($lead): void {
                    $this->mapSavedLeadBridgeService->unlinkLeadFromLocation($lead);
                    $lead->update(['company_location_id' => null]);
                    $lead->delete();
                });
                $deleted[] = $id;
            } catch (\Throwable $e) {
                report($e);
                $failed[] = ['id' => $id, 'message' => 'Could not delete this lead.'];
            }
        }

        return ['deleted_ids' => $deleted, 'failed' => $failed];
    }

    public function addNote(User $user, Lead $lead, string $note, ?int $companyId = null): LeadNote
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $resolvedCompanyId = (int) $context['company']->id;
        $role = (string) $context['role'];
        $this->ensureDefaultCrmSetup($resolvedCompanyId);
        $this->assertLeadInCompany($lead, $resolvedCompanyId);

        if ($role === 'agent') {
            $this->assertAgentCanAccessLead($lead, (int) $user->id);
        }

        $leadNote = LeadNote::create([
            'lead_id' => $lead->id,
            'company_id' => $resolvedCompanyId,
            'created_by_user_id' => $user->id,
            'note' => $note,
        ]);

        // A new note counts as activity for "recent activity" sorting.
        $lead->touch();

        $this->notifyLeadRecipients(
            lead: $lead,
            actor: $user,
            type: 'crm.lead_note_added',
            title: 'CRM lead note added',
            message: "A new note was added to lead '{$lead->name}'.",
            priority: NotificationPriority::NORMAL->value,
        );

        return $leadNote->load('creator:id,name,email');
    }

    public function addActivity(User $user, Lead $lead, array $payload, ?int $companyId = null): LeadActivity
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $resolvedCompanyId = (int) $context['company']->id;
        $role = (string) $context['role'];
        $this->ensureDefaultCrmSetup($resolvedCompanyId);
        $this->assertLeadInCompany($lead, $resolvedCompanyId);

        if ($role === 'agent') {
            $this->assertAgentCanAccessLead($lead, (int) $user->id);
        }

        $activity = LeadActivity::create([
            'lead_id' => $lead->id,
            'company_id' => $resolvedCompanyId,
            'created_by_user_id' => $user->id,
            'type' => $payload['type'],
            'title' => $payload['title'] ?? null,
            'description' => $payload['description'] ?? null,
            'happened_at' => $payload['happened_at'] ?? null,
            'meta' => $payload['meta'] ?? null,
        ]);

        // A logged activity counts as activity for "recent activity" sorting.
        $lead->touch();

        $this->notifyLeadRecipients(
            lead: $lead,
            actor: $user,
            type: 'crm.lead_activity_added',
            title: 'CRM lead activity added',
            message: "A new activity was logged for lead '{$lead->name}'.",
            priority: NotificationPriority::NORMAL->value,
        );

        return $activity->load('creator:id,name,email');
    }

    public function pipelineSummary(User $user, ?int $companyId = null): array
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $resolvedCompanyId = (int) $context['company']->id;
        $role = (string) $context['role'];
        $this->ensureDefaultCrmSetup($resolvedCompanyId);

        $labels = LeadLabel::query()
            ->where('company_id', $resolvedCompanyId)
            ->orderBy('sort_order')
            ->get(['slug', 'name', 'color', 'is_won']);

        $countsQuery = Lead::query()->where('company_id', $resolvedCompanyId);
        if ($role === 'agent') {
            $this->applyAgentLeadScope($countsQuery, (int) $user->id);
        }

        $counts = $countsQuery
            ->selectRaw('status, COUNT(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status')
            ->all();

        $total = (int) array_sum(array_map(static fn($value): int => (int) $value, $counts));
        $categorized = (int) $labels->sum(static fn(LeadLabel $label): int => (int) ($counts[$label->slug] ?? 0));

        return [
            'total' => $total,
            // Leads whose status matches no current label; stages + uncategorized = total.
            'uncategorized' => max(0, $total - $categorized),
            'stages' => $labels->map(static function (LeadLabel $label) use ($counts): array {
                return [
                    'status' => $label->slug,
                    'name' => $label->name,
                    'color' => $label->color,
                    'is_won' => (bool) $label->is_won,
                    'count' => (int) ($counts[$label->slug] ?? 0),
                ];
            })->all(),
        ];
    }

    public function agentUploadsOverview(User $user, ?int $companyId = null): array
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $resolvedCompanyId = (int) $context['company']->id;
        $role = (string) $context['role'];
        $this->ensureDefaultCrmSetup($resolvedCompanyId);

        $baseQuery = Lead::query()->where('company_id', $resolvedCompanyId);
        $this->applyAgentUploadedSourceFilter($baseQuery);

        if ($role === 'agent') {
            $baseQuery->where('created_by_user_id', (int) $user->id);
        }

        $totalUploadedLeads = (int) (clone $baseQuery)->count();

        $topUploader = (clone $baseQuery)
            ->whereNotNull('created_by_user_id')
            ->selectRaw('created_by_user_id, COUNT(*) as total_uploads')
            ->groupBy('created_by_user_id')
            ->orderByDesc('total_uploads')
            ->orderBy('created_by_user_id')
            ->first();

        $topAgent = null;
        if ($topUploader !== null && $topUploader->created_by_user_id !== null) {
            $agent = User::query()
                ->whereKey((int) $topUploader->created_by_user_id)
                ->first(['id', 'name', 'email', 'avatar', 'gender']);

            if ($agent !== null) {
                $topAgent = [
                    'id' => (int) $agent->id,
                    'name' => (string) $agent->name,
                    'email' => (string) $agent->email,
                    'avatar_url' => AvatarUrlResolver::resolveOrDefault($agent->avatar, $agent->gender),
                    'total_uploads' => (int) $topUploader->total_uploads,
                ];
            }
        } elseif ($role === 'agent') {
            // Agent CRM card is "uploaded by you" — always surface the current
            // user's avatar even when they have zero uploads yet.
            $topAgent = [
                'id' => (int) $user->id,
                'name' => (string) $user->name,
                'email' => (string) $user->email,
                'avatar_url' => AvatarUrlResolver::resolveOrDefault($user->avatar, $user->gender),
                'total_uploads' => 0,
            ];
        }

        $recentLeads = (clone $baseQuery)
            ->with(['creator:id,name,email,avatar,gender'])
            ->latest('id')
            ->limit(5)
            ->get(['id', 'name', 'status', 'source', 'created_by_user_id', 'created_at'])
            ->map(static function (Lead $lead): array {
                return [
                    'id' => (int) $lead->id,
                    'name' => (string) $lead->name,
                    'status' => (string) $lead->status,
                    'source' => $lead->source,
                    'created_at' => $lead->created_at?->toIso8601String(),
                    'creator' => $lead->creator ? [
                        'id' => (int) $lead->creator->id,
                        'name' => (string) $lead->creator->name,
                        'email' => (string) $lead->creator->email,
                        'avatar_url' => AvatarUrlResolver::resolveOrDefault($lead->creator->avatar, $lead->creator->gender),
                    ] : null,
                ];
            })
            ->values()
            ->all();

        return [
            'total_uploaded_leads' => $totalUploadedLeads,
            'top_agent' => $topAgent,
            'recent_leads' => $recentLeads,
            'source_filter' => 'agent_upload',
        ];
    }

    /**
     * @param  array<string,mixed>  $filters
     * @return array{
     *     total_leads: int,
     *     budget_total: float,
     *     week_growth_percent: int,
     *     week_growth_direction: string,
     *     daily_trend: array<int, array{day: string, value: int, date: string}>,
     *     month_new_leads: int,
     *     month_label: string,
     *     highlight_day: string|null
     * }
     */
    public function leadsAnalytics(User $user, ?int $companyId = null, array $filters = []): array
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $resolvedCompanyId = (int) $context['company']->id;
        $role = (string) $context['role'];
        $this->ensureDefaultCrmSetup($resolvedCompanyId);

        $query = Lead::query()->where('company_id', $resolvedCompanyId);
        $this->applyLeadListFilters($query, $user, $role, $filters);

        $totalLeads = (int) (clone $query)->count();
        // Sum of lead budgets in scope (same filters as total_leads). Currencies are not converted.
        $budgetTotal = round((float) (clone $query)->sum('budget_amount'), 2);

        $now = now();
        $currentWeekStart = $now->copy()->startOfWeek(CarbonInterface::MONDAY)->startOfDay();
        $previousWeekStart = $currentWeekStart->copy()->subWeek();
        // Compare like with like: this week so far vs. the same elapsed span of last week.
        $previousWeekSameMoment = $now->copy()->subWeek();

        $currentWeekCreated = (int) (clone $query)
            ->whereBetween('created_at', [$currentWeekStart, $now])
            ->count();
        $previousWeekCreated = (int) (clone $query)
            ->whereBetween('created_at', [$previousWeekStart, $previousWeekSameMoment])
            ->count();

        if ($previousWeekCreated > 0) {
            $weekGrowthPercent = (int) round((($currentWeekCreated - $previousWeekCreated) / $previousWeekCreated) * 100);
        } elseif ($currentWeekCreated > 0) {
            $weekGrowthPercent = 100;
        } else {
            $weekGrowthPercent = 0;
        }

        $weekGrowthDirection = match (true) {
            $weekGrowthPercent > 0 => 'up',
            $weekGrowthPercent < 0 => 'down',
            default => 'flat',
        };

        $weekdayLabels = [
            1 => 'Mon',
            2 => 'Tues',
            3 => 'Weds',
            4 => 'Thurs',
            5 => 'Fri',
            6 => 'Sat',
            0 => 'Sun',
        ];

        $dailyTrend = [];
        $highlightDay = null;
        $highlightValue = -1;

        for ($offset = 0; $offset < 7; $offset++) {
            $day = $currentWeekStart->copy()->addDays($offset);
            $dayStart = $day->copy()->startOfDay();
            $dayEnd = $day->copy()->endOfDay();
            $value = $day->isFuture()
                ? 0
                : (int) (clone $query)->whereBetween('created_at', [$dayStart, $dayEnd])->count();
            $label = $weekdayLabels[$day->dayOfWeek] ?? $day->format('D');

            $dailyTrend[] = [
                'day' => $label,
                'value' => $value,
                'date' => $day->toDateString(),
            ];

            if ($value > 0 && $value > $highlightValue) {
                $highlightValue = $value;
                $highlightDay = $label;
            }
        }

        $monthStart = now()->startOfMonth()->startOfDay();
        $monthNewLeads = (int) (clone $query)
            ->where('created_at', '>=', $monthStart)
            ->count();

        return [
            'total_leads' => $totalLeads,
            'budget_total' => $budgetTotal,
            'week_growth_percent' => $weekGrowthPercent,
            'week_growth_direction' => $weekGrowthDirection,
            'daily_trend' => $dailyTrend,
            'month_new_leads' => $monthNewLeads,
            'month_label' => now()->format('F'),
            'highlight_day' => $highlightDay,
        ];
    }

    /**
     * New leads per day for one week (Mon to Sun) or one month, anchored on any day in it,
     * so the CRM trend card can switch period and look back. Uses the board's filters
     * except the created-date range: the period itself sets the dates.
     *
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    public function leadsTrend(User $user, ?int $companyId, array $filters, string $period = 'week', ?string $date = null): array
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $resolvedCompanyId = (int) $context['company']->id;
        $role = (string) $context['role'];
        $this->ensureDefaultCrmSetup($resolvedCompanyId);

        unset($filters['created_from'], $filters['created_to']);

        $period = $period === 'month' ? 'month' : 'week';
        $anchor = $date !== null && $date !== ''
            ? Carbon::createFromFormat('Y-m-d', $date, (string) config('app.timezone'))->startOfDay()
            : now()->startOfDay();

        if ($period === 'month') {
            $start = $anchor->copy()->startOfMonth()->startOfDay();
            $end = $anchor->copy()->endOfMonth()->endOfDay();
        } else {
            $start = $anchor->copy()->startOfWeek(CarbonInterface::MONDAY)->startOfDay();
            $end = $start->copy()->addDays(6)->endOfDay();
        }

        $query = Lead::query()->where('company_id', $resolvedCompanyId);
        $this->applyLeadListFilters($query, $user, $role, $filters);

        // One grouped query for the whole period.
        $counts = (clone $query)
            ->whereBetween('leads.created_at', [$start, $end])
            ->selectRaw('DATE(leads.created_at) as day, COUNT(*) as total')
            ->groupBy('day')
            ->pluck('total', 'day')
            ->mapWithKeys(static fn ($total, $day): array => [substr((string) $day, 0, 10) => (int) $total])
            ->all();

        $weekdayLabels = [1 => 'Mon', 2 => 'Tues', 3 => 'Weds', 4 => 'Thurs', 5 => 'Fri', 6 => 'Sat', 0 => 'Sun'];
        $today = now()->startOfDay();
        $points = [];
        $total = 0;
        $highlightDate = null;
        $highlightValue = 0;

        for ($day = $start->copy(); $day->lte($end); $day->addDay()) {
            $key = $day->toDateString();
            $isFuture = $day->gt($today);
            $value = $isFuture ? 0 : (int) ($counts[$key] ?? 0);
            $total += $value;

            $points[] = [
                'date' => $key,
                'label' => $period === 'month' ? (string) $day->day : ($weekdayLabels[$day->dayOfWeek] ?? $day->format('D')),
                'value' => $value,
                'is_future' => $isFuture,
            ];

            if ($value > $highlightValue) {
                $highlightValue = $value;
                $highlightDate = $key;
            }
        }

        $earliest = (clone $query)->min('leads.created_at');

        return [
            'period' => $period,
            'start' => $start->toDateString(),
            'end' => $end->toDateString(),
            'label' => $this->trendPeriodLabel($period, $start, $end),
            'points' => $points,
            'total' => $total,
            'highlight_date' => $highlightDate,
            'is_current' => $today->betweenIncluded($start, $end),
            'has_next' => $end->copy()->addDay()->startOfDay()->lte($today),
            'earliest_date' => $earliest !== null ? Carbon::parse((string) $earliest)->toDateString() : null,
        ];
    }

    /** "17 to 23 Nov 2026", "28 Sep to 4 Oct 2026", "29 Dec 2025 to 4 Jan 2026", "October 2026". */
    private function trendPeriodLabel(string $period, Carbon $start, Carbon $end): string
    {
        if ($period === 'month') {
            return $start->format('F Y');
        }

        if ($start->year !== $end->year) {
            return $start->format('j M Y') . ' to ' . $end->format('j M Y');
        }

        if ($start->month !== $end->month) {
            return $start->format('j M') . ' to ' . $end->format('j M Y');
        }

        return $start->format('j') . ' to ' . $end->format('j M Y');
    }

    public function listPipelines(User $user, ?int $companyId = null): Collection
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $resolvedCompanyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($resolvedCompanyId);

        return LeadPipeline::query()
            ->where('company_id', $resolvedCompanyId)
            ->orderBy('sort_order')
            ->orderBy('id')
            ->get()
            ->filter(function (LeadPipeline $pipeline) use ($resolvedCompanyId): bool {
                if ($pipeline->system_key === MapSavedLeadBridgeService::MAP_PIPELINE_SYSTEM_KEY) {
                    return $this->mapSavedLeadBridgeService->mapPipelineHasLeads($resolvedCompanyId);
                }

                return true;
            })
            ->values();
    }

    public function createPipeline(User $user, array $payload): LeadPipeline
    {
        $context = $this->companyContextService->resolve($user, $payload['company_id'] ?? null);
        $this->ensureCanManage((string) $context['role']);
        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);

        $exists = LeadPipeline::query()
            ->where('company_id', $companyId)
            ->whereRaw('LOWER(name) = ?', [Str::lower((string) $payload['name'])])
            ->exists();

        if ($exists) {
            throw ValidationException::withMessages([
                'name' => ['A pipeline with this name already exists.'],
            ]);
        }

        $maxSortOrder = (int) LeadPipeline::query()->where('company_id', $companyId)->max('sort_order');

        $currency = isset($payload['currency_code']) && is_string($payload['currency_code']) && $payload['currency_code'] !== ''
            ? strtoupper($payload['currency_code'])
            : 'GBP';

        return LeadPipeline::query()->create([
            'company_id' => $companyId,
            'name' => (string) $payload['name'],
            'currency_code' => $currency,
            'sort_order' => $maxSortOrder + 1,
            'is_default' => false,
        ]);
    }

    public function updatePipeline(User $user, int $pipelineId, array $payload): LeadPipeline
    {
        $context = $this->companyContextService->resolve($user, $payload['company_id'] ?? null);
        $this->ensureCanManage((string) $context['role']);
        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);

        $pipeline = LeadPipeline::query()
            ->where('company_id', $companyId)
            ->findOrFail($pipelineId);

        if (isset($payload['name'])) {
            $exists = LeadPipeline::query()
                ->where('company_id', $companyId)
                ->where('id', '!=', $pipelineId)
                ->whereRaw('LOWER(name) = ?', [Str::lower((string) $payload['name'])])
                ->exists();

            if ($exists) {
                throw ValidationException::withMessages([
                    'name' => ['A pipeline with this name already exists.'],
                ]);
            }
        }

        $updates = [
            'name' => $payload['name'] ?? $pipeline->name,
            'sort_order' => isset($payload['sort_order']) ? (int) $payload['sort_order'] : $pipeline->sort_order,
        ];
        if (array_key_exists('currency_code', $payload) && is_string($payload['currency_code']) && $payload['currency_code'] !== '') {
            $updates['currency_code'] = strtoupper($payload['currency_code']);
        }

        $pipeline->update($updates);

        return $pipeline->fresh();
    }

    /**
     * @return array{preferred_pipeline_id:int|null,company_default_pipeline_id:int|null}
     */
    public function getCrmPreferences(User $user, ?int $companyId = null): array
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $resolvedCompanyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($resolvedCompanyId);

        return [
            'preferred_pipeline_id' => $this->getPreferredPipelineId((int) $user->id, $resolvedCompanyId),
            'company_default_pipeline_id' => $this->getCompanyDefaultPipelineId($resolvedCompanyId),
            'bulk_import_enabled' => $this->bulkImportEnabled($context['company']),
        ];
    }

    /**
     * Organisation-wide CRM settings. Only owners and admins may change them.
     *
     * @param  array<string, mixed>  $payload
     * @return array{bulk_import_enabled: bool}
     */
    public function updateCrmSettings(User $user, array $payload): array
    {
        $context = $this->companyContextService->resolve($user, $payload['company_id'] ?? null);
        $this->ensureOwnerOrAdmin((string) $context['role']);

        /** @var Company $company */
        $company = $context['company'];

        if (array_key_exists('bulk_import_enabled', $payload)) {
            $company->forceFill(['crm_bulk_import_enabled' => (bool) $payload['bulk_import_enabled']])->save();
        }

        return ['bulk_import_enabled' => $this->bulkImportEnabled($company->fresh())];
    }

    private function bulkImportEnabled(?Company $company): bool
    {
        return (bool) ($company?->crm_bulk_import_enabled ?? true);
    }

    private function ensureBulkImportEnabled(?Company $company): void
    {
        if (! $this->bulkImportEnabled($company)) {
            throw ValidationException::withMessages([
                'import' => ['Bulk import is turned off for your organisation. Ask an owner or admin to turn it on.'],
            ]);
        }
    }

    private function ensureOwnerOrAdmin(string $role): void
    {
        if (! in_array($role, ['owner', 'admin'], true)) {
            throw ValidationException::withMessages([
                'authorization' => ['Only owners and admins can change CRM settings.'],
            ]);
        }
    }

    /**
     * @return array{preferred_pipeline_id:int|null,company_default_pipeline_id:int|null}
     */
    public function setPreferredPipeline(User $user, array $payload): array
    {
        $context = $this->companyContextService->resolve($user, $payload['company_id'] ?? null);
        $this->ensureCanCreateLeads((string) $context['role']);
        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);

        $pipelineId = (int) ($payload['pipeline_id'] ?? 0);
        $this->assertPipelineInCompany($companyId, $pipelineId);

        if ($this->isMapSystemPipeline($companyId, $pipelineId)) {
            throw ValidationException::withMessages([
                'pipeline_id' => ['System pipelines cannot be set as a personal default.'],
            ]);
        }

        DB::table('company_users')
            ->where('company_id', $companyId)
            ->where('user_id', $user->id)
            ->update(['preferred_pipeline_id' => $pipelineId]);

        return $this->getCrmPreferences($user, $companyId);
    }

    public function setCompanyDefaultPipeline(User $user, int $pipelineId, array $payload): LeadPipeline
    {
        $context = $this->companyContextService->resolve($user, $payload['company_id'] ?? null);
        $this->ensureCanManage((string) $context['role']);
        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);

        $pipeline = LeadPipeline::query()
            ->where('company_id', $companyId)
            ->findOrFail($pipelineId);

        if ($pipeline->system_key === MapSavedLeadBridgeService::MAP_PIPELINE_SYSTEM_KEY) {
            throw ValidationException::withMessages([
                'pipeline' => ['System pipelines cannot be set as the company default.'],
            ]);
        }

        DB::transaction(function () use ($companyId, $pipeline): void {
            LeadPipeline::query()
                ->where('company_id', $companyId)
                ->where('id', '!=', $pipeline->id)
                ->where('is_default', true)
                ->update(['is_default' => false]);

            $pipeline->update(['is_default' => true]);
        });

        return $pipeline->fresh();
    }

    public function resolvePreferredPipelineId(User $user, int $companyId): int
    {
        $this->ensureDefaultCrmSetup($companyId);

        $preferredId = $this->getPreferredPipelineId((int) $user->id, $companyId);
        if ($preferredId !== null && $this->pipelineExistsInCompany($companyId, $preferredId)) {
            return $preferredId;
        }

        $companyDefaultId = $this->getCompanyDefaultPipelineId($companyId);
        if ($companyDefaultId !== null) {
            return $companyDefaultId;
        }

        $fallbackId = LeadPipeline::query()
            ->where('company_id', $companyId)
            ->where(function ($query): void {
                $query->whereNull('system_key')
                    ->orWhere('system_key', '!=', MapSavedLeadBridgeService::MAP_PIPELINE_SYSTEM_KEY);
            })
            ->orderBy('sort_order')
            ->orderBy('id')
            ->value('id');

        return (int) ($fallbackId ?? 0);
    }

    private function getPreferredPipelineId(int $userId, int $companyId): ?int
    {
        $value = DB::table('company_users')
            ->where('company_id', $companyId)
            ->where('user_id', $userId)
            ->value('preferred_pipeline_id');

        return $value !== null ? (int) $value : null;
    }

    private function getCompanyDefaultPipelineId(int $companyId): ?int
    {
        $value = LeadPipeline::query()
            ->where('company_id', $companyId)
            ->where('is_default', true)
            ->orderBy('sort_order')
            ->orderBy('id')
            ->value('id');

        return $value !== null ? (int) $value : null;
    }

    private function pipelineExistsInCompany(int $companyId, int $pipelineId): bool
    {
        return LeadPipeline::query()
            ->where('company_id', $companyId)
            ->where('id', $pipelineId)
            ->exists();
    }

    private function isMapSystemPipeline(int $companyId, int $pipelineId): bool
    {
        return LeadPipeline::query()
            ->where('company_id', $companyId)
            ->where('id', $pipelineId)
            ->where('system_key', MapSavedLeadBridgeService::MAP_PIPELINE_SYSTEM_KEY)
            ->exists();
    }

    /**
     * @return array{deleted_pipeline_id:int,reassigned_leads_count:int,reassigned_to_pipeline_id:int|null,reassigned_to_pipeline_name:string|null}
     */
    public function deletePipeline(User $user, int $pipelineId, array $payload): array
    {
        $context = $this->companyContextService->resolve($user, $payload['company_id'] ?? null);
        $this->ensureCanManage((string) $context['role']);
        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);

        $pipeline = LeadPipeline::query()
            ->where('company_id', $companyId)
            ->findOrFail($pipelineId);

        if ($pipeline->is_default) {
            throw ValidationException::withMessages([
                'pipeline' => ['The default pipeline cannot be deleted.'],
            ]);
        }

        if ($pipeline->system_key === MapSavedLeadBridgeService::MAP_PIPELINE_SYSTEM_KEY) {
            throw ValidationException::withMessages([
                'pipeline' => ['System pipelines cannot be deleted.'],
            ]);
        }

        $assignedCount = Lead::query()
            ->where('company_id', $companyId)
            ->where('pipeline_id', $pipeline->id)
            ->count();

        $fallbackCandidates = LeadPipeline::query()
            ->where('company_id', $companyId)
            ->where('id', '!=', $pipeline->id)
            ->where(function ($query): void {
                $query->whereNull('system_key')
                    ->orWhere('system_key', '!=', MapSavedLeadBridgeService::MAP_PIPELINE_SYSTEM_KEY);
            })
            ->orderByDesc('is_default')
            ->orderBy('sort_order')
            ->orderBy('id')
            ->get();

        if ($fallbackCandidates->isEmpty()) {
            throw ValidationException::withMessages([
                'pipeline' => ['This pipeline cannot be deleted because no fallback pipeline is available.'],
            ]);
        }

        $forceDelete = (bool) ($payload['force'] ?? false);

        if ($assignedCount > 0 && ! $forceDelete) {
            throw ValidationException::withMessages([
                'pipeline' => ["This pipeline currently has {$assignedCount} leads. Confirm deletion to continue."],
                'pipeline_usage_count' => [(string) $assignedCount],
            ]);
        }

        $requestedTargetId = isset($payload['reassign_to_pipeline_id'])
            ? (int) $payload['reassign_to_pipeline_id']
            : null;
        $fallbackPipeline = $requestedTargetId
            ? $fallbackCandidates->firstWhere('id', $requestedTargetId)
            : $fallbackCandidates->first();

        if ($fallbackPipeline === null) {
            throw ValidationException::withMessages([
                'reassign_to_pipeline_id' => ['Choose a valid pipeline in this company to move leads into.'],
            ]);
        }

        DB::transaction(function () use ($companyId, $pipeline, $assignedCount, $fallbackPipeline): void {
            if ($assignedCount > 0) {
                Lead::query()
                    ->where('company_id', $companyId)
                    ->where('pipeline_id', $pipeline->id)
                    ->update(['pipeline_id' => $fallbackPipeline->id]);
            }

            DB::table('company_users')
                ->where('company_id', $companyId)
                ->where('preferred_pipeline_id', $pipeline->id)
                ->update(['preferred_pipeline_id' => null]);

            $pipeline->delete();
        });

        return [
            'deleted_pipeline_id' => (int) $pipeline->id,
            'reassigned_leads_count' => (int) $assignedCount,
            'reassigned_to_pipeline_id' => $assignedCount > 0 ? (int) $fallbackPipeline->id : null,
            'reassigned_to_pipeline_name' => $assignedCount > 0 ? $fallbackPipeline->name : null,
        ];
    }

    public function listLabels(User $user, ?int $companyId = null): Collection
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $resolvedCompanyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($resolvedCompanyId);

        return LeadLabel::query()
            ->where('company_id', $resolvedCompanyId)
            ->orderBy('sort_order')
            ->orderBy('id')
            ->get();
    }

    public function createLabel(User $user, array $payload): LeadLabel
    {
        $context = $this->companyContextService->resolve($user, $payload['company_id'] ?? null);
        $this->ensureCanManage((string) $context['role']);
        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);

        $slug = Str::of((string) $payload['name'])->slug('_')->toString();
        if ($slug === '') {
            throw ValidationException::withMessages([
                'name' => ['Label name is invalid.'],
            ]);
        }

        $slug = $this->uniqueLabelSlug($companyId, $slug);
        $maxSortOrder = (int) LeadLabel::query()->where('company_id', $companyId)->max('sort_order');

        $label = LeadLabel::query()->create([
            'company_id' => $companyId,
            'name' => trim((string) $payload['name']),
            'slug' => $slug,
            'color' => (string) ($payload['color'] ?? '#2563EB'),
            'sort_order' => $maxSortOrder + 1,
            'is_default' => false,
            'is_won' => (bool) ($payload['is_won'] ?? false),
        ]);

        // New stage = new board column; dashboards/aggregates must refresh too.
        $this->aggregateCache->bumpCompanyVersion($companyId);

        return $label;
    }

    public function updateLabel(User $user, int $labelId, array $payload): LeadLabel
    {
        $context = $this->companyContextService->resolve($user, $payload['company_id'] ?? null);
        $this->ensureCanManage((string) $context['role']);
        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);

        $label = LeadLabel::query()
            ->where('company_id', $companyId)
            ->findOrFail($labelId);

        $nextName = isset($payload['name']) ? (string) $payload['name'] : $label->name;
        $nextColor = isset($payload['color']) ? (string) $payload['color'] : $label->color;

        $nextName = trim($nextName);
        $previousSlug = $label->slug;
        $nextSlug = $label->slug;
        if (isset($payload['name']) && $nextName !== $label->name) {
            $baseSlug = Str::of($nextName)->slug('_')->toString();
            if ($baseSlug === '') {
                throw ValidationException::withMessages([
                    'name' => ['Label name is invalid.'],
                ]);
            }
            $nextSlug = $this->uniqueLabelSlug($companyId, $baseSlug, $label->id);
        }

        $wasWon = (bool) $label->is_won;
        $nextIsWon = array_key_exists('is_won', $payload) ? (bool) $payload['is_won'] : $wasWon;

        // Label + its leads change together: a failure halfway must not leave
        // leads pointing at a slug that no longer exists.
        DB::transaction(function () use ($companyId, $label, $previousSlug, $nextSlug, $nextName, $nextColor, $nextIsWon, $wasWon): void {
            if ($nextSlug !== $previousSlug) {
                Lead::query()
                    ->where('company_id', $companyId)
                    ->where('status', $previousSlug)
                    ->update(['status' => $nextSlug]);
            }

            $label->update([
                'name' => $nextName,
                'slug' => $nextSlug,
                'color' => $nextColor,
                'is_won' => $nextIsWon,
            ]);

            if ($nextIsWon !== $wasWon) {
                $this->syncConvertedAtForLabel($companyId, $nextSlug, $nextIsWon);
            }
        });

        $this->aggregateCache->bumpCompanyVersion($companyId);

        return $label->fresh();
    }

    public function reorderLabels(User $user, array $payload): Collection
    {
        $context = $this->companyContextService->resolve($user, $payload['company_id'] ?? null);
        $this->ensureCanManage((string) $context['role']);
        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);

        $ids = collect($payload['ordered_label_ids'] ?? [])->map(static fn($id): int => (int) $id)->values();

        DB::transaction(function () use ($companyId, $ids): void {
            foreach ($ids as $index => $id) {
                LeadLabel::query()
                    ->where('company_id', $companyId)
                    ->where('id', $id)
                    ->update(['sort_order' => $index]);
            }
        });

        return $this->listLabels($user, $companyId);
    }

    /**
     * @return array{deleted_label_id:int,deleted_leads_count:int,reassigned_to_label_slug:string|null,reassigned_to_label_name:string|null}
     */
    public function deleteLabel(User $user, int $labelId, array $payload): array
    {
        $context = $this->companyContextService->resolve($user, $payload['company_id'] ?? null);
        $this->ensureCanManage((string) $context['role']);
        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);

        $label = LeadLabel::query()
            ->where('company_id', $companyId)
            ->findOrFail($labelId);

        $assignedCount = Lead::query()
            ->where('company_id', $companyId)
            ->where('status', $label->slug)
            ->count();

        $fallbackLabel = LeadLabel::query()
            ->where('company_id', $companyId)
            ->where('id', '!=', $label->id)
            ->orderBy('sort_order')
            ->orderBy('id')
            ->first();

        $forceDelete = (bool) ($payload['force'] ?? false);

        // Every lead needs a stage, and an empty label list is re-seeded with the
        // defaults on the next request, so the last label can't be removed.
        if ($fallbackLabel === null) {
            throw ValidationException::withMessages([
                'label' => ['Keep at least one label. Create another label before deleting this one.'],
            ]);
        }

        if ($assignedCount > 0 && ! $forceDelete) {
            throw ValidationException::withMessages([
                'label' => ["This label is currently assigned to {$assignedCount} leads. Confirm deletion to continue."],
                'label_usage_count' => [(string) $assignedCount],
            ]);
        }

        if ($assignedCount > 0 && ! $fallbackLabel) {
            throw ValidationException::withMessages([
                'label' => ['This label is in use and cannot be deleted because no fallback label is available. Create another label first.'],
            ]);
        }

        DB::transaction(function () use ($companyId, $label, $assignedCount, $fallbackLabel): void {
            if ($assignedCount > 0 && $fallbackLabel !== null) {
                Lead::query()
                    ->where('company_id', $companyId)
                    ->where('status', $label->slug)
                    ->update(['status' => $fallbackLabel->slug]);

                if ((bool) $label->is_won !== (bool) $fallbackLabel->is_won) {
                    $this->syncConvertedAtForLabel($companyId, $fallbackLabel->slug, (bool) $fallbackLabel->is_won);
                }
            }

            $label->delete();
        });

        $this->aggregateCache->bumpCompanyVersion($companyId);

        return [
            'deleted_label_id' => (int) $label->id,
            'deleted_leads_count' => (int) $assignedCount,
            'reassigned_to_label_slug' => $assignedCount > 0 ? $fallbackLabel?->slug : null,
            'reassigned_to_label_name' => $assignedCount > 0 ? $fallbackLabel?->name : null,
        ];
    }

    /**
     * @param  array<int, array<string, mixed>>  $rows
     * @return array{imported_count:int,updated_count:int,skipped_count:int,failed_rows:array<int,array<string,mixed>>,skipped_rows:array<int,array<string,mixed>>}
     */
    public function importLeads(User $user, array $payload): array
    {
        $context = $this->companyContextService->resolve($user, $payload['company_id'] ?? null);
        $role = (string) $context['role'];
        $this->ensureCanCreateLeads($role);
        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);
        $this->ensureBulkImportEnabled($context['company']);

        $pipelineId = (int) ($payload['pipeline_id'] ?? 0);
        $this->assertPipelineInCompany($companyId, $pipelineId);

        $duplicatePolicy = (string) ($payload['duplicate_policy'] ?? 'create');
        $labelLookup = $this->buildLabelLookup($companyId);
        $defaultStatusSlug = $this->defaultLabelSlug($companyId);
        $fieldDefinitions = LeadCustomFieldValues::visibleDefinitions($companyId);
        $rows = collect($payload['rows'] ?? []);
        // Large files are sent in batches; keep row numbers matching the file.
        $rowOffset = max(0, (int) ($payload['row_offset'] ?? 0));

        $importedCount = 0;
        $updatedCount = 0;
        $failedRows = [];
        $skippedRows = [];
        $seenInFile = [];
        // Leads created or updated by this batch, for the same-company merge prompt.
        $importedLeadIds = [];

        foreach ($rows as $index => $row) {
            $rowNumber = $rowOffset + $index + 1;
            $validation = $this->validateImportRow($labelLookup, $fieldDefinitions, $row, $rowNumber, $defaultStatusSlug);

            if ($validation['errors'] !== []) {
                $failedRows[] = [
                    'row_index' => $rowNumber,
                    'data' => $row,
                    'errors' => $validation['errors'],
                    'field_errors' => $validation['field_errors'] ?? [],
                ];

                continue;
            }

            $data = $validation['normalized'];

            // Same email/phone twice in one file: with "skip", keep only the first.
            $inFileMatch = $this->matchInFileDuplicate($seenInFile, $data['email'], $data['phone'], $rowNumber);
            if ($inFileMatch !== null && $duplicatePolicy === 'skip') {
                $skippedRows[] = [
                    'row_index' => $rowNumber,
                    'data' => $row,
                    'reason' => "Duplicate of row {$inFileMatch} in this file (same email or phone).",
                ];

                continue;
            }

            try {
                $duplicate = $duplicatePolicy === 'create'
                    ? null
                    : $this->resolveDuplicateLead($companyId, $data['email'], $data['phone']);

                if ($duplicate !== null && $duplicatePolicy === 'skip') {
                    $skippedRows[] = [
                        'row_index' => $rowNumber,
                        'data' => $row,
                        'reason' => "A lead with the same email or phone already exists ('{$duplicate->name}').",
                    ];

                    continue;
                }

                if ($duplicate !== null && $duplicatePolicy === 'update') {
                    if (
                        $role === 'agent'
                        && (int) $duplicate->created_by_user_id !== (int) $user->id
                        && (int) ($duplicate->assigned_to_user_id ?? 0) !== (int) $user->id
                    ) {
                        $skippedRows[] = [
                            'row_index' => $rowNumber,
                            'data' => $row,
                            'reason' => "A matching lead exists ('{$duplicate->name}') but is not assigned to you, so it was not updated.",
                        ];

                        continue;
                    }

                    DB::transaction(function () use ($duplicate, $row, $data, $pipelineId, $user): void {
                        $payload = $this->buildDuplicateUpdatePayload($duplicate, $row, $data, $pipelineId);
                        // A lead with nobody on it falls to whoever imported it, as new leads do.
                        if ($duplicate->assigned_to_user_id === null) {
                            $payload['assigned_to_user_id'] = (int) $user->id;
                        }
                        $duplicate->update($payload);
                        $this->syncPrimaryContactFromLead($duplicate->fresh());
                    });
                    $updatedCount++;
                    $importedLeadIds[] = (int) $duplicate->id;

                    continue;
                }

                $normalizedSource = $data['source'];
                if ($role === 'agent' && $normalizedSource === null) {
                    $normalizedSource = 'agent_upload';
                }

                $createdLead = $this->create($user, [
                    'company_id' => $companyId,
                    'pipeline_id' => $pipelineId,
                    'name' => $data['name'],
                    'email' => $data['email'],
                    'phone' => $data['phone'],
                    'location' => $data['location'],
                    'company_name' => $data['company_name'] ?? null,
                    'company_email' => $data['company_email'] ?? null,
                    'website' => $data['website'] ?? null,
                    'position' => $data['position'] ?? null,
                    'industry' => $data['industry'] ?? null,
                    'profile_urls' => $data['profile_urls'] ?? null,
                    'source' => $normalizedSource,
                    'status' => $data['status'],
                    'priority' => $data['priority'],
                    'budget_amount' => $data['budget_amount'] ?? null,
                    'budget_currency' => $data['budget_currency'] ?? null,
                    'custom_fields' => $data['custom_fields'] ?? [],
                    'custom_fields_mode' => 'import',
                    'assigned_to_user_id' => $role === 'agent' ? (int) $user->id : null,
                    'suppress_notifications' => true,
                ]);
                $importedCount++;
                $importedLeadIds[] = (int) $createdLead->id;
            } catch (ValidationException $exception) {
                $fieldErrors = [];
                foreach ($exception->errors() as $key => $messages) {
                    $fieldErrors[(string) $key] ??= (string) ($messages[0] ?? '');
                }
                $failedRows[] = [
                    'row_index' => $rowNumber,
                    'data' => $row,
                    'errors' => collect($exception->errors())->flatten()->map(static fn($m): string => (string) $m)->values()->all(),
                    'field_errors' => $fieldErrors,
                ];
            } catch (\Throwable $exception) {
                // One bad row must not abort the batch (earlier rows are already saved).
                // Not something the user can fix by editing the row, so say so plainly.
                report($exception);
                $failedRows[] = [
                    'row_index' => $rowNumber,
                    'data' => $row,
                    'errors' => ['We could not save this row because of a problem on our side, not with your data. Retry the failed rows; if it keeps failing, contact support.'],
                    'field_errors' => [],
                    'server_error' => true,
                ];
            }
        }

        if ($importedCount + $updatedCount > 0) {
            $this->notifyImportSummary($companyId, $user, $importedCount, $updatedCount, count($skippedRows), count($failedRows));
        }

        return [
            'imported_count' => $importedCount,
            'updated_count' => $updatedCount,
            'skipped_count' => count($skippedRows),
            'failed_rows' => $failedRows,
            'skipped_rows' => $skippedRows,
            'imported_lead_ids' => array_values(array_unique($importedLeadIds)),
        ];
    }

    /**
     * Track email/phone seen earlier in the same import; returns the earlier row number.
     *
     * @param  array<string, int>  $seen
     */
    private function matchInFileDuplicate(array &$seen, ?string $email, ?string $phone, int $rowNumber): ?int
    {
        $keys = [];
        if ($email !== null && trim($email) !== '') {
            $keys[] = 'e:' . strtolower(trim($email));
        }
        $digits = $phone !== null ? preg_replace('/\D+/', '', $phone) : '';
        if (is_string($digits) && strlen($digits) >= 6) {
            $keys[] = 'p:' . $digits;
        }

        foreach ($keys as $key) {
            if (isset($seen[$key])) {
                return $seen[$key];
            }
        }
        foreach ($keys as $key) {
            $seen[$key] = $rowNumber;
        }

        return null;
    }

    private function notifyImportSummary(int $companyId, User $actor, int $created, int $updated, int $skipped, int $failed): void
    {
        $recipientIds = DB::table('company_users')
            ->where('company_id', $companyId)
            ->whereIn('role', ['owner', 'admin', 'supervisor'])
            ->pluck('user_id')
            ->map(static fn(mixed $id): int => (int) $id)
            ->push((int) $actor->id)
            ->unique()
            ->values()
            ->all();

        $parts = ["{$created} created"];
        if ($updated > 0) {
            $parts[] = "{$updated} updated";
        }
        if ($skipped > 0) {
            $parts[] = "{$skipped} skipped";
        }
        if ($failed > 0) {
            $parts[] = "{$failed} failed";
        }
        $message = ($actor->name ?: 'A team member') . ' imported leads: ' . implode(', ', $parts) . '.';
        $batchKey = 'crm.leads_imported:' . $actor->id . ':' . now()->format('YmdHisv');

        foreach ($recipientIds as $recipientId) {
            $this->notificationService->notifyUser($recipientId, [
                'company_id' => $companyId,
                'type' => 'crm.leads_imported',
                'category' => NotificationCategory::CRM->value,
                'title' => 'Lead import finished',
                'message' => $message,
                'action_url' => '/crm/leads',
                'action_route' => 'crm.leads.index',
                'priority' => NotificationPriority::NORMAL->value,
                'created_by_user_id' => (int) $actor->id,
                'metadata' => compact('created', 'updated', 'skipped', 'failed'),
                'dedupe_key' => $batchKey . ':' . $recipientId,
            ]);
        }
    }

    /**
     * Dry-run import validation: reports readiness without writing any leads.
     *
     * @param  array<string, mixed>  $payload
     * @return array{total_rows:int,valid_count:int,duplicate_count:int,error_rows:array<int,array<string,mixed>>,duplicate_rows:array<int,array<string,mixed>>}
     */
    public function previewImportLeads(User $user, array $payload): array
    {
        $context = $this->companyContextService->resolve($user, $payload['company_id'] ?? null);
        $role = (string) $context['role'];
        $this->ensureCanCreateLeads($role);
        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);
        $this->ensureBulkImportEnabled($context['company']);

        $pipelineId = (int) ($payload['pipeline_id'] ?? 0);
        $this->assertPipelineInCompany($companyId, $pipelineId);

        $labelLookup = $this->buildLabelLookup($companyId);
        $defaultStatusSlug = $this->defaultLabelSlug($companyId);
        $fieldDefinitions = LeadCustomFieldValues::visibleDefinitions($companyId);
        $rows = collect($payload['rows'] ?? []);

        $validCount = 0;
        $errorRows = [];
        $duplicateRows = [];
        $rowOffset = max(0, (int) ($payload['row_offset'] ?? 0));
        $seenInFile = [];

        foreach ($rows as $index => $row) {
            $rowNumber = $rowOffset + $index + 1;
            $validation = $this->validateImportRow($labelLookup, $fieldDefinitions, $row, $rowNumber, $defaultStatusSlug);

            if ($validation['errors'] !== []) {
                $errorRows[] = [
                    'row_index' => $rowNumber,
                    'data' => $row,
                    'errors' => $validation['errors'],
                ];

                continue;
            }

            $data = $validation['normalized'];

            $inFileMatch = $this->matchInFileDuplicate($seenInFile, $data['email'], $data['phone'], $rowNumber);
            if ($inFileMatch !== null) {
                $duplicateRows[] = [
                    'row_index' => $rowNumber,
                    'data' => $row,
                    'existing_lead_id' => null,
                    'existing_lead_name' => "row {$inFileMatch} of this file",
                    'in_file' => true,
                ];

                continue;
            }

            $duplicate = $this->resolveDuplicateLead($companyId, $data['email'], $data['phone']);

            if ($duplicate !== null) {
                $duplicateRows[] = [
                    'row_index' => $rowNumber,
                    'data' => $row,
                    'existing_lead_id' => (int) $duplicate->id,
                    'existing_lead_name' => (string) $duplicate->name,
                ];

                continue;
            }

            $validCount++;
        }

        return [
            'total_rows' => $rows->count(),
            'valid_count' => $validCount,
            'duplicate_count' => count($duplicateRows),
            'error_rows' => $errorRows,
            'duplicate_rows' => $duplicateRows,
        ];
    }

    /**
     * @param  array<string, mixed>  $filters
     * @return array{filename:string,content_type:string,stream:callable}
     */
    public function exportLeads(User $user, array $filters): array
    {
        $context = $this->companyContextService->resolve($user, $filters['company_id'] ?? null);
        $role = (string) $context['role'];
        $companyId = (int) $context['company']->id;
        $this->ensureDefaultCrmSetup($companyId);

        $format = strtolower((string) ($filters['format'] ?? 'csv'));
        $filename = sprintf('crm-leads-export-%s.%s', now()->format('Y-m-d'), $format === 'xlsx' ? 'xlsx' : 'csv');

        if ($format === 'xlsx') {
            // Build the workbook *before* responding: a failure inside the
            // download stream would hand the user a corrupt file instead of an error.
            $xlsxPath = $this->buildLeadsXlsxFile($companyId, $user, $role, $filters);

            return [
                'filename' => $filename,
                'content_type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'stream' => function () use ($companyId, $user, $filters, $format, $xlsxPath): void {
                    $this->securityAudit->dataExport(SecurityAuditLogger::EXPORT_LEADS, $user, $companyId, [
                        'format' => $format,
                    ]);
                    try {
                        $reader = fopen($xlsxPath, 'rb');
                        if (is_resource($reader)) {
                            fpassthru($reader);
                            fclose($reader);
                        }
                    } finally {
                        if (is_file($xlsxPath)) {
                            @unlink($xlsxPath);
                        }
                    }
                },
            ];
        }

        return [
            'filename' => $filename,
            'content_type' => 'text/csv; charset=UTF-8',
            'stream' => function () use ($companyId, $user, $role, $filters, $format): void {
                $this->securityAudit->dataExport(SecurityAuditLogger::EXPORT_LEADS, $user, $companyId, [
                    'format' => $format,
                ]);
                $this->streamLeadsCsvExport($companyId, $user, $role, $filters);
            },
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     * @return list<array<string, mixed>>
     */
    private function normalizedIncomingContacts(array $data): array
    {
        $contacts = isset($data['contacts']) && is_array($data['contacts']) ? $data['contacts'] : [];

        if ($contacts === []) {
            return [[
                'name' => $data['name'] ?? '',
                'email' => $data['email'] ?? null,
                'phone' => $data['phone'] ?? null,
                'location' => $data['location'] ?? null,
            ]];
        }

        return array_map(static function (mixed $contact): array {
            $contact = is_array($contact) ? $contact : [];
            $contact['name'] ??= '';

            return $contact;
        }, array_values($contacts));
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<int, array{name:string,email:?string,phone:?string,location:?string,position:?string,profile_urls:?array<int,string>}>
     */
    private function contactPayloads(array $data): array
    {
        $contacts = isset($data['contacts']) && is_array($data['contacts'])
            ? array_values($data['contacts'])
            : [[
                'name' => $data['name'],
                'email' => $data['email'] ?? null,
                'phone' => $data['phone'] ?? null,
                'location' => $data['location'] ?? null,
                'position' => $data['position'] ?? null,
                'profile_urls' => $data['profile_urls'] ?? null,
            ]];

        return array_map(static function (array $contact): array {
            $rawProfileUrls = $contact['profile_urls'] ?? null;
            $normalizedUrls = is_array($rawProfileUrls) && $rawProfileUrls !== []
                ? LeadFieldNormalizer::normalizeProfileUrls($rawProfileUrls)
                : [];

            return [
                'name' => trim((string) $contact['name']),
                'email' => isset($contact['email']) && $contact['email'] !== '' ? trim((string) $contact['email']) : null,
                'phone' => isset($contact['phone']) && $contact['phone'] !== '' ? trim((string) $contact['phone']) : null,
                'location' => isset($contact['location']) && $contact['location'] !== '' ? trim((string) $contact['location']) : null,
                'position' => isset($contact['position']) && trim((string) $contact['position']) !== '' ? trim((string) $contact['position']) : null,
                'profile_urls' => $normalizedUrls !== [] ? $normalizedUrls : null,
            ];
        }, $contacts);
    }

    /**
     * @param  array<int, array{name:string,email:?string,phone:?string,location:?string,position:?string,profile_urls:?array<int,string>}>  $contacts
     */
    private function replaceContacts(Lead $lead, array $contacts): void
    {
        $lead->contacts()->delete();
        $lead->contacts()->createMany(array_map(
            static fn(array $contact, int $index): array => [
                ...$contact,
                'sort_order' => $index,
            ],
            $contacts,
            array_keys($contacts),
        ));
        $lead->unsetRelation('contacts');
    }

    private function syncPrimaryContactFromLead(Lead $lead): void
    {
        $lead->contacts()->updateOrCreate(
            ['sort_order' => 0],
            [
                'name' => (string) $lead->name,
                'email' => $lead->email,
                'phone' => $lead->phone,
                'location' => $lead->location,
                'position' => $lead->position,
                'profile_urls' => $lead->profile_urls,
            ],
        );
        $lead->unsetRelation('contacts');
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function containsPrimaryContactFields(array $data): bool
    {
        return array_intersect(['name', 'email', 'phone', 'location', 'position', 'profile_urls'], array_keys($data)) !== [];
    }

    private function baseQuery(int $companyId): Builder
    {
        return Lead::query()
            ->where('company_id', $companyId)
            ->with([
                'pipeline:id,name,currency_code',
                'creator:id,name,email',
                'assignee:id,name,email',
                'contacts:id,lead_id,name,email,phone,location,position,profile_urls,sort_order',
                'notes' => fn($query) => $query->latest('id')->limit(10),
                'notes.creator:id,name,email',
                'activities' => fn($query) => $query->latest('id')->limit(20),
                'activities.creator:id,name,email',
            ]);
    }

    private function ensureCanManage(string $role): void
    {
        if (! in_array($role, ['owner', 'admin', 'supervisor'], true)) {
            throw ValidationException::withMessages([
                'authorization' => ['Only owners, admins, and supervisors can manage CRM leads.'],
            ]);
        }
    }

    private function ensureCanCreateLeads(string $role): void
    {
        if (! in_array($role, ['owner', 'admin', 'supervisor', 'agent'], true)) {
            throw ValidationException::withMessages([
                'authorization' => ['Only authenticated company members can create or import CRM leads.'],
            ]);
        }
    }

    private function assertLeadInCompany(Lead $lead, int $companyId): void
    {
        if ($lead->company_id !== $companyId) {
            throw ValidationException::withMessages([
                'lead' => ['The selected lead is outside your company context.'],
            ]);
        }
    }

    private function assertAgentCanAccessLead(Lead $lead, int $userId): void
    {
        if ((int) $lead->created_by_user_id !== $userId && (int) ($lead->assigned_to_user_id ?? 0) !== $userId) {
            throw ValidationException::withMessages([
                'authorization' => ['Agents can only access leads they created or are assigned to.'],
            ]);
        }
    }

    private function applyAgentLeadScope(Builder $query, int $userId): void
    {
        $query->where(function (Builder $builder) use ($userId): void {
            $builder->where('created_by_user_id', $userId)
                ->orWhere('assigned_to_user_id', $userId);
        });
    }

    /**
     * @param  array<string,mixed>  $filters
     */
    private function applyLeadListFilters(Builder $query, User $user, string $role, array $filters): void
    {
        if ($role === 'agent') {
            $source = isset($filters['source']) ? (string) $filters['source'] : '';
            if ($source !== '' && $this->isAgentUploadSourceFilter($source)) {
                $query->where('created_by_user_id', (int) $user->id);
            } else {
                $this->applyAgentLeadScope($query, (int) $user->id);
            }
        }

        if (! empty($filters['status'])) {
            $query->where('status', (string) $filters['status']);
        }

        if (! empty($filters['uncategorized'])) {
            $query->whereNotExists(function ($subquery): void {
                $subquery->selectRaw('1')
                    ->from('lead_labels')
                    ->whereColumn('lead_labels.company_id', 'leads.company_id')
                    ->whereColumn('lead_labels.slug', 'leads.status');
            });
        }

        if (! empty($filters['priority'])) {
            $query->where('priority', (string) $filters['priority']);
        }

        if (! empty($filters['industry'])) {
            $query->where('industry', trim((string) $filters['industry']));
        }

        if (! empty($filters['pipeline_id'])) {
            $query->where('pipeline_id', (int) $filters['pipeline_id']);
        }

        if (! empty($filters['assigned_to_user_id'])) {
            $query->where('assigned_to_user_id', (int) $filters['assigned_to_user_id']);
        }

        if (! empty($filters['created_by_user_id'])) {
            $query->where('created_by_user_id', (int) $filters['created_by_user_id']);
        }

        // Instants from the client, so a picked day matches the viewer's timezone.
        if (! empty($filters['created_from'])) {
            $query->where('created_at', '>=', Carbon::parse((string) $filters['created_from'])->setTimezone(config('app.timezone')));
        }

        if (! empty($filters['created_to'])) {
            $query->where('created_at', '<=', Carbon::parse((string) $filters['created_to'])->setTimezone(config('app.timezone')));
        }

        if (! empty($filters['source'])) {
            $source = (string) $filters['source'];

            if ($this->isAgentUploadSourceFilter($source)) {
                $this->applyAgentUploadedSourceFilter($query);
            } elseif ($this->isSalesEngineSourceFilter($source)) {
                $this->applySalesEngineSourceFilter($query);
            } else {
                $query->where('source', 'like', '%' . $source . '%');
            }
        }

        if (! empty($filters['search'])) {
            $search = trim((string) $filters['search']);
            $query->where(function (Builder $builder) use ($search): void {
                $builder->where('name', 'like', '%' . $search . '%')
                    ->orWhere('email', 'like', '%' . $search . '%')
                    ->orWhere('phone', 'like', '%' . $search . '%')
                    ->orWhere('location', 'like', '%' . $search . '%')
                    ->orWhere('company_name', 'like', '%' . $search . '%')
                    ->orWhere('source', 'like', '%' . $search . '%')
                    ->orWhere('custom_fields', 'like', '%' . $search . '%')
                    ->orWhereHas('contacts', function (Builder $contactQuery) use ($search): void {
                        $contactQuery->where('name', 'like', '%' . $search . '%')
                            ->orWhere('email', 'like', '%' . $search . '%')
                            ->orWhere('phone', 'like', '%' . $search . '%')
                            ->orWhere('location', 'like', '%' . $search . '%');
                    });
            });
        }
    }

    private function assertMemberInCompany(int $companyId, int $userId, string $field): void
    {
        $memberExists = User::query()
            ->whereKey($userId)
            ->whereExists(function ($query) use ($companyId): void {
                $query->selectRaw('1')
                    ->from('company_users')
                    ->whereColumn('company_users.user_id', 'users.id')
                    ->where('company_users.company_id', $companyId);
            })
            ->exists();

        if (! $memberExists) {
            throw ValidationException::withMessages([
                $field => ['Selected user is not a member of this company.'],
            ]);
        }
    }

    private function assertPipelineInCompany(int $companyId, int $pipelineId): void
    {
        $exists = LeadPipeline::query()
            ->where('company_id', $companyId)
            ->whereKey($pipelineId)
            ->exists();

        if (! $exists) {
            throw ValidationException::withMessages([
                'pipeline_id' => ['The selected pipeline is outside your company context.'],
            ]);
        }
    }

    /**
     * Bulk-align converted_at with a label's won flag (bulk updates skip the Lead observer).
     */
    private function syncConvertedAtForLabel(int $companyId, string $slug, bool $isWon): void
    {
        $query = Lead::query()
            ->where('company_id', $companyId)
            ->where('status', $slug);

        if ($isWon) {
            $query->whereNull('converted_at')->update(['converted_at' => DB::raw('updated_at')]);

            return;
        }

        $query->whereNotNull('converted_at')->update(['converted_at' => null]);
    }

    private function assertLabelExists(int $companyId, string $status): void
    {
        $exists = LeadLabel::query()
            ->where('company_id', $companyId)
            ->where('slug', $status)
            ->exists();

        if (! $exists) {
            throw ValidationException::withMessages([
                'status' => ['The selected label is not available in this company.'],
            ]);
        }
    }

    private function uniqueLabelSlug(int $companyId, string $baseSlug, ?int $ignoreLabelId = null): string
    {
        $slug = $baseSlug;
        $suffix = 1;

        while (LeadLabel::query()
            ->where('company_id', $companyId)
            ->where('slug', $slug)
            ->when($ignoreLabelId !== null, fn($query) => $query->where('id', '!=', $ignoreLabelId))
            ->exists()
        ) {
            $slug = $baseSlug . '_' . $suffix;
            $suffix++;
        }

        return $slug;
    }

    private function isAgentUploadSourceFilter(string $source): bool
    {
        $normalized = Str::of($source)
            ->replace(['-', '_'], ' ')
            ->trim()
            ->lower()
            ->value();

        return in_array($normalized, [
            'agent upload',
            'agent uploaded',
            'uploaded by agent',
            'uploaded by agents',
        ], true);
    }

    /**
     * "Uploaded by agents" = created by a member whose role in this company is agent,
     * whatever source text the lead carries.
     */
    private function applyAgentUploadedSourceFilter(Builder $query): void
    {
        $query->whereExists(function ($subquery): void {
            $subquery->selectRaw('1')
                ->from('company_users')
                ->whereColumn('company_users.user_id', 'leads.created_by_user_id')
                ->whereColumn('company_users.company_id', 'leads.company_id')
                ->where('company_users.role', 'agent');
        });
    }

    private function applySalesEngineSourceFilter(Builder $query): void
    {
        $query->where(function (Builder $builder): void {
            $builder->whereRaw("LOWER(COALESCE(source, '')) LIKE ?", ['%sales%'])
                ->orWhereRaw("LOWER(REPLACE(REPLACE(COALESCE(source, ''), '_', ' '), '-', ' ')) LIKE ?", ['%smart lead%'])
                ->orWhereRaw("LOWER(COALESCE(location, '')) LIKE ?", ['%sales engine%'])
                ->orWhereRaw("LOWER(COALESCE(company_name, '')) LIKE ?", ['%sales engine%']);
        });
    }

    private function isSalesEngineSourceFilter(string $source): bool
    {
        $normalized = Str::of($source)->replace(['-', '_'], ' ')->trim()->lower()->value();

        return in_array($normalized, ['sales engine', 'smart lead', 'smart leads'], true);
    }

    private function ensureDefaultCrmSetup(int $companyId): void
    {
        $pipelineExists = LeadPipeline::query()->where('company_id', $companyId)->exists();
        if (! $pipelineExists) {
            LeadPipeline::query()->insert([
                [
                    'company_id' => $companyId,
                    'name' => 'Default Pipeline',
                    'currency_code' => 'GBP',
                    'sort_order' => 0,
                    'is_default' => true,
                    'created_at' => now(),
                    'updated_at' => now(),
                ],
                [
                    'company_id' => $companyId,
                    'name' => 'Sales Pipeline',
                    'currency_code' => 'GBP',
                    'sort_order' => 1,
                    'is_default' => false,
                    'created_at' => now(),
                    'updated_at' => now(),
                ],
                [
                    'company_id' => $companyId,
                    'name' => 'Marketing Pipeline',
                    'currency_code' => 'GBP',
                    'sort_order' => 2,
                    'is_default' => false,
                    'created_at' => now(),
                    'updated_at' => now(),
                ],
            ]);
        }

        $labelExists = LeadLabel::query()->where('company_id', $companyId)->exists();
        if (! $labelExists) {
            LeadLabel::query()->insert([
                [
                    'company_id' => $companyId,
                    'name' => 'New Lead',
                    'slug' => 'newly_lead',
                    'color' => '#2563EB',
                    'sort_order' => 0,
                    'is_default' => true,
                    'created_at' => now(),
                    'updated_at' => now(),
                ],
                [
                    'company_id' => $companyId,
                    'name' => 'Proposal Sent',
                    'slug' => 'proposal_sent',
                    'color' => '#F59E0B',
                    'sort_order' => 1,
                    'is_default' => false,
                    'created_at' => now(),
                    'updated_at' => now(),
                ],
                [
                    'company_id' => $companyId,
                    'name' => 'Contacted',
                    'slug' => 'contacted',
                    'color' => '#E879A0',
                    'sort_order' => 2,
                    'is_default' => false,
                    'created_at' => now(),
                    'updated_at' => now(),
                ],
                [
                    'company_id' => $companyId,
                    'name' => 'Qualified',
                    'slug' => 'qualified',
                    'color' => '#10B981',
                    'sort_order' => 3,
                    'is_default' => false,
                    'created_at' => now(),
                    'updated_at' => now(),
                ],
            ]);
        }

        // Leads are normalised to a pipeline and a real stage when saved
        // (LeadObserver) and existing rows were backfilled by migration
        // 2026_11_19_100000_normalize_lead_stages. Reads no longer write, and a
        // user-created stage with slug "new" is no longer rewritten.
    }

    /**
     * Lookup of lowercase label slugs, display names, and common aliases to their
     * canonical slug so import rows accept "New Lead", "new_lead", or "newly_lead".
     *
     * @return array<string, string>
     */
    private function buildLabelLookup(int $companyId): array
    {
        $lookup = [];
        $labels = LeadLabel::query()
            ->where('company_id', $companyId)
            ->orderByDesc('is_default')
            ->orderBy('sort_order')
            ->get(['slug', 'name', 'is_default']);

        foreach ($labels as $label) {
            $slug = (string) $label->slug;
            foreach ($this->labelLookupKeys($slug, (string) $label->name) as $key) {
                $lookup[$key] = $slug;
            }
        }

        // Seeded companies use newly_lead; labels created/renamed via API slug to new_lead.
        // Cross-link both (and plain "new") only onto the company's New Lead label.
        $newLeadSlug = null;
        foreach ($labels as $label) {
            $slugLower = Str::lower(trim((string) $label->slug));
            $nameLower = Str::lower(trim((string) $label->name));
            if (in_array($slugLower, ['newly_lead', 'new_lead'], true) || $nameLower === 'new lead') {
                $newLeadSlug = (string) $label->slug;
                break;
            }
        }

        if ($newLeadSlug !== null) {
            foreach (['newly_lead', 'new_lead', 'new lead', 'new'] as $alias) {
                $lookup[$this->normalizeLabelKey($alias)] = $newLeadSlug;
                $lookup[Str::lower(trim($alias))] = $newLeadSlug;
            }
        }

        return $lookup;
    }

    /**
     * @param  \Illuminate\Support\Collection<int, LeadLabel>  $labels
     */
    private function defaultLabelSlugFromCollection($labels): ?string
    {
        $default = $labels->firstWhere('is_default', true)
            ?? $labels->first(static fn($label): bool => Str::lower(trim((string) $label->name)) === 'new lead')
            ?? $labels->first();

        if ($default === null) {
            return null;
        }

        $slug = trim((string) $default->slug);

        return $slug !== '' ? $slug : null;
    }

    private function defaultLabelSlug(int $companyId): string
    {
        $labels = LeadLabel::query()
            ->where('company_id', $companyId)
            ->orderByDesc('is_default')
            ->orderBy('sort_order')
            ->get(['slug', 'name', 'is_default']);

        return $this->defaultLabelSlugFromCollection($labels) ?? 'newly_lead';
    }

    /**
     * @return list<string>
     */
    private function labelLookupKeys(string $slug, string $name): array
    {
        $keys = [];
        $candidates = [
            $slug,
            $name,
            Str::slug($name, '_'),
            Str::slug($name, '-'),
            str_replace(['_', '-'], ' ', $slug),
            str_replace(['_', '-'], ' ', $name),
        ];

        foreach ($candidates as $candidate) {
            $lower = Str::lower(trim((string) $candidate));
            if ($lower !== '') {
                $keys[$lower] = true;
            }

            $normalized = $this->normalizeLabelKey((string) $candidate);
            if ($normalized !== '') {
                $keys[$normalized] = true;
            }
        }

        return array_keys($keys);
    }

    private function normalizeLabelKey(string $value): string
    {
        return (string) Str::of($value)
            ->lower()
            ->replaceMatches('/[\s_\-]+/', '_')
            ->trim('_');
    }

    /**
     * @param  array<string, string>  $labelLookup
     */
    private function resolveLabelSlug(array $labelLookup, string $status): ?string
    {
        $trimmed = trim($status);
        if ($trimmed === '') {
            return null;
        }

        $lower = Str::lower($trimmed);
        if (isset($labelLookup[$lower])) {
            return $labelLookup[$lower];
        }

        $normalized = $this->normalizeLabelKey($trimmed);

        return $labelLookup[$normalized] ?? null;
    }

    /**
     * @param  array<string, string>  $labelLookup
     */
    private function suggestClosestLabel(array $labelLookup, string $status): ?string
    {
        $needles = array_values(array_unique(array_filter([
            Str::lower(trim($status)),
            $this->normalizeLabelKey($status),
        ])));
        $bestSlug = null;
        $bestDistance = PHP_INT_MAX;

        foreach (array_keys($labelLookup) as $candidate) {
            foreach ($needles as $needle) {
                if ($needle === '') {
                    continue;
                }
                $distance = levenshtein($needle, $candidate);
                if ($distance < $bestDistance) {
                    $bestDistance = $distance;
                    $bestSlug = $labelLookup[$candidate];
                }
            }
        }

        return ($bestSlug !== null && $bestDistance <= 4) ? $bestSlug : null;
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array{
     *     existing: array<string, mixed>,
     *     incoming: array<string, mixed>,
     *     result: array<string, mixed>,
     *     fields_changed: list<string>,
     *     updates: array<string, mixed>,
     *     contacts_to_add: list<array{name:string,email:?string,phone:?string,location:?string}>
     * }
     */
    private function planMergeFromCreate(User $user, Lead $lead, array $data): array
    {
        $context = $this->companyContextService->resolve($user, $data['company_id'] ?? null);
        $companyId = (int) $context['company']->id;
        $role = (string) $context['role'];
        $this->ensureCanCreateLeads($role);
        $this->assertLeadInCompany($lead, $companyId);
        $this->assertCanMergeLead($user, $lead, $role);

        $lead->loadMissing('contacts');
        $data['contacts'] = $this->normalizedIncomingContacts($data);
        $incomingContacts = array_values(array_filter(
            $this->contactPayloads($data),
            static fn(array $contact): bool => $contact['name'] !== '',
        ));

        $updates = [];
        foreach (['email', 'phone', 'location', 'company_name', 'company_email', 'position', 'industry', 'source', 'next_action'] as $field) {
            $incoming = $this->nullableTrimmed($data[$field] ?? null);
            if ($this->isBlankMergeValue($lead->{$field}) && $incoming !== null) {
                $updates[$field] = $incoming;
            }
        }

        $website = LeadFieldNormalizer::normalizeWebsite($this->nullableTrimmed($data['website'] ?? null));
        if ($this->isBlankMergeValue($lead->website) && $website !== null) {
            $updates['website'] = $website;
        }

        $existingUrls = is_array($lead->profile_urls) ? array_values($lead->profile_urls) : [];
        $incomingUrls = LeadFieldNormalizer::normalizeProfileUrls($data['profile_urls'] ?? []);
        $mergedUrls = array_values(array_unique([...$existingUrls, ...$incomingUrls]));
        if (count($mergedUrls) > count($existingUrls)) {
            $updates['profile_urls'] = $mergedUrls;
        }

        if ($lead->budget_amount === null && isset($data['budget_amount']) && $data['budget_amount'] !== '' && $data['budget_amount'] !== null) {
            $updates['budget_amount'] = $data['budget_amount'];
            $updates['budget_currency'] = $this->nullableTrimmed($data['budget_currency'] ?? null) ?? $lead->budget_currency ?? 'GBP';
        }

        $contactsToAdd = [];
        foreach ($incomingContacts as $contact) {
            if ($this->contactAlreadyOnLead($lead, $contact)) {
                continue;
            }
            $contactsToAdd[] = $contact;
        }

        $fieldsChanged = array_keys($updates);
        if ($contactsToAdd !== []) {
            $fieldsChanged[] = 'contacts';
        }

        $resultAttributes = array_merge($lead->only([
            'name',
            'email',
            'phone',
            'location',
            'company_name',
            'company_email',
            'website',
            'position',
            'industry',
            'source',
            'next_action',
            'budget_amount',
            'budget_currency',
        ]), $updates);
        $resultAttributes['profile_urls'] = $updates['profile_urls'] ?? $existingUrls;
        $resultAttributes['name'] = (string) $lead->name;

        $existingContacts = $this->contactSnapshots($lead);
        $resultContacts = [
            ...$existingContacts,
            ...array_map(fn(array $contact, int $offset): array => [
                'name' => $contact['name'],
                'email' => $contact['email'],
                'phone' => $contact['phone'],
                'location' => $contact['location'],
                'sort_order' => count($existingContacts) + $offset,
            ], $contactsToAdd, array_keys($contactsToAdd)),
        ];

        return [
            'existing' => $this->mergeSnapshot($lead, $existingContacts, $existingUrls),
            'incoming' => $this->incomingMergeSnapshot($data, $incomingContacts, $incomingUrls),
            'result' => $this->mergeSnapshotFromValues($resultAttributes, $resultContacts),
            'fields_changed' => $fieldsChanged,
            'updates' => $updates,
            'contacts_to_add' => $contactsToAdd,
        ];
    }

    /**
     * @param  list<array{name:string,email:?string,phone:?string,location:?string,sort_order?:int}>  $contacts
     * @param  list<string>  $profileUrls
     * @return array<string, mixed>
     */
    private function mergeSnapshot(Lead $lead, array $contacts, array $profileUrls): array
    {
        return $this->mergeSnapshotFromValues([
            'name' => $lead->name,
            'email' => $lead->email,
            'phone' => $lead->phone,
            'location' => $lead->location,
            'company_name' => $lead->company_name,
            'company_email' => $lead->company_email,
            'website' => $lead->website,
            'position' => $lead->position,
            'industry' => $lead->industry,
            'source' => $lead->source,
            'next_action' => $lead->next_action,
            'budget_amount' => $lead->budget_amount,
            'budget_currency' => $lead->budget_currency,
            'profile_urls' => $profileUrls,
        ], $contacts);
    }

    /**
     * @param  array<string, mixed>  $values
     * @param  list<array<string, mixed>>  $contacts
     * @return array<string, mixed>
     */
    private function mergeSnapshotFromValues(array $values, array $contacts): array
    {
        return [
            'name' => $values['name'] ?? null,
            'email' => $values['email'] ?? null,
            'phone' => $values['phone'] ?? null,
            'location' => $values['location'] ?? null,
            'company_name' => $values['company_name'] ?? null,
            'company_email' => $values['company_email'] ?? null,
            'website' => $values['website'] ?? null,
            'position' => $values['position'] ?? null,
            'industry' => $values['industry'] ?? null,
            'profile_urls' => array_values($values['profile_urls'] ?? []),
            'source' => $values['source'] ?? null,
            'budget_amount' => isset($values['budget_amount']) && $values['budget_amount'] !== null
                ? (float) $values['budget_amount']
                : null,
            'budget_currency' => $values['budget_currency'] ?? null,
            'next_action' => $values['next_action'] ?? null,
            'contacts' => $contacts,
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  list<array{name:string,email:?string,phone:?string,location:?string}>  $contacts
     * @param  list<string>  $profileUrls
     * @return array<string, mixed>
     */
    private function incomingMergeSnapshot(array $data, array $contacts, array $profileUrls): array
    {
        $primary = $contacts[0] ?? [
            'name' => $this->nullableTrimmed($data['name'] ?? null) ?? '',
            'email' => $this->nullableTrimmed($data['email'] ?? null),
            'phone' => $this->nullableTrimmed($data['phone'] ?? null),
            'location' => $this->nullableTrimmed($data['location'] ?? null),
        ];

        return $this->mergeSnapshotFromValues([
            'name' => $primary['name'] !== '' ? $primary['name'] : $this->nullableTrimmed($data['name'] ?? null),
            'email' => $primary['email'] ?? $this->nullableTrimmed($data['email'] ?? null),
            'phone' => $primary['phone'] ?? $this->nullableTrimmed($data['phone'] ?? null),
            'location' => $primary['location'] ?? $this->nullableTrimmed($data['location'] ?? null),
            'company_name' => $this->nullableTrimmed($data['company_name'] ?? null),
            'company_email' => $this->nullableTrimmed($data['company_email'] ?? null),
            'website' => LeadFieldNormalizer::normalizeWebsite($this->nullableTrimmed($data['website'] ?? null)),
            'position' => $this->nullableTrimmed($data['position'] ?? null),
            'industry' => $this->nullableTrimmed($data['industry'] ?? null),
            'source' => $this->nullableTrimmed($data['source'] ?? null),
            'next_action' => $this->nullableTrimmed($data['next_action'] ?? null),
            'budget_amount' => isset($data['budget_amount']) && $data['budget_amount'] !== '' && $data['budget_amount'] !== null
                ? $data['budget_amount']
                : null,
            'budget_currency' => $this->nullableTrimmed($data['budget_currency'] ?? null),
            'profile_urls' => $profileUrls,
        ], array_values($contacts));
    }

    /**
     * @return list<array{name:string,email:?string,phone:?string,location:?string,sort_order:int}>
     */
    private function contactSnapshots(Lead $lead): array
    {
        return $lead->contacts
            ->map(static fn($contact): array => [
                'name' => (string) $contact->name,
                'email' => $contact->email,
                'phone' => $contact->phone,
                'location' => $contact->location,
                'sort_order' => (int) $contact->sort_order,
            ])
            ->values()
            ->all();
    }

    /**
     * @param  array{name:string,email:?string,phone:?string,location:?string}  $contact
     */
    private function contactAlreadyOnLead(Lead $lead, array $contact): bool
    {
        $email = $contact['email'] !== null ? mb_strtolower($contact['email']) : null;
        $phone = $this->normalizePhoneDigits($contact['phone']);

        if ($email === null && $phone === null) {
            $name = mb_strtolower($contact['name']);

            return mb_strtolower((string) $lead->name) === $name
                || $lead->contacts->contains(fn($existing): bool => mb_strtolower((string) $existing->name) === $name);
        }

        if ($email !== null && $this->emailsEqual($lead->email, $email)) {
            return true;
        }

        if ($phone !== null && $this->normalizePhoneDigits($lead->phone) === $phone) {
            return true;
        }

        return $lead->contacts->contains(function ($existing) use ($email, $phone): bool {
            if ($email !== null && $this->emailsEqual($existing->email, $email)) {
                return true;
            }

            return $phone !== null && $this->normalizePhoneDigits($existing->phone) === $phone;
        });
    }

    /**
     * @return array{matched_on: string, match_type: string}
     */
    private function classifySuggestion(Lead $lead, string $field, string $needle, string $phoneDigits): array
    {
        if ($field === 'email') {
            if ($this->emailsEqual($lead->email, $needle)) {
                return ['matched_on' => 'email', 'match_type' => 'exact'];
            }

            foreach ($lead->contacts as $contact) {
                if ($this->emailsEqual($contact->email, $needle)) {
                    return ['matched_on' => 'contact_email', 'match_type' => 'exact'];
                }
            }

            return ['matched_on' => 'email', 'match_type' => 'partial'];
        }

        if ($field === 'phone') {
            if ($this->normalizePhoneDigits($lead->phone) === $phoneDigits) {
                return ['matched_on' => 'phone', 'match_type' => 'exact'];
            }

            foreach ($lead->contacts as $contact) {
                if ($this->normalizePhoneDigits($contact->phone) === $phoneDigits) {
                    return ['matched_on' => 'contact_phone', 'match_type' => 'exact'];
                }
            }

            return ['matched_on' => 'phone', 'match_type' => 'partial'];
        }

        if ($field === 'name') {
            if (mb_strtolower((string) $lead->name) === $needle) {
                return ['matched_on' => 'name', 'match_type' => 'exact'];
            }

            foreach ($lead->contacts as $contact) {
                if (mb_strtolower((string) $contact->name) === $needle) {
                    return ['matched_on' => 'contact_name', 'match_type' => 'exact'];
                }
            }

            return ['matched_on' => 'name', 'match_type' => 'partial'];
        }

        if ($field === 'company_email') {
            return [
                'matched_on' => 'company_email',
                'match_type' => $this->emailsEqual($lead->company_email, $needle) ? 'exact' : 'partial',
            ];
        }

        return [
            'matched_on' => 'company_name',
            'match_type' => mb_strtolower((string) $lead->company_name) === $needle ? 'exact' : 'partial',
        ];
    }

    private function userCanMergeLead(User $user, Lead $lead, string $role): bool
    {
        if (in_array($role, ['owner', 'admin', 'supervisor'], true)) {
            return true;
        }

        return $role === 'agent' && (int) $lead->created_by_user_id === (int) $user->id;
    }

    private function assertCanMergeLead(User $user, Lead $lead, string $role): void
    {
        if ($this->userCanMergeLead($user, $lead, $role)) {
            return;
        }

        throw ValidationException::withMessages([
            'authorization' => ['You can view this matching lead, but you can only merge leads you are allowed to edit.'],
        ]);
    }

    private function emailsEqual(mixed $existing, string $needle): bool
    {
        if (! is_string($existing) || trim($existing) === '') {
            return false;
        }

        return mb_strtolower(trim($existing)) === mb_strtolower(trim($needle));
    }

    private function isBlankMergeValue(mixed $value): bool
    {
        return $value === null || $value === '' || $value === [];
    }

    private function nullableTrimmed(mixed $value): ?string
    {
        if (! is_string($value) && ! is_numeric($value)) {
            return null;
        }

        $trimmed = trim((string) $value);

        return $trimmed === '' ? null : $trimmed;
    }

    private function escapeLikePrefix(string $value): string
    {
        return str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $value) . '%';
    }

    private function strippedPhoneSql(string $column): string
    {
        return "REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE({$column}, ''), ' ', ''), '-', ''), '(', ''), ')', ''), '+', ''), '.', '')";
    }

    private function normalizePhoneDigits(?string $phone): ?string
    {
        if ($phone === null) {
            return null;
        }

        $digits = preg_replace('/\D+/', '', $phone) ?? '';

        return $digits !== '' ? $digits : null;
    }

    /**
     * Find an existing company lead matching by email (preferred) or phone.
     */
    /**
     * Same-company groups for leads that were just imported: each given lead with a
     * company name is grouped with every other accessible lead whose company matches
     * (see CompanyNameKey). Only groups of two or more leads are returned.
     *
     * @param  array<int, int|string>  $leadIds
     * @return array<int, array<string, mixed>>
     */
    public function companyGroups(User $user, array $leadIds, ?int $companyId = null): array
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $resolvedCompanyId = (int) $context['company']->id;
        $role = (string) $context['role'];
        $this->ensureCanCreateLeads($role);

        $ids = collect($leadIds)->map(static fn($id): int => (int) $id)->filter()->unique()->take(5000)->values();
        if ($ids->isEmpty()) {
            return [];
        }

        $seedQuery = Lead::query()
            ->where('company_id', $resolvedCompanyId)
            ->whereIn('id', $ids->all())
            ->whereNotNull('company_name')
            ->where('company_name', '!=', '');
        if ($role === 'agent') {
            $this->applyAgentLeadScope($seedQuery, (int) $user->id);
        }

        $keys = [];
        foreach ($seedQuery->get(['id', 'company_name']) as $seed) {
            $key = CompanyNameKey::key($seed->company_name);
            if ($key !== null) {
                $keys[$key] = true;
            }
        }
        if ($keys === []) {
            return [];
        }

        // Narrow in SQL by first word, then compare exact keys in PHP.
        $firstWords = array_values(array_unique(array_map(
            static fn(string $key): string => CompanyNameKey::firstWord($key),
            array_keys($keys),
        )));

        $candidates = collect();
        foreach (array_chunk($firstWords, 50) as $chunk) {
            $query = Lead::query()
                ->where('company_id', $resolvedCompanyId)
                ->whereNotNull('company_name')
                ->where(function (Builder $builder) use ($chunk): void {
                    foreach ($chunk as $word) {
                        $builder->orWhereRaw('LOWER(company_name) LIKE ?', ['%' . $word . '%']);
                    }
                });
            if ($role === 'agent') {
                $this->applyAgentLeadScope($query, (int) $user->id);
            }
            $candidates = $candidates->merge(
                $query->with(['contacts:id,lead_id,name,email,phone,position,profile_urls,sort_order'])
                    ->get(['id', 'name', 'email', 'phone', 'company_name', 'status', 'created_at', 'created_by_user_id', 'assigned_to_user_id'])
            );
        }

        $labelNames = LeadLabel::query()->where('company_id', $resolvedCompanyId)->pluck('name', 'slug')->all();
        $newIds = array_flip($ids->all());

        $groups = [];
        foreach ($candidates->unique('id') as $lead) {
            $key = CompanyNameKey::key($lead->company_name);
            if ($key === null || ! isset($keys[$key])) {
                continue;
            }
            $groups[$key][] = $lead;
        }

        $result = [];
        foreach ($groups as $key => $leads) {
            if (count($leads) < 2) {
                continue;
            }

            usort($leads, static fn(Lead $a, Lead $b): int => [$a->created_at?->getTimestamp() ?? 0, $a->id] <=> [$b->created_at?->getTimestamp() ?? 0, $b->id]);

            $spellings = array_count_values(array_map(static fn(Lead $lead): string => trim((string) $lead->company_name), $leads));
            arsort($spellings);

            $result[] = [
                'key' => $key,
                'company_name' => (string) array_key_first($spellings),
                'survivor_id' => (int) $leads[0]->id,
                'can_merge' => $this->canMergeLeads($role, (int) $user->id, $leads),
                'leads' => array_map(static function (Lead $lead) use ($newIds, $labelNames): array {
                    $primary = $lead->contacts->sortBy('sort_order')->first();

                    return [
                        'id' => (int) $lead->id,
                        'name' => (string) $lead->name,
                        'contact_name' => $primary?->name ?? $lead->name,
                        'email' => $primary?->email ?? $lead->email,
                        'company_name' => (string) $lead->company_name,
                        'status' => (string) $lead->status,
                        'status_name' => $labelNames[(string) $lead->status] ?? null,
                        'created_at' => $lead->created_at?->toIso8601String(),
                        'is_new' => isset($newIds[(int) $lead->id]),
                    ];
                }, $leads),
            ];
        }

        usort($result, static fn(array $a, array $b): int => [count($b['leads']), $a['company_name']] <=> [count($a['leads']), $b['company_name']]);

        return array_slice($result, 0, 50);
    }

    /**
     * Merge same-company leads into one company lead. The oldest lead survives, is renamed
     * to the company, and receives every other lead's contacts and history; its own stage,
     * priority, pipeline and assignee are kept and empty fields are filled from the others.
     * The other leads are deleted. Runs in one transaction.
     *
     * @param  array<int, int|string>  $leadIds
     * @return array{lead: Lead, merged_count: int, merged_lead_ids: array<int, int>}
     */
    public function mergeLeadsIntoCompany(User $user, array $leadIds, ?int $companyId = null): array
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $resolvedCompanyId = (int) $context['company']->id;
        $role = (string) $context['role'];
        $this->ensureCanCreateLeads($role);

        $leads = $this->loadLeadsForMerge($resolvedCompanyId, $leadIds);

        $keys = $leads->map(static fn(Lead $lead): ?string => CompanyNameKey::key($lead->company_name))->unique()->values();
        if ($keys->count() !== 1 || $keys->first() === null) {
            throw ValidationException::withMessages(['lead_ids' => ['Only leads with the same company can be merged.']]);
        }

        if (! $this->canMergeLeads($role, (int) $user->id, $leads->all())) {
            throw ValidationException::withMessages([
                'authorization' => ['You can only merge leads you created or are assigned to. Ask a manager to merge these.'],
            ]);
        }

        /** @var Lead $survivor */
        $survivor = $leads->first();
        $others = $leads->slice(1)->values();
        $otherIds = $others->pluck('id')->map(static fn($id): int => (int) $id)->all();
        $companyName = $this->preferredCompanySpelling($leads->all());

        $this->mergeLeadsInto(
            survivor: $survivor,
            others: $others,
            user: $user,
            companyId: $resolvedCompanyId,
            survivorUpdates: ['name' => $companyName, 'company_name' => $companyName],
            auditTitle: 'Merged ' . count($otherIds) . ' ' . (count($otherIds) === 1 ? 'lead' : 'leads') . ' into this company lead',
        );

        $survivor = $survivor->fresh();

        $this->notifyLeadRecipients(
            lead: $survivor,
            actor: $user,
            type: 'crm.lead_updated',
            title: 'CRM leads merged',
            message: "Leads at '{$companyName}' were merged into one company lead.",
            priority: NotificationPriority::NORMAL->value,
        );

        return [
            'lead' => $this->findForUser($user, $survivor, $resolvedCompanyId),
            'merged_count' => count($otherIds),
            'merged_lead_ids' => $otherIds,
        ];
    }

    /**
     * @param  array<int, Lead>  $leads
     */
    /**
     * Move every other lead into the survivor in one transaction: contacts (deduped by
     * email/phone), notes, activities, emails, meetings, field stops and map locations;
     * fill the survivor's blank fields; keep a conversion; log an audit activity; then
     * soft-delete the others. Shared by company merge and duplicate merge.
     *
     * @param  Collection<int, Lead>  $others
     * @param  array<string, mixed>  $survivorUpdates
     */
    private function mergeLeadsInto(
        Lead $survivor,
        Collection $others,
        User $user,
        int $companyId,
        array $survivorUpdates,
        string $auditTitle,
    ): void {
        $otherIds = $others->pluck('id')->map(static fn($id): int => (int) $id)->all();

        DB::transaction(function () use ($survivor, $others, $otherIds, $survivorUpdates, $auditTitle, $user, $companyId): void {
            // 1. Contacts: survivor's first, then each other lead's, skipping repeats by email/phone.
            $contacts = $this->contactsForMerge($survivor);
            $seenEmails = [];
            $seenPhones = [];
            foreach ($contacts as $contact) {
                $this->rememberContactIdentity($contact, $seenEmails, $seenPhones);
            }
            foreach ($others as $other) {
                foreach ($this->contactsForMerge($other) as $contact) {
                    if ($this->contactAlreadySeen($contact, $seenEmails, $seenPhones)) {
                        continue;
                    }
                    $this->rememberContactIdentity($contact, $seenEmails, $seenPhones);
                    $contacts[] = $contact;
                }
            }

            DB::table('lead_contacts')->whereIn('lead_id', array_merge([(int) $survivor->id], $otherIds))->delete();
            $now = now();
            foreach (array_values($contacts) as $position => $contact) {
                DB::table('lead_contacts')->insert([
                    'lead_id' => (int) $survivor->id,
                    'name' => $contact['name'],
                    'email' => $contact['email'],
                    'phone' => $contact['phone'],
                    'location' => $contact['location'],
                    'position' => $contact['position'],
                    'profile_urls' => $contact['profile_urls'] !== null ? json_encode($contact['profile_urls']) : null,
                    'sort_order' => $position,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }

            // 2. History moves to the survivor.
            foreach (['lead_notes', 'lead_activities', 'crm_email_threads', 'crm_email_messages', 'crm_email_activity_logs', 'meeting_attendees', 'field_stops'] as $table) {
                DB::table($table)->whereIn('lead_id', $otherIds)->update(['lead_id' => (int) $survivor->id]);
            }

            $meetingIds = DB::table('meeting_leads')->whereIn('lead_id', $otherIds)->pluck('meeting_id')->unique()->all();
            foreach ($meetingIds as $meetingId) {
                DB::table('meeting_leads')->insertOrIgnore([
                    'meeting_id' => (int) $meetingId,
                    'lead_id' => (int) $survivor->id,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
            DB::table('meeting_leads')->whereIn('lead_id', $otherIds)->delete();

            // 3. Map locations stay linked to the CRM through the survivor.
            DB::table('company_locations')->whereIn('crm_lead_id', $otherIds)->update(['crm_lead_id' => (int) $survivor->id]);
            $carriedLocationId = $survivor->company_location_id === null
                ? $others->first(static fn(Lead $lead): bool => $lead->company_location_id !== null)?->company_location_id
                : null;
            if ($carriedLocationId !== null) {
                DB::table('leads')->whereIn('id', $otherIds)->update(['company_location_id' => null]);
            }

            // 4. Survivor fields: caller's updates (e.g. company name); blanks filled from the others; stage/owner kept.
            $updates = $survivorUpdates;
            foreach (['email', 'phone', 'location', 'company_email', 'website', 'position', 'industry', 'profile_urls', 'next_action', 'budget_amount', 'budget_currency', 'last_interaction', 'last_interaction_at'] as $field) {
                if ($this->isBlankLeadValue($survivor->{$field})) {
                    $filler = $others->first(fn(Lead $lead): bool => ! $this->isBlankLeadValue($lead->{$field}));
                    if ($filler !== null) {
                        $updates[$field] = $filler->{$field};
                    }
                }
            }
            if ($survivor->assigned_to_user_id === null) {
                $assignee = $others->first(static fn(Lead $lead): bool => $lead->assigned_to_user_id !== null);
                if ($assignee !== null) {
                    $updates['assigned_to_user_id'] = $assignee->assigned_to_user_id;
                }
            }
            $customFields = is_array($survivor->custom_fields) ? $survivor->custom_fields : [];
            foreach ($others as $other) {
                foreach ((is_array($other->custom_fields) ? $other->custom_fields : []) as $key => $value) {
                    if (! array_key_exists($key, $customFields) || $this->isBlankLeadValue($customFields[$key])) {
                        if (! $this->isBlankLeadValue($value)) {
                            $customFields[$key] = $value;
                        }
                    }
                }
            }
            $updates['custom_fields'] = $customFields;
            if ($carriedLocationId !== null) {
                $updates['company_location_id'] = $carriedLocationId;
            }

            $converted = $others->pluck('converted_at')->filter()->sort()->first();
            $survivor->update($updates);
            if ($survivor->fresh()->converted_at === null && $converted !== null) {
                // The observer only stamps on stage changes; keep a merged lead's conversion.
                DB::table('leads')->where('id', $survivor->id)->update(['converted_at' => $converted]);
            }

            // 5. Audit trail on the survivor.
            LeadActivity::create([
                'lead_id' => (int) $survivor->id,
                'company_id' => $companyId,
                'created_by_user_id' => (int) $user->id,
                'type' => 'merge',
                'title' => $auditTitle,
                'description' => 'Merged: ' . $others->pluck('name')->implode(', '),
                'happened_at' => now(),
                'meta' => ['merged_lead_ids' => $otherIds],
            ]);

            // 6. Remove the merged leads (observer refreshes dashboard caches).
            foreach ($others as $other) {
                $other->delete();
            }
        });
    }

    /**
     * Load the leads to merge, oldest first, all in this company.
     *
     * @param  array<int, int|string>  $leadIds
     * @return \Illuminate\Database\Eloquent\Collection<int, Lead>
     */
    private function loadLeadsForMerge(int $companyId, array $leadIds): \Illuminate\Database\Eloquent\Collection
    {
        $ids = collect($leadIds)->map(static fn($id): int => (int) $id)->filter()->unique()->values();
        if ($ids->count() < 2) {
            throw ValidationException::withMessages(['lead_ids' => ['Pick at least two leads to merge.']]);
        }

        $leads = Lead::query()
            ->where('company_id', $companyId)
            ->whereIn('id', $ids->all())
            ->with('contacts')
            ->orderBy('created_at')
            ->orderBy('id')
            ->get();

        if ($leads->count() !== $ids->count()) {
            throw ValidationException::withMessages(['lead_ids' => ['Some of these leads no longer exist or are outside your company.']]);
        }

        return $leads;
    }

    /**
     * Groups of leads that look like the same person: same email (any case) or same phone
     * (digits only, 7+ digits), on the lead or on any of its contacts. Leads linked through
     * a chain (A~B by email, B~C by phone) form one group. Oldest lead first in each group.
     *
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    public function duplicateGroups(User $user, array $filters = [], int $page = 1, int $perPage = 10): array
    {
        $context = $this->companyContextService->resolve($user, $filters['company_id'] ?? null);
        $companyId = (int) $context['company']->id;
        $role = (string) $context['role'];
        $this->ensureDefaultCrmSetup($companyId);

        $query = Lead::query()
            ->where('company_id', $companyId)
            ->with(['contacts:id,lead_id,email,phone', 'creator:id,name']);
        if ($role === 'agent') {
            $this->applyAgentLeadScope($query, (int) $user->id);
        }
        if (! empty($filters['pipeline_id'])) {
            $query->where('pipeline_id', (int) $filters['pipeline_id']);
        }

        $leads = $query->get([
            'id', 'name', 'email', 'phone', 'company_name', 'status', 'pipeline_id',
            'created_at', 'updated_at', 'created_by_user_id', 'assigned_to_user_id',
        ])->keyBy('id');

        $groups = $this->groupDuplicateLeads($leads);
        $labelNames = LeadLabel::query()->where('company_id', $companyId)->pluck('name', 'slug')->all();

        $leadCounts = [];
        foreach ($groups as $group) {
            foreach ($group['ids'] as $id) {
                $leadCounts[$id] = count($group['ids']) - 1;
            }
        }

        $perPage = max(1, min($perPage, 50));
        $totalGroups = count($groups);
        $lastPage = max(1, (int) ceil($totalGroups / $perPage));
        $page = max(1, min($page, $lastPage));

        $pageGroups = array_map(function (array $group) use ($leads, $labelNames, $role, $user): array {
            $groupLeads = array_map(static fn(int $id): Lead => $leads[$id], $group['ids']);

            return [
                'key' => $group['key'],
                'match' => $group['match'],
                'can_merge' => $this->canMergeLeads($role, (int) $user->id, $groupLeads),
                'leads' => array_map(static function (Lead $lead) use ($group, $labelNames): array {
                    return [
                        'id' => (int) $lead->id,
                        'name' => (string) $lead->name,
                        'email' => $lead->email,
                        'phone' => $lead->phone,
                        'company_name' => $lead->company_name,
                        'status' => (string) $lead->status,
                        'status_name' => $labelNames[(string) $lead->status] ?? null,
                        'created_at' => $lead->created_at?->toIso8601String(),
                        'created_by' => $lead->creator?->name,
                        'is_oldest' => (int) $lead->id === $group['ids'][0],
                        'matched_on' => $group['matched_on'][(int) $lead->id] ?? [],
                    ];
                }, $groupLeads),
            ];
        }, array_slice($groups, ($page - 1) * $perPage, $perPage));

        return [
            'groups' => $pageGroups,
            'total_groups' => $totalGroups,
            'total_leads' => count($leadCounts),
            'page' => $page,
            'last_page' => $lastPage,
            'per_page' => $perPage,
            'lead_counts' => (object) $leadCounts,
        ];
    }

    /**
     * Merge a duplicate group into its oldest lead, which keeps its own name. The leads must
     * all be linked by the duplicate rule (same email or phone, directly or through a chain).
     *
     * @param  array<int, int|string>  $leadIds
     * @return array{lead: Lead, merged_count: int, merged_lead_ids: array<int, int>}
     */
    public function mergeDuplicateLeads(User $user, array $leadIds, ?int $companyId = null): array
    {
        $context = $this->companyContextService->resolve($user, $companyId);
        $resolvedCompanyId = (int) $context['company']->id;
        $role = (string) $context['role'];
        $this->ensureCanCreateLeads($role);

        $leads = $this->loadLeadsForMerge($resolvedCompanyId, $leadIds);

        $groups = $this->groupDuplicateLeads($leads->keyBy('id'));
        if (count($groups) !== 1 || count($groups[0]['ids']) !== $leads->count()) {
            throw ValidationException::withMessages(['lead_ids' => ["These leads aren't duplicates of each other (no shared email or phone)."]]);
        }

        if (! $this->canMergeLeads($role, (int) $user->id, $leads->all())) {
            throw ValidationException::withMessages([
                'authorization' => ['You can only merge leads you created or are assigned to. Ask a manager to merge these.'],
            ]);
        }

        /** @var Lead $survivor */
        $survivor = $leads->first();
        $others = $leads->slice(1)->values();
        $otherIds = $others->pluck('id')->map(static fn($id): int => (int) $id)->all();

        $this->mergeLeadsInto(
            survivor: $survivor,
            others: $others,
            user: $user,
            companyId: $resolvedCompanyId,
            survivorUpdates: [],
            auditTitle: 'Merged ' . count($otherIds) . ' duplicate ' . (count($otherIds) === 1 ? 'lead' : 'leads') . ' into this lead',
        );

        $survivor = $survivor->fresh();

        $this->notifyLeadRecipients(
            lead: $survivor,
            actor: $user,
            type: 'crm.lead_updated',
            title: 'Duplicate leads merged',
            message: "Duplicates of '{$survivor->name}' were merged into one lead.",
            priority: NotificationPriority::NORMAL->value,
        );

        return [
            'lead' => $this->findForUser($user, $survivor, $resolvedCompanyId),
            'merged_count' => count($otherIds),
            'merged_lead_ids' => $otherIds,
        ];
    }

    /**
     * Union-find over shared email/phone keys. Returns groups of 2+ leads, oldest first in
     * each group, groups ordered by most recent activity.
     *
     * @param  Collection<int, Lead>  $leads  keyed by id
     * @return list<array{key: string, ids: list<int>, match: array{type: string, value: string}, matched_on: array<int, list<string>>}>
     */
    private function groupDuplicateLeads(Collection $leads): array
    {
        $parent = [];
        $find = function (int $id) use (&$parent, &$find): int {
            if ($parent[$id] === $id) {
                return $id;
            }
            $parent[$id] = $find($parent[$id]);

            return $parent[$id];
        };

        $keyOwner = [];
        $keyLeads = [];
        $keyDisplay = [];
        foreach ($leads as $lead) {
            $id = (int) $lead->id;
            $parent[$id] = $id;
        }

        foreach ($leads as $lead) {
            $id = (int) $lead->id;
            foreach ($this->duplicateKeysForLead($lead) as $key => $display) {
                $keyDisplay[$key] ??= $display;
                $keyLeads[$key][$id] = true;
                if (isset($keyOwner[$key])) {
                    $a = $find($id);
                    $b = $find($keyOwner[$key]);
                    if ($a !== $b) {
                        $parent[$a] = $b;
                    }
                } else {
                    $keyOwner[$key] = $id;
                }
            }
        }

        $members = [];
        foreach ($leads as $lead) {
            $members[$find((int) $lead->id)][] = (int) $lead->id;
        }

        $groups = [];
        foreach ($members as $ids) {
            if (count($ids) < 2) {
                continue;
            }

            usort($ids, static function (int $a, int $b) use ($leads): int {
                return [$leads[$a]->created_at?->getTimestamp() ?? 0, $a] <=> [$leads[$b]->created_at?->getTimestamp() ?? 0, $b];
            });

            // Keys shared by 2+ leads of this group; the most shared one names the group.
            $shared = [];
            foreach ($keyLeads as $key => $holders) {
                $inGroup = array_values(array_intersect($ids, array_keys($holders)));
                if (count($inGroup) >= 2) {
                    $shared[$key] = $inGroup;
                }
            }
            uksort($shared, static fn(string $a, string $b): int => [count($shared[$b]), $a] <=> [count($shared[$a]), $b]);
            $mainKey = (string) array_key_first($shared);

            $matchedOn = [];
            foreach ($shared as $key => $holders) {
                foreach ($holders as $holder) {
                    $matchedOn[$holder][] = str_starts_with($key, 'email:') ? 'email' : 'phone';
                }
            }
            foreach ($matchedOn as $holder => $types) {
                $matchedOn[$holder] = array_values(array_unique($types));
            }

            $latest = max(array_map(static fn(int $id): int => $leads[$id]->updated_at?->getTimestamp() ?? 0, $ids));

            $groups[] = [
                'key' => $mainKey,
                'ids' => $ids,
                'match' => [
                    'type' => str_starts_with($mainKey, 'email:') ? 'email' : 'phone',
                    'value' => (string) ($keyDisplay[$mainKey] ?? ''),
                ],
                'matched_on' => $matchedOn,
                '_latest' => $latest,
            ];
        }

        usort($groups, static fn(array $a, array $b): int => [$b['_latest'], $b['ids'][0]] <=> [$a['_latest'], $a['ids'][0]]);

        return array_map(static function (array $group): array {
            unset($group['_latest']);

            return $group;
        }, $groups);
    }

    /**
     * Comparison keys for one lead => how to show them: "email:ada@acme.com" => "ada@acme.com",
     * "phone:2348012345678" => "+234 801 234 5678" (as first typed).
     *
     * @return array<string, string>
     */
    private function duplicateKeysForLead(Lead $lead): array
    {
        $keys = [];
        $emails = [$lead->email];
        $phones = [$lead->phone];
        foreach ($lead->contacts ?? [] as $contact) {
            $emails[] = $contact->email;
            $phones[] = $contact->phone;
        }

        foreach ($emails as $email) {
            $normalized = Str::lower(trim((string) $email));
            if ($normalized !== '') {
                $keys['email:' . $normalized] ??= trim((string) $email);
            }
        }

        foreach ($phones as $phone) {
            $digits = $this->normalizePhoneDigits($phone !== null ? (string) $phone : null);
            if ($digits !== null && strlen($digits) >= 7) {
                $keys['phone:' . $digits] ??= trim((string) $phone);
            }
        }

        return $keys;
    }

    private function canMergeLeads(string $role, int $userId, array $leads): bool
    {
        if (in_array($role, ['owner', 'admin', 'supervisor'], true)) {
            return true;
        }

        if ($role !== 'agent') {
            return false;
        }

        foreach ($leads as $lead) {
            if ((int) $lead->created_by_user_id !== $userId && (int) ($lead->assigned_to_user_id ?? 0) !== $userId) {
                return false;
            }
        }

        return true;
    }

    /**
     * @param  array<int, Lead>  $leads
     */
    private function preferredCompanySpelling(array $leads): string
    {
        $spellings = [];
        foreach ($leads as $lead) {
            $name = trim((string) $lead->company_name);
            if ($name !== '') {
                $spellings[$name] = ($spellings[$name] ?? 0) + 1;
            }
        }
        // Most common spelling; ties go to the oldest lead's spelling (first seen).
        $best = null;
        foreach ($spellings as $name => $count) {
            if ($best === null || $count > $spellings[$best]) {
                $best = $name;
            }
        }

        return (string) $best;
    }

    /**
     * The lead's contacts as plain rows; a lead without contact rows contributes its own fields.
     *
     * @return array<int, array{name:string,email:?string,phone:?string,location:?string,position:?string,profile_urls:?array}>
     */
    private function contactsForMerge(Lead $lead): array
    {
        $rows = $lead->contacts->sortBy('sort_order')->values()->map(static fn($contact): array => [
            'name' => (string) $contact->name,
            'email' => $contact->email,
            'phone' => $contact->phone,
            'location' => $contact->location,
            'position' => $contact->position ?? null,
            'profile_urls' => is_array($contact->profile_urls ?? null) ? $contact->profile_urls : null,
        ])->all();

        if ($rows !== []) {
            return $rows;
        }

        return [[
            'name' => (string) $lead->name,
            'email' => $lead->email,
            'phone' => $lead->phone,
            'location' => $lead->location,
            'position' => $lead->position,
            'profile_urls' => is_array($lead->profile_urls) ? $lead->profile_urls : null,
        ]];
    }

    /**
     * @param  array<string, mixed>  $contact
     * @param  array<string, bool>  $emails
     * @param  array<string, bool>  $phones
     */
    private function rememberContactIdentity(array $contact, array &$emails, array &$phones): void
    {
        $email = Str::lower(trim((string) ($contact['email'] ?? '')));
        if ($email !== '') {
            $emails[$email] = true;
        }
        $phone = $this->normalizePhoneDigits($contact['phone'] ?? null);
        if ($phone !== null) {
            $phones[$phone] = true;
        }
    }

    /**
     * @param  array<string, mixed>  $contact
     * @param  array<string, bool>  $emails
     * @param  array<string, bool>  $phones
     */
    private function contactAlreadySeen(array $contact, array $emails, array $phones): bool
    {
        $email = Str::lower(trim((string) ($contact['email'] ?? '')));
        if ($email !== '' && isset($emails[$email])) {
            return true;
        }
        $phone = $this->normalizePhoneDigits($contact['phone'] ?? null);

        return $phone !== null && isset($phones[$phone]);
    }

    private function isBlankLeadValue(mixed $value): bool
    {
        return $value === null || $value === '' || $value === [];
    }

    private function resolveDuplicateLead(int $companyId, ?string $email, ?string $phone): ?Lead
    {
        $normalizedEmail = $email !== null ? Str::lower(trim($email)) : null;

        if ($normalizedEmail !== null && $normalizedEmail !== '') {
            $match = Lead::query()
                ->where('company_id', $companyId)
                ->where(function (Builder $query) use ($normalizedEmail): void {
                    $query->whereRaw('LOWER(leads.email) = ?', [$normalizedEmail])
                        ->orWhereHas('contacts', fn(Builder $contactQuery) => $contactQuery
                            ->whereRaw('LOWER(lead_contacts.email) = ?', [$normalizedEmail]));
                })
                ->orderBy('id')
                ->first();

            if ($match !== null) {
                return $match;
            }
        }

        $phoneDigits = $this->normalizePhoneDigits($phone);
        if ($phoneDigits === null) {
            return null;
        }

        $strippedLeadPhoneSql = "REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(leads.phone, ''), ' ', ''), '-', ''), '(', ''), ')', ''), '+', ''), '.', '')";
        $strippedContactPhoneSql = "REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(lead_contacts.phone, ''), ' ', ''), '-', ''), '(', ''), ')', ''), '+', ''), '.', '')";

        return Lead::query()
            ->where('company_id', $companyId)
            ->where(function (Builder $query) use ($strippedLeadPhoneSql, $strippedContactPhoneSql, $phoneDigits): void {
                $query->whereRaw("$strippedLeadPhoneSql = ?", [$phoneDigits])
                    ->orWhereHas('contacts', fn(Builder $contactQuery) => $contactQuery
                        ->whereRaw("$strippedContactPhoneSql = ?", [$phoneDigits]));
            })
            ->orderBy('id')
            ->first();
    }

    /**
     * Build the update payload for a duplicate match: only fields the import row
     * actually provided are applied, so existing values are never wiped by blanks.
     *
     * @param  array<string, mixed>  $row
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function buildDuplicateUpdatePayload(
        Lead $existing,
        array $row,
        array $normalized,
        int $targetPipelineId,
    ): array {
        // "Target Pipeline" applies to both newly created and updated rows.
        $update = ['pipeline_id' => $targetPipelineId];
        // Cells can arrive as lists (profile_urls): casting an array to string threw
        // "Array to string conversion" and failed every row that matched a lead.
        $provided = static function (string $key) use ($row): bool {
            $value = $row[$key] ?? null;
            if (is_array($value)) {
                return array_filter($value, static fn($v): bool => is_scalar($v) && trim((string) $v) !== '') !== [];
            }

            return is_scalar($value) && trim((string) $value) !== '';
        };

        foreach (['name', 'email', 'phone', 'location', 'company_name', 'company_email', 'website', 'position', 'industry', 'source'] as $field) {
            if ($provided($field) && $normalized[$field] !== null) {
                $update[$field] = $normalized[$field];
            }
        }

        if ($provided('profile_urls')) {
            if (! empty($normalized['profile_urls'])) {
                $update['profile_urls'] = $normalized['profile_urls'];
            }
        }

        if ($provided('status')) {
            $update['status'] = $normalized['status'];
        }

        if ($provided('priority')) {
            $update['priority'] = $normalized['priority'];
        }

        if ($provided('budget_amount') && $normalized['budget_amount'] !== null) {
            $update['budget_amount'] = $normalized['budget_amount'];
            $update['budget_currency'] = $normalized['budget_currency'] ?? $existing->budget_currency;
        }

        if (! empty($normalized['custom_fields']) && is_array($normalized['custom_fields'])) {
            $existingValues = is_array($existing->custom_fields) ? $existing->custom_fields : [];
            $update['custom_fields'] = array_replace($existingValues, $normalized['custom_fields']);
        }

        return $update;
    }

    /**
     * @param  array<string, mixed>  $filters
     */
    private function streamLeadsCsvExport(int $companyId, User $user, string $role, array $filters): void
    {
        $out = fopen('php://output', 'wb');
        if (! is_resource($out)) {
            return;
        }

        $exportFields = $this->visibleExportFields($companyId);
        fwrite($out, "\xEF\xBB\xBF");
        fputcsv($out, $this->exportHeaders($exportFields));

        $this->streamLeadExportRows($companyId, $user, $role, $filters, $exportFields, static function (array $row) use ($out): void {
            fputcsv($out, $row);
        });

        fclose($out);
    }

    /**
     * @param  array<string, mixed>  $filters
     */
    /**
     * Writes the XLSX export to a temp file and returns its path (caller deletes it).
     */
    private function buildLeadsXlsxFile(int $companyId, User $user, string $role, array $filters): string
    {
        if (! extension_loaded('zip') || ! class_exists(\ZipArchive::class)) {
            Log::error('CRM leads XLSX export failed: zip extension missing.', [
                'company_id' => $companyId,
                'actor_user_id' => (int) $user->id,
            ]);

            throw ValidationException::withMessages([
                'export' => ['XLSX export is unavailable because the server zip extension is not enabled.'],
            ]);
        }

        $exportDir = storage_path('app/exports');
        if (! is_dir($exportDir)) {
            @mkdir($exportDir, 0775, true);
        }

        if (! is_dir($exportDir) || ! is_writable($exportDir)) {
            throw ValidationException::withMessages([
                'export' => ['XLSX export failed because the export temp directory is not writable.'],
            ]);
        }

        $tmpFile = tempnam($exportDir, 'crm-leads-export-');
        if ($tmpFile === false) {
            throw ValidationException::withMessages([
                'export' => ['Unable to prepare export file. Please try again.'],
            ]);
        }

        $writer = null;

        try {
            $writer = new XlsxWriter;
            $writer->openToFile($tmpFile);
            $writer->setCreator('Factory23 CRM');

            $sheet = $writer->getCurrentSheet();
            $sheet->setName('Leads Export');

            $exportFields = $this->visibleExportFields($companyId);
            $headers = $this->exportHeaders($exportFields);
            $headerStyle = (new Style)->setFontBold();
            $columnStyles = [];
            foreach (array_keys($headers) as $index) {
                $columnStyles[$index] = $headerStyle;
            }

            $writer->addRow(Row::fromValuesWithStyles($headers, null, $columnStyles));

            $this->streamLeadExportRows($companyId, $user, $role, $filters, $exportFields, static function (array $row) use ($writer): void {
                $writer->addRow(Row::fromValues($row));
            });

            $writer->close();
            $writer = null;

            return $tmpFile;
        } catch (\Throwable $exception) {
            Log::error('CRM leads XLSX export failed.', [
                'company_id' => $companyId,
                'actor_user_id' => (int) $user->id,
                'exception_class' => $exception::class,
                'exception_message' => $exception->getMessage(),
            ]);

            if ($writer instanceof XlsxWriter) {
                try {
                    $writer->close();
                } catch (\Throwable) {
                    // ignore close failures during cleanup
                }
            }
            if (is_file($tmpFile)) {
                @unlink($tmpFile);
            }

            throw ValidationException::withMessages([
                'export' => ['Unable to generate the Excel export file.'],
            ]);
        }
    }

    /**
     * @param  array<string, mixed>  $filters
     * @param  Collection<int, LeadFieldDefinition>  $exportFields
     * @param  callable(array<int, mixed>): void  $emit
     */
    private function streamLeadExportRows(int $companyId, User $user, string $role, array $filters, Collection $exportFields, callable $emit): void
    {
        $labelNames = LeadLabel::query()
            ->where('company_id', $companyId)
            ->pluck('name', 'slug')
            ->all();

        $query = Lead::query()
            ->where('company_id', $companyId)
            ->with(['pipeline:id,name', 'assignee:id,name,email', 'creator:id,name,email']);

        $this->applyLeadListFilters($query, $user, $role, $filters);

        if (! empty($filters['lead_ids'])) {
            $leadIds = array_map(static fn($id): int => (int) $id, (array) $filters['lead_ids']);
            $query->whereIn('id', $leadIds);
        }

        $query->orderBy('id')->chunkById(250, function (Collection $leads) use ($labelNames, $emit, $exportFields): void {
            foreach ($leads as $lead) {
                $storedCustomFields = is_array($lead->custom_fields) ? $lead->custom_fields : [];
                $row = [
                    (string) $lead->id,
                    (string) $lead->name,
                    (string) ($lead->email ?? ''),
                    (string) ($lead->phone ?? ''),
                    (string) ($lead->location ?? ''),
                    (string) ($lead->company_name ?? ''),
                    (string) ($lead->company_email ?? ''),
                    (string) ($lead->website ?? ''),
                    (string) ($lead->position ?? ''),
                    (string) ($lead->industry ?? ''),
                    implode(', ', is_array($lead->profile_urls) ? $lead->profile_urls : []),
                    (string) ($lead->source ?? ''),
                    (string) ($labelNames[$lead->status] ?? $lead->status ?? ''),
                    (string) ($lead->priority?->value ?? ''),
                    $lead->budget_amount !== null ? (string) $lead->budget_amount : '',
                    (string) ($lead->budget_currency ?? ''),
                    (string) ($lead->pipeline?->name ?? ''),
                    (string) ($lead->assignee?->name ?? $lead->assignee?->email ?? ''),
                    (string) ($lead->creator?->name ?? $lead->creator?->email ?? ''),
                    $lead->created_at?->toIso8601String() ?? '',
                    $lead->updated_at?->toIso8601String() ?? '',
                ];

                foreach ($exportFields as $field) {
                    $row[] = LeadCustomFieldValues::exportValue($field, $storedCustomFields[$field->key] ?? null);
                }

                $emit($row);
            }
        });
    }

    /**
     * @return Collection<int, LeadFieldDefinition>
     */
    private function visibleExportFields(int $companyId): Collection
    {
        return LeadCustomFieldValues::visibleDefinitions($companyId)->values();
    }

    /**
     * @param  Collection<int, LeadFieldDefinition>  $exportFields
     * @return list<string>
     */
    private function exportHeaders(Collection $exportFields): array
    {
        return array_merge(
            self::LEAD_EXPORT_HEADERS,
            $exportFields->map(static fn(LeadFieldDefinition $field): string => $field->label)->all(),
        );
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $existing
     * @return array<string, mixed>|null
     */
    private function resolvedCustomFields(int $companyId, array $data, array $existing, string $defaultMode): ?array
    {
        if ($defaultMode === 'update' && ! array_key_exists('custom_fields', $data)) {
            return null;
        }

        $mode = (string) ($data['custom_fields_mode'] ?? $defaultMode);
        if (! in_array($mode, ['create', 'update', 'import'], true)) {
            $mode = $defaultMode;
        }

        $input = is_array($data['custom_fields'] ?? null) ? $data['custom_fields'] : [];

        return LeadCustomFieldValues::normalize(
            LeadCustomFieldValues::visibleDefinitions($companyId),
            $input,
            $existing,
            $mode,
        );
    }

    /**
     * @param  array<string, string>  $labelLookup
     * @param  Collection<string, LeadFieldDefinition>  $fieldDefinitions
     * @return array{normalized:array<string,mixed>,errors:array<int,string>}
     */
    private function validateImportRow(
        array $labelLookup,
        Collection $fieldDefinitions,
        mixed $row,
        int $rowIndex,
        string $defaultStatusSlug = 'newly_lead',
    ): array {
        if (! is_array($row)) {
            return [
                'normalized' => [],
                'errors' => ['Row must be an object-like payload.'],
                'field_errors' => [],
            ];
        }

        $name = trim((string) ($row['name'] ?? ''));
        $email = trim((string) ($row['email'] ?? ''));
        $phone = trim((string) ($row['phone'] ?? ''));
        $location = trim((string) ($row['location'] ?? ''));
        $companyName = trim((string) ($row['company_name'] ?? ''));
        $websiteRaw = trim((string) ($row['website'] ?? ''));
        $position = trim((string) ($row['position'] ?? ''));
        $companyEmail = trim((string) ($row['company_email'] ?? ''));
        $industry = trim((string) ($row['industry'] ?? ''));
        $profileUrlsRaw = $row['profile_urls'] ?? null;
        $source = trim((string) ($row['source'] ?? ''));
        $statusRaw = trim((string) ($row['status'] ?? ''));
        $status = $statusRaw !== '' ? $statusRaw : $defaultStatusSlug;
        $priority = strtolower(trim((string) ($row['priority'] ?? 'medium')));
        $budgetAmountRaw = trim((string) ($row['budget_amount'] ?? ''));
        $budgetCurrency = strtoupper(trim((string) ($row['budget_currency'] ?? '')));

        $errors = [];
        // Same messages keyed by the import field, so the retry form can point at the input.
        $fieldErrors = [];
        $fail = static function (string $field, string $message) use (&$errors, &$fieldErrors): void {
            $errors[] = $message;
            $fieldErrors[$field] ??= $message;
        };

        // A company-only row (no contact name) is named after the company.
        if ($name === '' && $companyName !== '') {
            $name = $companyName;
        }

        if ($name === '') {
            $fail('name', 'Name or company name is required.');
        }

        if ($email !== '' && ! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $fail('email', "Email '{$email}' is not a valid email address.");
        }

        if ($companyEmail !== '' && ! filter_var($companyEmail, FILTER_VALIDATE_EMAIL)) {
            $fail('company_email', "Company email '{$companyEmail}' is not a valid email address.");
        }

        // Same limits as the database columns, so a long cell is a row error
        // instead of a SQL failure that aborts the import halfway.
        foreach (
            [
                'name' => ['Name', $name, 255],
                'email' => ['Email', $email, 255],
                'phone' => ['Phone', $phone, 40],
                'location' => ['Location', $location, 255],
                'company_name' => ['Company name', $companyName, 255],
                'company_email' => ['Company email', $companyEmail, 255],
                'website' => ['Website', $websiteRaw, 255],
                'position' => ['Position', $position, 120],
                'industry' => ['Industry', $industry, 120],
                'source' => ['Source', $source, 120],
            ] as $field => [$label, $value, $max]
        ) {
            if (mb_strlen($value) > $max) {
                $fail($field, "{$label} must be {$max} characters or fewer (it has " . mb_strlen($value) . ').');
            }
        }

        // The normalizer drops values it can't parse; report them instead of losing them silently.
        $website = $websiteRaw !== '' ? LeadFieldNormalizer::normalizeWebsite($websiteRaw) : null;
        if ($websiteRaw !== '' && ($website === null || ! LeadFieldNormalizer::isValidWebsite($website))) {
            $fail('website', "Website '{$websiteRaw}' is not a valid web address (e.g. https://acme.com).");
        }

        $profileUrls = LeadFieldNormalizer::normalizeProfileUrls($profileUrlsRaw);
        $rawProfileEntries = is_string($profileUrlsRaw)
            ? array_map('trim', explode(',', $profileUrlsRaw))
            : (is_array($profileUrlsRaw) ? array_map(static fn($v): string => trim((string) $v), $profileUrlsRaw) : []);
        $invalidProfileUrls = array_merge(
            array_values(array_filter(
                $rawProfileEntries,
                static fn(string $entry): bool => $entry !== '' && LeadFieldNormalizer::normalizeWebsite($entry) === null,
            )),
            LeadFieldNormalizer::invalidProfileUrls($profileUrls),
        );
        if ($invalidProfileUrls !== []) {
            $fail('profile_urls', 'Profile URLs contain invalid entries: ' . implode(', ', $invalidProfileUrls) . '. Separate several links with commas.');
        }

        if (! in_array($priority, ['low', 'medium', 'high', 'urgent'], true)) {
            $fail('priority', "Priority '{$priority}' is not valid. Choose low, medium, high or urgent.");
        }

        $budgetAmount = null;
        if ($budgetAmountRaw !== '') {
            if (! is_numeric(str_replace(',', '', $budgetAmountRaw))) {
                $fail('budget_amount', "Budget amount '{$budgetAmountRaw}' must be a number (e.g. 5000).");
            } else {
                $budgetAmount = (float) str_replace(',', '', $budgetAmountRaw);
                if ($budgetAmount < 0) {
                    $fail('budget_amount', 'Budget amount must be zero or greater.');
                }
            }
        }

        if ($budgetCurrency !== '' && ! preg_match('/^[A-Z]{3}$/', $budgetCurrency)) {
            $fail('budget_currency', "Budget currency '{$budgetCurrency}' must be a 3-letter code such as USD or NGN.");
        }

        $resolvedStatus = $this->resolveLabelSlug($labelLookup, $status);
        if ($resolvedStatus === null) {
            $suggestion = $this->suggestClosestLabel($labelLookup, $status);
            $fail('status', $suggestion !== null
                ? "Status '{$status}' is not one of your stages. Did you mean '{$suggestion}'?"
                : "Status '{$status}' is not one of your stages. Pick a stage from the list.");
        }

        $customFields = [];
        if (array_key_exists('custom_fields', $row)) {
            if (! is_array($row['custom_fields'])) {
                $fail('custom_fields', 'Custom fields must be an object.');
            } else {
                try {
                    $customFields = LeadCustomFieldValues::normalize($fieldDefinitions, $row['custom_fields'], [], 'import');
                } catch (ValidationException $exception) {
                    foreach ($exception->errors() as $key => $messages) {
                        $field = str_starts_with((string) $key, 'custom_fields.') ? (string) $key : 'custom_fields';
                        foreach ($messages as $message) {
                            $fail($field, (string) $message);
                        }
                    }
                }
            }
        }

        return [
            'normalized' => [
                'name' => $name,
                'email' => $email !== '' ? $email : null,
                'phone' => $phone !== '' ? $phone : null,
                'location' => $location !== '' ? $location : null,
                'company_name' => $companyName !== '' ? $companyName : null,
                'company_email' => $companyEmail !== '' ? $companyEmail : null,
                'website' => $website,
                'position' => $position !== '' ? $position : null,
                'industry' => $industry !== '' ? $industry : null,
                'profile_urls' => $profileUrls !== [] ? $profileUrls : null,
                'source' => $source !== '' ? $source : null,
                'status' => $resolvedStatus ?? $status,
                'priority' => $priority,
                'budget_amount' => $budgetAmount,
                'budget_currency' => $budgetCurrency !== '' ? $budgetCurrency : ($budgetAmount !== null ? 'GBP' : null),
                'custom_fields' => $customFields,
                'row_index' => $rowIndex,
            ],
            'errors' => $errors,
            'field_errors' => $fieldErrors,
        ];
    }

    private function normalizeLeadSource(?string $source, string $role): ?string
    {
        if ($source === null || trim($source) === '') {
            return $role === 'agent' ? 'agent_upload' : null;
        }

        $normalized = Str::of($source)
            ->replace(['-', '_'], ' ')
            ->trim()
            ->lower()
            ->value();

        if (in_array($normalized, [
            'agent upload',
            'agent uploaded',
            'uploaded by agent',
            'uploaded by agents',
        ], true)) {
            return 'agent_upload';
        }

        return trim($source);
    }

    private function notifyLeadRecipients(
        Lead $lead,
        User $actor,
        string $type,
        string $title,
        string $message,
        string $priority,
    ): void {
        $recipientIds = collect([
            (int) $lead->created_by_user_id,
            (int) ($lead->assigned_to_user_id ?? 0),
        ])
            ->merge(
                DB::table('company_users')
                    ->where('company_id', $lead->company_id)
                    ->whereIn('role', ['owner', 'admin', 'supervisor'])
                    ->pluck('user_id')
                    ->map(static fn(mixed $id): int => (int) $id)
                    ->all(),
            )
            ->filter(static fn(int $id): bool => $id > 0)
            ->unique()
            ->reject(static fn(int $id): bool => $id === (int) $actor->id)
            ->values()
            ->all();

        foreach ($recipientIds as $recipientId) {
            $this->notificationService->notifyUser($recipientId, [
                'company_id' => (int) $lead->company_id,
                'type' => $type,
                'category' => NotificationCategory::CRM->value,
                'title' => $title,
                'message' => $message,
                'reference_type' => Lead::class,
                'reference_id' => (int) $lead->id,
                'action_url' => '/crm/leads/' . $lead->id,
                'action_route' => 'crm.leads.show',
                'priority' => $priority,
                'created_by_user_id' => (int) $actor->id,
                'metadata' => [
                    'lead_id' => (int) $lead->id,
                    'lead_status' => $lead->status,
                    'actor_user_id' => (int) $actor->id,
                ],
                'dedupe_key' => $type . ':' . $lead->id . ':' . $recipientId,
            ]);
        }
    }
}
