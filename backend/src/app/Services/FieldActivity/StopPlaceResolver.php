<?php

declare(strict_types=1);

namespace App\Services\FieldActivity;

use App\Models\Company;
use App\Models\User;
use App\Services\Location\MapboxGeocodingService;
use App\Services\Places\PlaceSearchService;
use App\Support\GeoDistance;
use App\Support\PlusCode;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Where exactly a person stopped, in words a manager can act on.
 *
 * A plain reverse lookup returns "the nearest named thing", which in areas
 * with sparse address data can be a clinic 500 m away. This resolver only
 * accepts answers that are really about the spot:
 *   1. Google Geocoding: a house address (rooftop / interpolated) or the street;
 *   2. Mapbox: a house address within 40 m, else the street;
 *   3. Geoapify: a building within 30 m or a street within 60 m;
 *   4. otherwise the plus code (always computed, ~3 m) with the town.
 * The nearest named place is kept separately as a landmark with its distance
 * ("near X, 500 m"), never as the address.
 */
class StopPlaceResolver
{
    public const PRECISION_HOUSE = 'house';

    public const PRECISION_STREET = 'street';

    public const PRECISION_AREA = 'area';

    private const GOOGLE_DENIED_KEY = 'stop_place:google_unavailable';

    /** How far to look for a well-known place to mention ("near X, 650 m"). */
    public const LANDMARK_RADIUS_METERS = 1000;

    /** A generic reverse answer farther than this is about somewhere else. */
    private const GENERIC_MAX_METERS = 60.0;

    private ?string $geoLocality = null;

    public function __construct(
        private readonly PlaceSearchService $places,
        private readonly MapboxGeocodingService $genericReverse,
    ) {}

    /**
     * @return array{address: string, place: array<string, mixed>}
     */
    public function resolve(float $lat, float $lng, ?Company $company = null, ?User $user = null): array
    {
        // Cached per ~11 m cell: people stop at the same places every day.
        // v3: landmarks within 1 km, with the reverse-lookup fallback.
        $key = sprintf('stop_place:v3:%.4f:%.4f', $lat, $lng);
        $cached = Cache::get($key);
        if (is_array($cached) && isset($cached['address'], $cached['place'])) {
            return $cached;
        }

        $plusCode = PlusCode::short($lat, $lng);
        $this->geoLocality = null;
        $found =$this->fromGoogle($lat, $lng)
            ?? $this->fromMapbox($lat, $lng)
            ?? $this->fromGeoapify($lat, $lng)
            ?? $this->fromGenericReverse($lat, $lng, $company);
        $locality = $found['locality'] ?? $this->localityFromGeoapify($lat, $lng);

        $landmark = $this->landmark($lat, $lng, $company, $user);

        if ($found !== null && $found['address'] !== '') {
            $address = $found['address'];
            $precision = $found['precision'];
            $source = $found['source'];
        } else {
            $address = 'Plus code '.$plusCode.($locality ? ', '.$locality : '');
            $precision = self::PRECISION_AREA;
            $source = 'plus_code';
        }

        $result = [
            'address' => mb_substr($address, 0, 255),
            'place' => [
                'precision' => $precision,
                'plus_code' => $plusCode,
                'plus_code_full' => PlusCode::encode($lat, $lng),
                'locality' => $locality,
                'landmark' => $landmark,
                'source' => $source,
                'resolved_at' => now()->toIso8601String(),
            ],
        ];
        Cache::put($key, $result, now()->addDays(30));

        return $result;
    }

    /** Plus code and Maps link for any coordinates (no lookups). */
    public static function mapsUrl(float $lat, float $lng): string
    {
        return sprintf('https://www.google.com/maps/search/?api=1&query=%.6f,%.6f', $lat, $lng);
    }

    /**
     * @return array{address: string, precision: string, source: string, locality: ?string}|null
     */
    private function fromGoogle(float $lat, float $lng): ?array
    {
        $key = trim((string) config('places.providers.google.api_key'));
        if (
            $key === ''
            || ! config('places.providers.google.enabled', true)
            || ! config('places.providers.google.geocoding_enabled', false)
            || Cache::has(self::GOOGLE_DENIED_KEY)
        ) {
            return null;
        }

        try {
            $response = Http::timeout(3)->acceptJson()->get('https://maps.googleapis.com/maps/api/geocode/json', [
                'latlng' => sprintf('%.7f,%.7f', $lat, $lng),
                'result_type' => 'street_address|premise|route',
                'key' => $key,
            ]);
            $body = $response->json() ?? [];
            $status = (string) ($body['status'] ?? 'ERROR');
            if (in_array($status, ['REQUEST_DENIED', 'OVER_QUERY_LIMIT', 'OVER_DAILY_LIMIT', 'INVALID_REQUEST'], true) || ! $response->ok()) {
                // Off, unpaid or over quota: stop asking for a while.
                Cache::put(self::GOOGLE_DENIED_KEY, $status, now()->addHour());
                Log::info('field_activity.stop_place.google_unavailable', ['status' => $status, 'message' => $body['error_message'] ?? null]);

                return null;
            }

            foreach ($body['results'] ?? [] as $row) {
                $types = (array) ($row['types'] ?? []);
                $locationType = (string) ($row['geometry']['location_type'] ?? '');
                $formatted = trim((string) ($row['formatted_address'] ?? ''));
                if ($formatted === '') {
                    continue;
                }
                $isHouse = (in_array('street_address', $types, true) || in_array('premise', $types, true))
                    && in_array($locationType, ['ROOFTOP', 'RANGE_INTERPOLATED'], true);
                if ($isHouse) {
                    $pLat = (float) ($row['geometry']['location']['lat'] ?? $lat);
                    $pLng = (float) ($row['geometry']['location']['lng'] ?? $lng);
                    if (GeoDistance::haversineMeters($lat, $lng, $pLat, $pLng) <= 60) {
                        return ['address' => $formatted, 'precision' => self::PRECISION_HOUSE, 'source' => 'google', 'locality' => $this->googleLocality($row)];
                    }
                }
                if (in_array('route', $types, true)) {
                    return ['address' => $formatted, 'precision' => self::PRECISION_STREET, 'source' => 'google', 'locality' => $this->googleLocality($row)];
                }
            }
        } catch (Throwable $e) {
            Log::debug('field_activity.stop_place.google_failed', ['message' => $e->getMessage()]);
        }

        return null;
    }

