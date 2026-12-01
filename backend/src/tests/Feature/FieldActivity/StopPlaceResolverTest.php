<?php

declare(strict_types=1);

namespace Tests\Feature\FieldActivity;

use App\Jobs\SendStopDetectedNotificationJob;
use App\Models\Company;
use App\Models\FieldActivitySession;
use App\Models\FieldStop;
use App\Models\User;
use App\Services\FieldActivity\FieldLocationIntelligenceService;
use App\Services\FieldActivity\StopPlaceResolver;
use App\Services\Location\MapboxGeocodingService;
use App\Support\PlusCode;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Mockery;
use Tests\TestCase;

/**
 * Stops say where the person actually was: a house address, else the street,
 * else a plus code. A landmark is only context ("near X, 504 m"), never the
 * address. (Production case: a stop in Ojo was labelled with a clinic 504 m away.)
 */
class StopPlaceResolverTest extends TestCase
{
    use RefreshDatabase;

    // Jason's stop 18 (Ojo, Lagos) and the clinic Geoapify returned for it.
    private const LAT = 6.4668414;
    private const LNG = 3.1636506;
    private const CLINIC_LAT = 6.4709387;
    private const CLINIC_LNG = 3.1616921;

    protected function setUp(): void
    {
        parent::setUp();
        Cache::flush();
        Config::set('places.providers.google.api_key', 'google-key');
        Config::set('places.providers.google.enabled', true);
        Config::set('places.providers.google.geocoding_enabled', true);
        Config::set('places.providers.geoapify.api_key', 'geo-key');
        Config::set('places.providers.geoapify.base_url', 'https://api.geoapify.com');
        Config::set('services.mapbox.server_token', null);
        $this->genericReverse(['place_name' => 'Redeem Medical Center Annex, Ilogbo Road, Ojo', 'latitude' => self::CLINIC_LAT, 'longitude' => self::CLINIC_LNG]);
    }

    public function test_plus_codes_match_the_open_location_code_reference(): void
    {
        $this->assertSame('8FVC9G8F+6XQ', PlusCode::encode(47.365590, 8.524997));
        $this->assertStringStartsWith('4VCPPQGP+Q9', PlusCode::encode(-41.2730625, 174.7859375));
        // Google shows the clinic as "F5C6+9MP" (its pin is a few metres from Geoapify's).
        $this->assertStringStartsWith('F5C6+9M', PlusCode::short(self::CLINIC_LAT, self::CLINIC_LNG));
        $this->assertSame('F587+PFJ', PlusCode::short(self::LAT, self::LNG));
    }

    public function test_a_far_landmark_is_never_the_address(): void
    {
        Http::fake([
            'maps.googleapis.com/*' => Http::response(['status' => 'REQUEST_DENIED', 'error_message' => 'disabled', 'results' => []]),
            'api.geoapify.com/v1/geocode/reverse*type=building*' => Http::response(['results' => [['result_type' => 'building', 'formatted' => '26 Taiwo Akinbode Street, Ojo', 'distance' => 891.5, 'city' => 'Ojo']]]),
            'api.geoapify.com/v1/geocode/reverse*type=street*' => Http::response(['results' => [['result_type' => 'city', 'city' => 'Ojo', 'distance' => 3.8]]]),
        ]);

        $r = $this->resolver(['name' => 'Redeem Medical Center Annex', 'distance_m' => 504])->resolve(self::LAT, self::LNG, $this->company());

        $this->assertSame('Plus code F587+PFJ, Ojo', $r['address']);
        $this->assertSame('area', $r['place']['precision']);
        $this->assertSame('F587+PFJ', $r['place']['plus_code']);
        $this->assertSame(['name' => 'Redeem Medical Center Annex', 'distance_m' => 504], $r['place']['landmark']);
        $this->assertStringNotContainsString('Redeem', $r['address']);

        // Google refused: not asked again for every stop (1-hour cooldown).
        $this->resolver(null)->resolve(6.47, 3.17, $this->company());
        Http::assertSentCount(5); // google once + 2 geoapify per stop
    }

    public function test_google_house_address_wins_when_available(): void
    {
        Http::fake([
            'maps.googleapis.com/*' => Http::response(['status' => 'OK', 'results' => [[
                'formatted_address' => '14 Madu Street, Ojo 102113, Lagos, Nigeria',
                'types' => ['street_address'],
                'geometry' => ['location' => ['lat' => self::LAT + 0.0001, 'lng' => self::LNG], 'location_type' => 'ROOFTOP'],
                'address_components' => [['long_name' => 'Ojo', 'types' => ['locality']]],
            ]]]),
        ]);

        $r = $this->resolver(null)->resolve(self::LAT, self::LNG, $this->company());

        $this->assertSame('14 Madu Street, Ojo 102113, Lagos, Nigeria', $r['address']);
        $this->assertSame('house', $r['place']['precision']);
        $this->assertSame('google', $r['place']['source']);
        $this->assertSame('Ojo', $r['place']['locality']);
    }

