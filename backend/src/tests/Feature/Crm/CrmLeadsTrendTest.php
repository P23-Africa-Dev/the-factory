<?php

declare(strict_types=1);

namespace Tests\Feature\Crm;

use App\Models\Company;
use App\Models\Lead;
use App\Models\LeadPipeline;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class CrmLeadsTrendTest extends TestCase
{
    use RefreshDatabase;

    private Company $company;

    private User $owner;

    private User $agent;

    private int $pipelineId;

    private int $otherPipelineId;

    protected function setUp(): void
    {
        parent::setUp();
        // Wednesday 2 December 2026, midday.
        Carbon::setTestNow(Carbon::parse('2026-12-02 12:00:00'));

        $this->company = Company::create([
            'company_id' => 'FAC-TREND',
            'name' => 'Trend Ltd',
            'country' => 'NG',
            'team_size' => '11-50',
            'use_case' => 'CRM',
            'status' => 'active',
            'activated_at' => now(),
        ]);
        $this->owner = User::factory()->create(['email_verified_at' => now()]);
        $this->agent = User::factory()->create(['email_verified_at' => now()]);
        foreach ([[$this->owner, 'owner'], [$this->agent, 'agent']] as [$user, $role]) {
            DB::table('company_users')->insert([
                'company_id' => $this->company->id,
                'user_id' => $user->id,
                'role' => $role,
                'joined_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
        $this->pipelineId = (int) LeadPipeline::query()->create([
            'company_id' => $this->company->id, 'name' => 'Main', 'currency_code' => 'USD', 'sort_order' => 0, 'is_default' => true,
        ])->id;
        $this->otherPipelineId = (int) LeadPipeline::query()->create([
            'company_id' => $this->company->id, 'name' => 'Other', 'currency_code' => 'USD', 'sort_order' => 1,
        ])->id;
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_current_week_has_seven_days_and_future_days_are_zero(): void
    {
        $this->lead('2026-11-30 09:00:00'); // Mon
        $this->lead('2026-12-01 09:00:00'); // Tue
        $this->lead('2026-12-01 15:00:00'); // Tue
        $this->lead('2026-11-29 23:00:00'); // previous Sunday: not in this week

        $data = $this->trend()->assertOk()->json('data');

        $this->assertSame('week', $data['period']);
        $this->assertSame('2026-11-30', $data['start']);
        $this->assertSame('2026-12-06', $data['end']);
        $this->assertSame('30 Nov to 6 Dec 2026', $data['label']);
        $this->assertCount(7, $data['points']);
        $this->assertSame(['Mon', 'Tues', 'Weds', 'Thurs', 'Fri', 'Sat', 'Sun'], array_column($data['points'], 'label'));
        $this->assertSame([1, 2, 0, 0, 0, 0, 0], array_column($data['points'], 'value'));
        $this->assertSame([false, false, false, true, true, true, true], array_column($data['points'], 'is_future'));
        $this->assertSame(3, $data['total']);
        $this->assertSame('2026-12-01', $data['highlight_date']);
        $this->assertTrue($data['is_current']);
        $this->assertFalse($data['has_next']);
        $this->assertSame('2026-11-29', $data['earliest_date']);
    }

    public function test_a_past_week_can_be_viewed(): void
    {
        $this->lead('2026-11-18 10:00:00');
        $this->lead('2026-11-23 10:00:00');

        $data = $this->trend('&date=2026-11-19')->assertOk()->json('data');

        $this->assertSame('2026-11-16', $data['start']);
        $this->assertSame('16 to 22 Nov 2026', $data['label']);
        $this->assertSame(1, $data['total']);
        $this->assertSame('2026-11-18', $data['highlight_date']);
        $this->assertFalse($data['is_current']);
        $this->assertTrue($data['has_next']);
    }

    public function test_month_view_has_one_point_per_day(): void
    {
        $this->lead('2026-10-01 09:00:00');
        $this->lead('2026-10-31 18:00:00');
        $this->lead('2026-10-31 19:00:00');
        $this->lead('2026-11-01 09:00:00');

        $october = $this->trend('&period=month&date=2026-10-14')->assertOk()->json('data');
        $this->assertSame('October 2026', $october['label']);
        $this->assertCount(31, $october['points']);
        $this->assertSame('1', $october['points'][0]['label']);
        $this->assertSame('31', $october['points'][30]['label']);
        $this->assertSame(3, $october['total']);
        $this->assertSame('2026-10-31', $october['highlight_date']);
        $this->assertTrue($october['has_next']);

        $november = $this->trend('&period=month&date=2026-11-02')->json('data');
        $this->assertCount(30, $november['points']);
        $this->assertSame(1, $november['total']);

        $empty = $this->trend('&period=month&date=2026-06-01')->json('data');
        $this->assertSame(0, $empty['total']);
        $this->assertNull($empty['highlight_date']);
    }

    public function test_board_filters_apply_but_the_date_range_filter_does_not(): void
    {
        $this->lead('2026-11-30 09:00:00');
        $this->lead('2026-11-30 10:00:00', ['pipeline_id' => $this->otherPipelineId]);
        $this->lead('2026-12-01 09:00:00', ['status' => 'qualified']);

        $this->assertSame(1, $this->trend('&pipeline_id=' . $this->otherPipelineId)->json('data.total'));
        $this->assertSame(1, $this->trend('&status=qualified')->json('data.total'));
        // The period picker sets the dates: a narrower created range is ignored.
        $this->assertSame(3, $this->trend('&created_from=2026-12-01T00:00:00Z&created_to=2026-12-01T23:59:59Z')->json('data.total'));
    }

    public function test_agents_only_count_their_own_leads(): void
    {
        $this->lead('2026-11-30 09:00:00', ['created_by_user_id' => $this->agent->id]);
        $this->lead('2026-11-30 10:00:00', ['assigned_to_user_id' => $this->agent->id]);
        $this->lead('2026-11-30 11:00:00');

        $this->app['auth']->forgetGuards();
        $this->actingAs($this->agent, 'sanctum')
            ->getJson('/api/v1/crm/leads/trend?company_id=' . $this->company->id)
            ->assertOk()
            ->assertJsonPath('data.total', 2);
    }

    public function test_invalid_period_or_date_is_rejected(): void
    {
        $this->trend('&period=year')->assertUnprocessable();
        $this->trend('&date=12/01/2026')->assertUnprocessable();
    }

    private function trend(string $query = '')
    {
        return $this->actingAs($this->owner, 'sanctum')
            ->getJson('/api/v1/crm/leads/trend?company_id=' . $this->company->id . $query);
    }

    /**
     * @param  array<string, mixed>  $attributes
     */
    private function lead(string $createdAt, array $attributes = []): Lead
    {
        $lead = Lead::create(array_merge([
            'company_id' => $this->company->id,
            'pipeline_id' => $this->pipelineId,
            'created_by_user_id' => $this->owner->id,
            'name' => 'Lead ' . uniqid(),
            'status' => 'newly_lead',
            'priority' => 'medium',
        ], $attributes));
        DB::table('leads')->where('id', $lead->id)->update(['created_at' => $createdAt, 'updated_at' => $createdAt]);

        return $lead;
    }
}