    /**
     * @param  array<string, mixed>  $row
     */
    private function googleLocality(array $row): ?string
    {
        foreach ((array) ($row['address_components'] ?? []) as $c) {
            $types = (array) ($c['types'] ?? []);
            if (in_array('locality', $types, true) || in_array('administrative_area_level_2', $types, true)) {
                return (string) ($c['long_name'] ?? '') ?: null;
            }
        }

        return null;
    }

    /**
     * @return array{address: string, precision: string, source: string, locality: ?string}|null
     */
    private function fromMapbox(float $lat, float $lng): ?array
    {
        $token = trim((string) config('services.mapbox.server_token'));
        if ($token === '') {
            return null;
        }

        try {
            foreach (['address' => 40.0, 'street' => null] as $type => $maxMeters) {
                $features = Http::timeout(3)->acceptJson()->get('https://api.mapbox.com/search/geocode/v6/reverse', [
                    'longitude' => $lng,
                    'latitude' => $lat,
                    'types' => $type,
                    'access_token' => $token,
                ])->json('features') ?? [];
                $f = $features[0] ?? null;
                if (! is_array($f)) {
                    continue;
                }
                $address = trim((string) ($f['properties']['full_address'] ?? $f['properties']['name'] ?? ''));
                if ($address === '') {
                    continue;
                }
                if ($maxMeters !== null) {
                    [$fLng, $fLat] = $f['geometry']['coordinates'] ?? [$lng, $lat];
                    if (GeoDistance::haversineMeters($lat, $lng, (float) $fLat, (float) $fLng) > $maxMeters) {
                        continue;
                    }
                }
                $locality = $f['properties']['context']['place']['name']
                    ?? $f['properties']['context']['locality']['name']
                    ?? null;

                return [
                    'address' => $address,
                    'precision' => $type === 'address' ? self::PRECISION_HOUSE : self::PRECISION_STREET,
                    'source' => 'mapbox',
                    'locality' => is_string($locality) ? $locality : null,
                ];
            }
        } catch (Throwable $e) {
            Log::debug('field_activity.stop_place.mapbox_failed', ['message' => $e->getMessage()]);
        }

        return null;
    }

    /**
     * @return array{address: string, precision: string, source: string, locality: ?string}|null
     */
    private function fromGeoapify(float $lat, float $lng): ?array
    {
        foreach (['building' => 30.0, 'street' => 60.0] as $type => $maxMeters) {
            $row = $this->geoapify($lat, $lng, $type);
            if ($row === null) {
                continue;
            }
            // Even a miss names the town ("Ojo"), used next to the plus code.
            $this->geoLocality ??= isset($row['city']) ? (string) $row['city'] : null;
            $resultType = (string) ($row['result_type'] ?? '');
            $distance = (float) ($row['distance'] ?? INF);
            if ($resultType !== $type || $distance > $maxMeters) {
                continue;
            }
            $address = $type === 'building'
                ? trim((string) ($row['formatted'] ?? ''))
                : trim(implode(', ', array_filter([$row['street'] ?? null, $row['city'] ?? $row['county'] ?? null, $row['state'] ?? null])));
            if ($address === '') {
                continue;
            }

            return [
                'address' => $address,
                'precision' => $type === 'building' ? self::PRECISION_HOUSE : self::PRECISION_STREET,
                'source' => 'geoapify',
                'locality' => isset($row['city']) ? (string) $row['city'] : null,
            ];
        }

        return null;
    }

