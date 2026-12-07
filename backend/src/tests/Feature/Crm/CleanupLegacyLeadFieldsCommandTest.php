<?php

declare(strict_types=1);

namespace Tests\Feature\Crm;

use App\Models\Company;
use App\Models\Lead;
use App\Models\LeadFieldDefinition;
use App\Models\LeadPipeline;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CleanupLegacyLeadFieldsCommandTest extends TestCase
{
    use RefreshDatabase;

    public function test_dry_run_reports_and_apply_cleans_only_legacy_universal_fields(): void
    {
        [$company, $user, $pipelineId] = $this->seedCompany();

        // Legacy fields: made universal by the 2026_11_24 migration (no reviewer).
        $bank = $this->field($company->id, 'bank', 'Bank', legacy: true);
        $budgetNote = $this->field($company->id, 'budget_note', 'Budget Note', legacy: true);
        $oldCode = $this->field($company->id, 'old_code', 'Old Code', legacy: true);
        $blankOnly = $this->field($company->id, 'blank_only', 'Blank Only', legacy: true);

        // Made universal through the app (has a reviewer): left alone.
        $industry = $this->field($company->id, 'industry', 'Industry', legacy: false, reviewerId: $user->id);
        // Lead-only field: left alone.
        $leadOnly = $this->field($company->id, 'notes_extra', 'Notes Extra', legacy: false, universal: false);

        $lead = fn (array $custom, bool $trashed = false) => tap(Lead::create([
            'company_id' => $company->id,
            'pipeline_id' => $pipelineId,
            'created_by_user_id' => $user->id,
            'name' => 'Lead ' . uniqid(),
            'status' => 'newly_lead',
            'priority' => 'medium',
            'custom_fields' => $custom,
        ]), fn (Lead $model) => $trashed ? $model->delete() : null);

        $lead(['budget_note' => 'Q1 budget', 'industry' => 'Fintech']);
        // Only an archived lead holds a value: still counts as data.
        $lead(['old_code' => 'X-1'], trashed: true);
        // Blank values are not data.
        $lead(['blank_only' => '']);

        // Dry run: report only.
        $this->artisan('crm:cleanup-legacy-lead-fields')
            ->expectsOutputToContain('4 field(s): 2 to delete (no data), 2 to make lead-only')
            ->expectsOutputToContain('Dry run: nothing changed')
            ->assertSuccessful();

        $this->assertDatabaseHas('lead_field_definitions', ['id' => $bank->id, 'is_universal' => true]);

        $this->artisan('crm:cleanup-legacy-lead-fields', ['--apply' => true])
            ->expectsOutputToContain('Done: 2 deleted, 2 made lead-only.')
            ->assertSuccessful();

        // Unused legacy fields are gone.
        $this->assertDatabaseMissing('lead_field_definitions', ['id' => $bank->id]);
        $this->assertDatabaseMissing('lead_field_definitions', ['id' => $blankOnly->id]);

        // Used legacy fields stay, but off the forms.
        foreach ([$budgetNote, $oldCode] as $kept) {
            $fresh = $kept->fresh();
            $this->assertNotNull($fresh);
            $this->assertFalse($fresh->is_universal);
            $this->assertFalse($fresh->show_on_create);
            $this->assertFalse($fresh->show_in_list);
            $this->assertNull($fresh->universal_request_status);
        }

        // Lead data is untouched.
        $this->assertSame('Q1 budget', Lead::query()->whereNotNull('custom_fields->budget_note')->first()?->custom_fields['budget_note']);

        // Fields managed through the app are untouched.
        $this->assertTrue($industry->fresh()->is_universal);
        $this->assertTrue($industry->fresh()->show_on_create);
        $this->assertFalse($leadOnly->fresh()->is_universal);
        $this->assertNotNull($leadOnly->fresh());

        // Running again finds nothing.
        $this->artisan('crm:cleanup-legacy-lead-fields')
            ->expectsOutputToContain('No legacy universal lead fields found')
            ->assertSuccessful();
    }

    public function test_company_argument_limits_the_cleanup(): void
    {
        [$company] = $this->seedCompany();
        $other = Company::create([
            'company_id' => 'FAC-OTHER',
            'name' => 'Other Org',
            'country' => 'NG',
            'team_size' => '1-10',
            'use_case' => 'CRM',
            'status' => 'active',
            'activated_at' => now(),
        ]);

        $mine = $this->field($company->id, 'bank', 'Bank', legacy: true);
        $theirs = $this->field($other->id, 'bank', 'Bank', legacy: true);

        $this->artisan('crm:cleanup-legacy-lead-fields', ['company' => 'P23 Africa', '--apply' => true])
            ->assertSuccessful();

        $this->assertDatabaseMissing('lead_field_definitions', ['id' => $mine->id]);
        $this->assertDatabaseHas('lead_field_definitions', ['id' => $theirs->id, 'is_universal' => true]);

        $this->artisan('crm:cleanup-legacy-lead-fields', ['company' => 'Nope Ltd'])
            ->expectsOutputToContain('Company not found.')
            ->assertFailed();
    }

    private function field(
        int $companyId,
        string $key,
        string $label,
        bool $legacy,
        bool $universal = true,
        ?int $reviewerId = null,
    ): LeadFieldDefinition {
        return LeadFieldDefinition::query()->create([
            'company_id' => $companyId,
            'key' => $key,
            'label' => $label,
            'type' => 'text',
            'is_required' => false,
            'show_on_create' => $universal,
            'show_in_list' => $universal,
            'is_universal' => $universal,
            'universal_request_status' => $universal ? 'approved' : null,
            'status' => 'active',
            'sort_order' => 0,
            'reviewed_by_user_id' => $legacy ? null : $reviewerId,
            'reviewed_at' => $legacy || $reviewerId === null ? null : now(),
        ]);
    }

    /**
     * @return array{0: Company, 1: User, 2: int}
     */
    private function seedCompany(): array
    {
        $company = Company::create([
            'company_id' => 'FAC-P23',
            'name' => 'P23 Africa',
            'country' => 'NG',
            'team_size' => '11-50',
            'use_case' => 'CRM',
            'status' => 'active',
            'activated_at' => now(),
        ]);
        $user = User::factory()->create(['email_verified_at' => now()]);
        $pipeline = LeadPipeline::query()->create([
            'company_id' => $company->id,
            'name' => 'Default Pipeline',
            'currency_code' => 'USD',
            'sort_order' => 0,
        ]);

        return [$company, $user, (int) $pipeline->id];
    }
}