    public function test_google_geocoding_is_not_called_while_switched_off(): void
    {
        Config::set('places.providers.google.geocoding_enabled', false);
        Config::set('services.mapbox.server_token', 'pk.test');
        Http::fake([
            'maps.googleapis.com/*' => Http::response(['status' => 'OK', 'results' => []]),
            'api.mapbox.com/*types=address*' => Http::response(['features' => [[
                'properties' => ['full_address' => '14 Madu Street, Ojo, Lagos, Nigeria', 'context' => ['place' => ['name' => 'Ojo']]],
                'geometry' => ['coordinates' => [self::LNG, self::LAT]],
            ]]]),
        ]);

        $r = $this->resolver(null)->resolve(self::LAT, self::LNG, $this->company());

        $this->assertSame('14 Madu Street, Ojo, Lagos, Nigeria', $r['address']);
        $this->assertSame('mapbox', $r['place']['source']);
        Http::assertNotSent(fn ($request) => str_contains($request->url(), 'maps.googleapis.com'));
    }

    public function test_mapbox_street_is_used_when_there_is_no_house_address(): void
    {
        Config::set('services.mapbox.server_token', 'sk.test');
        Http::fake([
            'maps.googleapis.com/*' => Http::response(['status' => 'ZERO_RESULTS', 'results' => []]),
            'api.mapbox.com/*types=address*' => Http::response(['features' => []]),
            'api.mapbox.com/*types=street*' => Http::response(['features' => [[
                'properties' => ['full_address' => 'Ilogbo Road, Lagos 10, Lagos, Nigeria', 'context' => ['place' => ['name' => 'Lagos']]],
                'geometry' => ['coordinates' => [3.163679, 6.464757]],
            ]]]),
        ]);

        $r = $this->resolver(null)->resolve(self::LAT, self::LNG, $this->company());

        $this->assertSame('Ilogbo Road, Lagos 10, Lagos, Nigeria', $r['address']);
        $this->assertSame('street', $r['place']['precision']);
        $this->assertSame('mapbox', $r['place']['source']);
    }

    public function test_a_nearby_generic_answer_is_accepted_but_a_far_one_is_not(): void
    {
        Http::fake(['*' => Http::response(['status' => 'ZERO_RESULTS', 'results' => []])]);
        $this->genericReverse(['place_name' => '3 Ilogbo Road, Ojo', 'latitude' => self::LAT + 0.0002, 'longitude' => self::LNG]);

        $r = $this->resolver(null)->resolve(self::LAT, self::LNG, $this->company());

        $this->assertSame('3 Ilogbo Road, Ojo', $r['address']); // ~22 m away
    }

    public function test_corrected_and_manual_places_are_never_overwritten(): void
    {
        Http::fake(['*' => Http::response(['status' => 'ZERO_RESULTS', 'results' => []])]);
        [$corrected, $manual] = [$this->stop(['location_status' => FieldStop::LOCATION_CORRECTED, 'address' => 'My shop, 9 Madu St']), $this->stop(['source' => FieldStop::SOURCE_MANUAL, 'address' => 'Kiosk by the bus stop'])];

        $intel = app(FieldLocationIntelligenceService::class);
        $this->assertSame('My shop, 9 Madu St', $intel->refreshPlace($corrected, force: true)->address);
        $this->assertSame('Kiosk by the bus stop', $intel->refreshPlace($manual, force: true)->address);
    }

    public function test_refresh_replaces_a_landmark_address_and_keeps_the_landmark_as_context(): void
    {
        Http::fake(['*' => Http::response(['status' => 'ZERO_RESULTS', 'results' => []])]);
        $stop = $this->stop(['address' => 'Redeem Medical Center Annex, Ilogbo Road, Ojo, LA, Nigeria']);
        $this->app->instance(StopPlaceResolver::class, $this->resolver(['name' => 'Redeem Medical Center Annex', 'distance_m' => 504]));

        $this->artisan('field-activity:refresh-stop-places', ['--dry-run' => true])->assertSuccessful();
        $this->assertSame('Redeem Medical Center Annex, Ilogbo Road, Ojo, LA, Nigeria', $stop->fresh()->address);

        $this->artisan('field-activity:refresh-stop-places', ['--sleep' => 0])->assertSuccessful();
        $fresh = $stop->fresh();
        $this->assertSame('Plus code F587+PFJ', $fresh->address);
        $this->assertSame('Redeem Medical Center Annex', $fresh->place['landmark']['name']);
        $this->assertSame('F587+PFJ', $fresh->placePayload()['plus_code']);
        $this->assertStringContainsString('query=6.466841,3.163651', $fresh->mapsUrl());
    }