    /**
     * The shared reverse lookup (metered and cached by the places service). It
     * returns the nearest named thing of any kind, so it is only trusted when
     * that thing is right at the stop.
     *
     * @return array{address: string, precision: string, source: string, locality: ?string}|null
     */
    private function fromGenericReverse(float $lat, float $lng, ?Company $company): ?array
    {
        try {
            $r = $this->genericReverse->reverseGeocodeCoordinates($lat, $lng, $company);
        } catch (Throwable $e) {
            Log::debug('field_activity.stop_place.generic_failed', ['message' => $e->getMessage()]);

            return null;
        }
        $name = trim((string) ($r['place_name'] ?? ''));
        if ($name === '') {
            return null;
        }
        if (isset($r['latitude'], $r['longitude'])
            && GeoDistance::haversineMeters($lat, $lng, (float) $r['latitude'], (float) $r['longitude']) > self::GENERIC_MAX_METERS) {
            return null;
        }

        return ['address' => $name, 'precision' => self::PRECISION_STREET, 'source' => 'reverse', 'locality' => null];
    }

    private function localityFromGeoapify(float $lat, float $lng): ?string
    {
        if ($this->geoLocality !== null) {
            return $this->geoLocality;
        }
        $row = $this->geoapify($lat, $lng, 'city');

        return isset($row['city']) ? (string) $row['city'] : (isset($row['county']) ? (string) $row['county'] : null);
    }

    /**
     * @return array<string, mixed>|null
     */
    private function geoapify(float $lat, float $lng, string $type): ?array
    {
        $key = trim((string) config('places.providers.geoapify.api_key'));
        if ($key === '' || ! config('places.providers.geoapify.enabled', true)) {
            return null;
        }
        try {
            $base = rtrim((string) config('places.providers.geoapify.base_url', 'https://api.geoapify.com'), '/');
            $row = Http::timeout(3)->acceptJson()->get($base.'/v1/geocode/reverse', [
                'lat' => $lat,
                'lon' => $lng,
                'type' => $type,
                'format' => 'json',
                'apiKey' => $key,
            ])->json('results.0');

            return is_array($row) ? $row : null;
        } catch (Throwable $e) {
            Log::debug('field_activity.stop_place.geoapify_failed', ['message' => $e->getMessage()]);

            return null;
        }
    }

    /**
     * The nearest named place within 1 km, as context ("near X, 120 m").
     *
     * @return array{name: string, distance_m: int}|null
     */
    protected function landmark(float $lat, float $lng, ?Company $company, ?User $user): ?array
    {
        return $this->landmarkFromPlaces($lat, $lng, $company, $user)
            ?? $this->landmarkFromGeoapifyReverse($lat, $lng);
    }

    /**
     * Fallback where the places data is thin (or the company's map credits
     * are used up): Geoapify's reverse lookup lists named places around the
     * spot with their distance (e.g. a clinic 504 m away).
     *
     * @return array{name: string, distance_m: int}|null
     */
    private function landmarkFromGeoapifyReverse(float $lat, float $lng): ?array
    {
        $key = trim((string) config('places.providers.geoapify.api_key'));
        if ($key === '' || ! config('places.providers.geoapify.enabled', true)) {
            return null;
        }
        try {
            $base = rtrim((string) config('places.providers.geoapify.base_url', 'https://api.geoapify.com'), '/');
            $rows = Http::timeout(3)->acceptJson()->get($base.'/v1/geocode/reverse', [
                'lat' => $lat,
                'lon' => $lng,
                'limit' => 5,
                'format' => 'json',
                'apiKey' => $key,
            ])->json('results') ?? [];
            $best = null;
            foreach ($rows as $row) {
                $name = trim((string) ($row['name'] ?? ''));
                $d = (float) ($row['distance'] ?? INF);
                // Named places only (not towns or streets), within reach.
                if ($name === '' || ! in_array($row['result_type'] ?? '', ['amenity', 'building'], true) || $d > self::LANDMARK_RADIUS_METERS) {
                    continue;
                }
                if ($best === null || $d < $best['distance_m']) {
                    $best = ['name' => mb_substr($name, 0, 120), 'distance_m' => (int) round($d)];
                }
            }

            return $best;
        } catch (Throwable $e) {
            Log::debug('field_activity.stop_place.landmark_reverse_failed', ['message' => $e->getMessage()]);

            return null;
        }
    }

    /**
     * @return array{name: string, distance_m: int}|null
     */
    private function landmarkFromPlaces(float $lat, float $lng, ?Company $company, ?User $user): ?array
    {
        if ($company === null) {
            return null;
        }
        try {
            $outcome = $this->places->nearby(
                lat: $lat,
                lng: $lng,
                radiusM: self::LANDMARK_RADIUS_METERS,
                categories: null,
                limit: 10,
                company: $company,
                user: $user,
                source: 'field_activity',
            );
            $best = null;
            foreach ($outcome->results as $p) {
                $name = trim((string) ($p->name ?? ''));
                if ($name === '') {
                    continue;
                }
                $d = GeoDistance::haversineMeters($lat, $lng, (float) $p->latitude, (float) $p->longitude);
                if ($d <= self::LANDMARK_RADIUS_METERS && ($best === null || $d < $best['distance_m'])) {
                    $best = ['name' => mb_substr($name, 0, 120), 'distance_m' => (int) round($d)];
                }
            }

            return $best;
        } catch (Throwable $e) {
            Log::debug('field_activity.stop_place.landmark_failed', ['message' => $e->getMessage()]);

            return null;
        }
    }
}
