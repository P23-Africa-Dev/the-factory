<?php

declare(strict_types=1);

namespace Tests\Feature\FieldActivity;

use App\Models\Company;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** A trip started from the map toward a place keeps that destination ("Trip to …"). */
class FieldTripDestinationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-11-30 09:00:00'));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_a_trip_started_toward_a_place_keeps_its_destination(): void
    {
        [$company, $owner, $agent] = $this->seedCompany();
        $destination = ['name' => 'Ikeja City Mall', 'address' => '174/194 Obafemi Awolowo Way, Ikeja', 'latitude' => 6.6137, 'longitude' => 3.3582];

        $start = $this->actingAs($agent, 'sanctum')->postJson('/api/v1/field-trips', [
            'company_id' => $company->id,
            'latitude' => 6.5244,
            'longitude' => 3.3792,
            'destination' => $destination,
        ])->assertCreated();
        $start->assertJsonPath('data.trip.destination.name', 'Ikeja City Mall');
        $tripId = (int) $start->json('data.trip.id');

        $this->actingAs($agent, 'sanctum')
            ->getJson("/api/v1/field-trips/current?company_id={$company->id}")
            ->assertOk()
            ->assertJsonPath('data.trip.destination.address', '174/194 Obafemi Awolowo Way, Ikeja');

        $this->actingAs($owner, 'sanctum')
            ->getJson("/api/v1/admin/field-activity/journeys/{$tripId}?company_id={$company->id}")
            ->assertOk()
            ->assertJsonPath('data.journey.destination.name', 'Ikeja City Mall')
            ->assertJsonPath('data.journey.destination.latitude', 6.6137);
    }

    public function test_the_destination_is_validated_and_optional(): void
    {
        [$company, , $agent] = $this->seedCompany();

        $this->actingAs($agent, 'sanctum')->postJson('/api/v1/field-trips', [
            'company_id' => $company->id,
            'destination' => ['name' => 'Nowhere', 'latitude' => 120, 'longitude' => 3.3],
        ])->assertStatus(422)->assertJsonValidationErrors(['destination.latitude']);

        $this->actingAs($agent, 'sanctum')->postJson('/api/v1/field-trips', ['company_id' => $company->id])
            ->assertCreated()
            ->assertJsonPath('data.trip.destination', null);
    }

    /**
     * @return array{0: Company, 1: User, 2: User}
     */
    private function seedCompany(): array
    {
        $company = Company::create([
            'company_id' => 'FAC-DST-'.strtoupper((string) fake()->lexify('????')),
            'name' => 'Destination Co',
            'country' => 'NG',
            'currency_code' => 'NGN',
            'team_size' => '11-50',
            'use_case' => 'Trips',
            'status' => 'active',
            'activated_at' => now(),
            'field_activity_enabled' => true,
        ]);
        $owner = User::factory()->create(['internal_role' => null, 'is_active' => true]);
        $agent = User::factory()->create(['internal_role' => 'agent', 'is_active' => true]);
        foreach (['owner' => $owner, 'agent' => $agent] as $role => $user) {
            DB::table('company_users')->insert(['company_id' => $company->id, 'user_id' => $user->id, 'role' => $role, 'joined_at' => now(), 'created_at' => now(), 'updated_at' => now()]);
        }

        return [$company, $owner, $agent];
    }
}