    public function test_the_stop_push_names_the_street_or_plus_code_never_a_landmark(): void
    {
        $street = $this->stop(['address' => 'Ilogbo Road, Ojo, Lagos', 'place' => ['precision' => 'street', 'plus_code' => 'F587+PFJ', 'landmark' => ['name' => 'Redeem Medical Center Annex', 'distance_m' => 504]]]);
        $area = $this->stop(['address' => 'Plus code F587+PFJ, Ojo', 'place' => ['precision' => 'area', 'plus_code' => 'F587+PFJ', 'locality' => 'Ojo']]);
        $house = $this->stop(['address' => '14 Madu Street, Ojo', 'place' => ['precision' => 'house', 'plus_code' => 'F587+PFJ']]);

        $this->assertSame("You've stopped on Ilogbo Road", SendStopDetectedNotificationJob::title($street));
        $this->assertSame("You've stopped near F587+PFJ Ojo", SendStopDetectedNotificationJob::title($area));
        $this->assertSame("You've stopped at 14 Madu Street, Ojo", SendStopDetectedNotificationJob::title($house));
    }

    public function test_stop_payloads_carry_the_plus_code_landmark_and_maps_link(): void
    {
        $stop = $this->stop(['address' => 'Ilogbo Road, Ojo', 'place' => ['precision' => 'street', 'plus_code' => 'F587+PFJ', 'landmark' => ['name' => 'Redeem Medical Center Annex', 'distance_m' => 504]]]);
        $payload = app(\App\Services\FieldActivity\FieldActivitySessionService::class)->serializeStop($stop);

        $this->assertSame('F587+PFJ', $payload['place']['plus_code']);
        $this->assertSame(504, $payload['place']['landmark']['distance_m']);
        $this->assertSame('https://www.google.com/maps/search/?api=1&query=6.466841,3.163651', $payload['maps_url']);
    }

    public function test_a_place_names_the_stop_only_when_the_person_was_at_it(): void
    {
        Config::set('places.providers.google.api_key', '');
        Config::set('places.providers.foursquare.api_key', '');
        Config::set('billing.credit_enforce', false); // map credits are not under test here
        $feature = fn (string $name, float $lat, float $lng): array => [
            'type' => 'Feature',
            'properties' => ['name' => $name, 'formatted' => $name.', Ilogbo Road', 'place_id' => md5($name), 'categories' => ['healthcare']],
            'geometry' => ['type' => 'Point', 'coordinates' => [$lng, $lat]],
        ];

        // Near the first stop: a clinic 504 m away. Near the second: a shop 10 m away.
        $lat = self::LAT + 0.05;
        Http::fake(function (\Illuminate\Http\Client\Request $request) use ($feature, $lat) {
            if (! str_contains($request->url(), '/v2/places')) {
                return Http::response(['results' => []]);
            }
            $near = str_contains(urldecode($request->url()), sprintf('%F', $lat));

            return Http::response(['features' => [$near
                ? $feature('Mama Ngozi Provisions', $lat + 0.00009, self::LNG)
                : $feature('Redeem Medical Center Annex', self::CLINIC_LAT, self::CLINIC_LNG)]]);
        });

        // A landmark, not where the person was.
        $far = app(FieldLocationIntelligenceService::class)->enrichStop($this->stop());
        $this->assertStringNotContainsString('Redeem', (string) $far->address);
        $this->assertSame(504, $far->meta['poi_distance_m']);

        // The person was at the shop, so its name leads the address.
        $near = app(FieldLocationIntelligenceService::class)->enrichStop($this->stop(['latitude' => $lat]));
        $this->assertStringStartsWith('Mama Ngozi Provisions', (string) $near->address);
    }

    public function test_the_nearest_landmark_within_a_kilometre_is_named_with_its_distance(): void
    {
        Config::set('places.providers.google.api_key', '');
        Config::set('places.providers.foursquare.api_key', '');
        Config::set('billing.credit_enforce', false);
        $feature = fn (string $name, float $lat, float $lng): array => [
            'type' => 'Feature',
            'properties' => ['name' => $name, 'formatted' => $name, 'place_id' => md5($name)],
            'geometry' => ['type' => 'Point', 'coordinates' => [$lng, $lat]],
        ];
        Http::fake(function (\Illuminate\Http\Client\Request $request) use ($feature) {
            if (! str_contains($request->url(), '/v2/places')) {
                return Http::response(['results' => []]);
            }

            return Http::response(['features' => [
                $feature('Far Supermarket', self::LAT + 0.012, self::LNG), // ~1.3 km: too far to mention
                $feature('Redeem Medical Center Annex', self::CLINIC_LAT, self::CLINIC_LNG), // 504 m
            ]]);
        });

        $r = app(StopPlaceResolver::class)->resolve(self::LAT, self::LNG, $this->company());

        $this->assertSame(['name' => 'Redeem Medical Center Annex', 'distance_m' => 504], $r['place']['landmark']);
        $this->assertStringNotContainsString('Redeem', $r['address']);
        Http::assertSent(fn ($req) => str_contains(urldecode($req->url()), ',1000'));
    }

