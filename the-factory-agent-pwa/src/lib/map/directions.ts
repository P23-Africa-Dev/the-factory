export type MapboxProfile = 'driving-traffic' | 'driving' | 'cycling' | 'walking';

/** One turn-by-turn step (for the navigation banner). */
export type RouteStep = {
  /** "Turn right onto Allen Avenue". */
  instruction: string;
  /** turn, depart, arrive, roundabout, merge, fork, … */
  type: string;
  /** right, left, slight right, sharp left, straight, uturn, … */
  modifier: string | null;
  /** Where the maneuver happens [lng, lat]. */
  location: [number, number];
  /** Street the step continues on. */
  name: string;
  /** Length of this step (m) and its time (s). */
  distance: number;
  duration: number;
};

export type DirectionsResult = {
  coords: [number, number][];
  duration: number; // seconds (from Mapbox API)
  distance: number; // meters  (from Mapbox API)
  /** Turn-by-turn steps (present when the API returned them). */
  steps?: RouteStep[];
};

const DIRECTIONS_BASE = 'https://api.mapbox.com/directions/v5/mapbox';
const ROUTE_CACHE = new Map<string, { result: DirectionsResult; fetchedAt: number }>();
const CACHE_TTL_MS = 5 * 60_000;
const INFLIGHT = new Map<string, Promise<DirectionsResult | null>>();

function cacheKey(
  origin: [number, number],
  destination: [number, number],
  profile: MapboxProfile,
): string {
  const oLng = origin[0].toFixed(5);
  const oLat = origin[1].toFixed(5);
  const dLng = destination[0].toFixed(5);
  const dLat = destination[1].toFixed(5);
  return `${profile}:${oLng},${oLat}→${dLng},${dLat}`;
}

/**
 * Fetch a road-following route using the Mapbox Directions API.
 * Returns geometry, accurate API duration (seconds), and distance (meters).
 * Defaults to `driving-traffic` for real-time congestion-aware car routing.
 */
export async function fetchDirectionsRoute(
  origin: [number, number],
  destination: [number, number],
  accessToken: string,
  profile: MapboxProfile = 'driving-traffic',
): Promise<DirectionsResult | null> {
  const key = cacheKey(origin, destination, profile);

  const cached = ROUTE_CACHE.get(key);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.result;
  }

  const inflight = INFLIGHT.get(key);
  if (inflight) return inflight;

  const promise = (async (): Promise<DirectionsResult | null> => {
    try {
      const url =
        `${DIRECTIONS_BASE}/${profile}/` +
        `${origin[0]},${origin[1]};${destination[0]},${destination[1]}` +
        `?geometries=geojson&overview=full&steps=true&access_token=${accessToken}`;

      const res = await fetch(url);
      if (!res.ok) return null;

      const data = (await res.json()) as {
        routes?: Array<{
          duration?: number;
          distance?: number;
          geometry?: { coordinates?: [number, number][] };
          legs?: Array<{
            steps?: Array<{
              distance?: number;
              duration?: number;
              name?: string;
              maneuver?: { instruction?: string; type?: string; modifier?: string; location?: [number, number] };
            }>;
          }>;
        }>;
      };

      const route = data?.routes?.[0];
      if (!route?.geometry?.coordinates?.length) return null;

      const steps: RouteStep[] = (route.legs ?? [])
        .flatMap((leg) => leg.steps ?? [])
        .filter((s) => Array.isArray(s.maneuver?.location))
        .map((s) => ({
          instruction: s.maneuver?.instruction ?? '',
          type: s.maneuver?.type ?? 'turn',
          modifier: s.maneuver?.modifier ?? null,
          location: s.maneuver!.location as [number, number],
          name: s.name ?? '',
          distance: s.distance ?? 0,
          duration: s.duration ?? 0,
        }));

      const result: DirectionsResult = {
        coords: route.geometry.coordinates,
        duration: route.duration ?? 0,
        distance: route.distance ?? 0,
        steps,
      };

      ROUTE_CACHE.set(key, { result, fetchedAt: Date.now() });
      return result;
    } catch {
      return null;
    } finally {
      INFLIGHT.delete(key);
    }
  })();

  INFLIGHT.set(key, promise);
  return promise;
}
