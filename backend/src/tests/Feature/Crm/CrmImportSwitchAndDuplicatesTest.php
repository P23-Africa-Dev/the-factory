<?php

declare(strict_types=1);

namespace Tests\Feature\Crm;

use App\Models\Company;
use App\Models\Lead;
use App\Models\LeadPipeline;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class CrmImportSwitchAndDuplicatesTest extends TestCase
{
    use RefreshDatabase;

    private Company $company;

    private int $pipelineId;

    /** @var array<string, User> */
    private array $users = [];

    protected function setUp(): void
    {
        parent::setUp();

        $this->company = Company::create([
            'company_id' => 'FAC-DUPES',
            'name' => 'Dupes Ltd',
            'country' => 'NG',
            'team_size' => '11-50',
            'use_case' => 'CRM',
            'status' => 'active',
            'activated_at' => now(),
        ]);

        foreach (['owner', 'admin', 'supervisor', 'agent', 'agent2'] as $role) {
            $user = User::factory()->create(['email_verified_at' => now()]);
            DB::table('company_users')->insert([
                'company_id' => $this->company->id,
                'user_id' => $user->id,
                'role' => $role === 'agent2' ? 'agent' : $role,
                'joined_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $this->users[$role] = $user;
        }

        $this->pipelineId = (int) LeadPipeline::query()->create([
            'company_id' => $this->company->id,
            'name' => 'Default Pipeline',
            'currency_code' => 'USD',
            'sort_order' => 0,
            'is_default' => true,
        ])->id;
    }

    // ---------------------------------------------------------------- import switch

    public function test_bulk_import_is_on_by_default_and_only_owner_or_admin_can_switch_it(): void
    {
        $this->as('agent')->getJson($this->url('/api/v1/crm/preferences'))
            ->assertOk()
            ->assertJsonPath('data.bulk_import_enabled', true);

        foreach (['supervisor', 'agent'] as $role) {
            $this->as($role)->putJson('/api/v1/crm/settings', ['company_id' => $this->company->id, 'bulk_import_enabled' => false])
                ->assertUnprocessable()
                ->assertJsonPath('errors.authorization.0', 'Only owners and admins can change CRM settings.');
        }
        $this->assertTrue((bool) $this->company->fresh()->crm_bulk_import_enabled);

        $this->as('admin')->putJson('/api/v1/crm/settings', ['company_id' => $this->company->id, 'bulk_import_enabled' => false])
            ->assertOk()
            ->assertJsonPath('data.bulk_import_enabled', false);

        $this->as('owner')->putJson('/api/v1/crm/settings', ['company_id' => $this->company->id, 'bulk_import_enabled' => true])
            ->assertOk()
            ->assertJsonPath('data.bulk_import_enabled', true);
    }

    public function test_import_and_preview_are_refused_for_everyone_when_switched_off(): void
    {
        $this->company->forceFill(['crm_bulk_import_enabled' => false])->save();

        $payload = [
            'company_id' => $this->company->id,
            'pipeline_id' => $this->pipelineId,
            'duplicate_policy' => 'create',
            'rows' => [['name' => 'Blocked Lead']],
        ];

        foreach (['owner', 'agent'] as $role) {
            $this->as($role)->postJson('/api/v1/crm/leads/import', $payload)
                ->assertUnprocessable()
                ->assertJsonPath('errors.import.0', 'Bulk import is turned off for your organisation. Ask an owner or admin to turn it on.');
            $this->as($role)->postJson('/api/v1/crm/leads/import/preview', $payload)->assertUnprocessable();
        }
        $this->assertSame(0, Lead::query()->count());

        // Export is not affected.
        $this->as('owner')->get($this->url('/api/v1/crm/leads/export') . '&format=csv')->assertOk();

        // Back on: import works again.
        $this->company->forceFill(['crm_bulk_import_enabled' => true])->save();
        $this->as('agent')->postJson('/api/v1/crm/leads/import', $payload)
            ->assertOk()
            ->assertJsonPath('data.imported_count', 1);
    }

    // ---------------------------------------------------------------- duplicate groups

    public function test_duplicate_groups_match_email_phone_contacts_and_chains(): void
    {
        $ada1 = $this->lead('Ada Obi', ['email' => 'ada@acme.com'], '2026-11-01 09:00:00');
        $ada2 = $this->lead('Ada O.', ['email' => 'ADA@acme.com '], '2026-11-10 09:00:00');
        // Chain: shares a phone with ada2's contact.
        $ada3 = $this->lead('A. Obi', ['phone' => '+234 801-234-5678'], '2026-11-20 09:00:00');
        DB::table('lead_contacts')->insert([
            'lead_id' => $ada2->id, 'name' => 'Ada O.', 'phone' => '08012345678 ', 'sort_order' => 1,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('leads')->where('id', $ada3->id)->update(['phone' => '2348012345678']);
        DB::table('lead_contacts')->where('lead_id', $ada2->id)->where('sort_order', 1)->update(['phone' => '2348012345678']);

        // Separate phone pair, formatted differently.
        $bob1 = $this->lead('Bob', ['phone' => '(0809) 111 2222'], '2026-11-05 09:00:00');
        $bob2 = $this->lead('Robert', ['phone' => '08091112222'], '2026-11-06 09:00:00');

        // Not duplicates: unique email; junk short phones.
        $this->lead('Solo', ['email' => 'solo@x.com'], '2026-11-07 09:00:00');
        $this->lead('Junk A', ['phone' => '0'], '2026-11-07 09:00:00');
        $this->lead('Junk B', ['phone' => '0'], '2026-11-07 09:00:00');

        $data = $this->as('owner')->getJson($this->url('/api/v1/crm/leads/duplicates'))
            ->assertOk()
            ->json('data');

        $this->assertSame(2, $data['total_groups']);
        $this->assertSame(5, $data['total_leads']);

        $byFirst = collect($data['groups'])->keyBy(fn ($group) => $group['leads'][0]['id']);
        $adaGroup = $byFirst[$ada1->id];
        $this->assertSame([$ada1->id, $ada2->id, $ada3->id], array_column($adaGroup['leads'], 'id'));
        $this->assertTrue($adaGroup['leads'][0]['is_oldest']);
        $this->assertFalse($adaGroup['leads'][1]['is_oldest']);
        $this->assertSame('email', $adaGroup['match']['type']);
        $this->assertTrue($adaGroup['can_merge']);

        $bobGroup = $byFirst[$bob1->id];
        $this->assertSame([$bob1->id, $bob2->id], array_column($bobGroup['leads'], 'id'));
        $this->assertSame('phone', $bobGroup['match']['type']);

        $this->assertSame(2, $data['lead_counts'][(string) $ada1->id]);
        $this->assertSame(1, $data['lead_counts'][(string) $bob2->id]);
    }

    public function test_duplicate_groups_paginate_and_respect_agent_scope(): void
    {
        foreach (range(1, 12) as $i) {
            $this->lead("A{$i}", ['email' => "p{$i}@x.com"], '2026-11-01 09:00:00');
            $this->lead("B{$i}", ['email' => "p{$i}@x.com"], '2026-11-02 09:00:00');
        }

        $first = $this->as('owner')->getJson($this->url('/api/v1/crm/leads/duplicates') . '&per_page=10')->json('data');
        $this->assertSame(12, $first['total_groups']);
        $this->assertCount(10, $first['groups']);
        $this->assertSame(2, $first['last_page']);
        $second = $this->as('owner')->getJson($this->url('/api/v1/crm/leads/duplicates') . '&per_page=10&page=2')->json('data');
        $this->assertCount(2, $second['groups']);

        // Agent only sees leads they created or are assigned to.
        $mine = $this->lead('Mine', ['email' => 'shared@x.com', 'created_by_user_id' => $this->users['agent']->id], '2026-11-03 09:00:00');
        $this->lead('Mine too', ['email' => 'shared@x.com', 'assigned_to_user_id' => $this->users['agent']->id], '2026-11-04 09:00:00');
        $this->lead('Not mine', ['email' => 'shared@x.com'], '2026-11-05 09:00:00');

        $agentData = $this->as('agent')->getJson($this->url('/api/v1/crm/leads/duplicates'))->json('data');
        $this->assertSame(1, $agentData['total_groups']);
        $this->assertSame($mine->id, $agentData['groups'][0]['leads'][0]['id']);
        $this->assertCount(2, $agentData['groups'][0]['leads']);
    }

    // ---------------------------------------------------------------- merge duplicates

    public function test_merge_duplicates_keeps_oldest_name_and_moves_history(): void
    {
        $oldest = $this->lead('Ada Obi', ['email' => 'ada@acme.com', 'status' => 'qualified'], '2026-11-01 09:00:00');
        $newer = $this->lead('Ada O.', ['email' => 'ada@acme.com', 'phone' => '08012345678', 'website' => 'https://acme.com'], '2026-11-10 09:00:00');
        $this->as('owner')->postJson("/api/v1/crm/leads/{$newer->id}/notes", ['company_id' => $this->company->id, 'note' => 'Called Ada'])
            ->assertCreated();

        $this->as('owner')->postJson('/api/v1/crm/leads/merge-duplicates', [
            'company_id' => $this->company->id,
            'lead_ids' => [$newer->id, $oldest->id],
        ])
            ->assertOk()
            ->assertJsonPath('data.lead.id', $oldest->id)
            ->assertJsonPath('data.merged_count', 1);

        $survivor = Lead::query()->with('contacts')->findOrFail($oldest->id);
        $this->assertSame('Ada Obi', $survivor->name);
        $this->assertSame('qualified', $survivor->status);
        $this->assertSame('https://acme.com', $survivor->website);
        $this->assertSame('08012345678', $survivor->phone);
        // Same email: contact not added twice.
        $this->assertCount(1, $survivor->contacts);

        $this->assertSoftDeleted('leads', ['id' => $newer->id]);
        $this->assertDatabaseHas('lead_notes', ['lead_id' => $oldest->id, 'note' => 'Called Ada']);
        $this->assertDatabaseHas('lead_activities', [
            'lead_id' => $oldest->id,
            'type' => 'merge',
            'title' => 'Merged 1 duplicate lead into this lead',
        ]);

        // The group is gone.
        $this->as('owner')->getJson($this->url('/api/v1/crm/leads/duplicates'))->assertJsonPath('data.total_groups', 0);
    }

    public function test_merge_duplicates_rejects_non_duplicates_and_agents_without_access(): void
    {
        $a = $this->lead('A', ['email' => 'a@x.com', 'created_by_user_id' => $this->users['agent']->id], '2026-11-01 09:00:00');
        $b = $this->lead('B', ['email' => 'b@x.com', 'created_by_user_id' => $this->users['agent']->id], '2026-11-02 09:00:00');
        $c = $this->lead('C', ['email' => 'a@x.com'], '2026-11-03 09:00:00');

        $this->as('owner')->postJson('/api/v1/crm/leads/merge-duplicates', ['company_id' => $this->company->id, 'lead_ids' => [$a->id, $b->id]])
            ->assertUnprocessable()
            ->assertJsonPath('errors.lead_ids.0', "These leads aren't duplicates of each other (no shared email or phone).");

        // C was created by someone else and isn't assigned to the agent.
        $this->as('agent')->postJson('/api/v1/crm/leads/merge-duplicates', ['company_id' => $this->company->id, 'lead_ids' => [$a->id, $c->id]])
            ->assertUnprocessable();

        $this->assertDatabaseHas('leads', ['id' => $c->id, 'deleted_at' => null]);
    }

    // ---------------------------------------------------------------- helpers

    private function as(string $role): self
    {
        $this->app['auth']->forgetGuards();

        return $this->actingAs($this->users[$role], 'sanctum');
    }

    private function url(string $path): string
    {
        return $path . '?company_id=' . $this->company->id;
    }

    /**
     * @param  array<string, mixed>  $attributes
     */
    private function lead(string $name, array $attributes, string $createdAt): Lead
    {
        $lead = Lead::create(array_merge([
            'company_id' => $this->company->id,
            'pipeline_id' => $this->pipelineId,
            'created_by_user_id' => $this->users['owner']->id,
            'name' => $name,
            'status' => 'newly_lead',
            'priority' => 'medium',
        ], $attributes));

        DB::table('leads')->where('id', $lead->id)->update(['created_at' => $createdAt, 'updated_at' => $createdAt]);

        return $lead->fresh();
    }
}