    public function test_the_landmark_falls_back_to_the_reverse_lookup_where_places_data_is_thin(): void
    {
        Config::set('places.providers.google.api_key', '');
        Config::set('places.providers.foursquare.api_key', '');
        Config::set('billing.credit_enforce', false);
        // Production case (Ojo): the places search finds nothing within 1 km, but the
        // reverse lookup lists the clinic (504 m) and a filling station (665 m).
        Http::fake(function (\Illuminate\Http\Client\Request $request) {
            $url = urldecode($request->url());
            if (str_contains($url, '/v2/places')) {
                return Http::response(['features' => []]);
            }
            if (str_contains($url, '/v1/geocode/reverse') && ! str_contains($url, 'type=')) {
                return Http::response(['results' => [
                    ['name' => 'Redeem Medical Center Annex', 'result_type' => 'amenity', 'distance' => 504.4],
                    ['name' => 'Energium filling station', 'result_type' => 'amenity', 'distance' => 665.4],
                    ['city' => 'Ojo', 'result_type' => 'city', 'distance' => 3.8],
                ]]);
            }

            return Http::response(['results' => [['result_type' => 'city', 'city' => 'Ojo', 'distance' => 3.8]]]);
        });

        $r = app(StopPlaceResolver::class)->resolve(self::LAT, self::LNG, $this->company());

        $this->assertSame('Plus code F587+PFJ, Ojo', $r['address']);
        $this->assertSame(['name' => 'Redeem Medical Center Annex', 'distance_m' => 504], $r['place']['landmark']);
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    /**
     * @param  array{name: string, distance_m: int}|null  $landmark
     */
    private function resolver(?array $landmark): StopPlaceResolver
    {
        return new class(app(\App\Services\Places\PlaceSearchService::class), app(MapboxGeocodingService::class), $landmark) extends StopPlaceResolver
        {
            public function __construct($places, $generic, private readonly ?array $fixedLandmark)
            {
                parent::__construct($places, $generic);
            }

            protected function landmark(float $lat, float $lng, ?Company $company, ?User $user): ?array
            {
                return $this->fixedLandmark;
            }
        };
    }

    /**
     * @param  array<string, mixed>  $result
     */
    private function genericReverse(array $result): void
    {
        $geo = Mockery::mock(MapboxGeocodingService::class);
        $geo->shouldReceive('reverseGeocodeCoordinates')->andReturn($result);
        $this->app->instance(MapboxGeocodingService::class, $geo);
    }

    private ?Company $company = null;

    private function company(): Company
    {
        return $this->company ??= Company::create([
            'company_id' => 'FAC-PLC-'.strtoupper((string) fake()->lexify('????')),
            'name' => 'Place Co',
            'country' => 'NG',
            'currency_code' => 'NGN',
            'team_size' => '11-50',
            'use_case' => 'Stop places',
            'status' => 'active',
            'activated_at' => now(),
            'field_activity_enabled' => true,
        ]);
    }

    /**
     * @param  array<string, mixed>  $attrs
     */
    private function stop(array $attrs = []): FieldStop
    {
        $company = $this->company();
        $user = User::factory()->create(['internal_role' => 'agent', 'is_active' => true]);
        DB::table('company_users')->insert(['company_id' => $company->id, 'user_id' => $user->id, 'role' => 'agent', 'joined_at' => now(), 'created_at' => now(), 'updated_at' => now()]);
        $trip = FieldActivitySession::query()->create([
            'company_id' => $company->id,
            'user_id' => $user->id,
            'source' => FieldActivitySession::SOURCE_FIELD_TRIP,
            'status' => 'completed',
            'started_at' => now()->subHour(),
            'ended_at' => now(),
        ]);

        return FieldStop::query()->create(array_merge([
            'field_activity_session_id' => $trip->id,
            'company_id' => $company->id,
            'user_id' => $user->id,
            'arrived_at' => now()->subMinutes(30),
            'departed_at' => now()->subMinutes(10),
            'latitude' => self::LAT,
            'longitude' => self::LNG,
            'duration_seconds' => 1200,
            'confidence' => 0.1,
            'match_type' => 'unknown',
            'classification' => 'pending',
            'source' => FieldStop::SOURCE_DETECTED,
            'location_status' => FieldStop::LOCATION_UNCONFIRMED,
        ], $attrs));
    }
}
