/**
 * Route planning shared by the agent and manager maps: profiles per mode,
 * time + distance labels, an estimate when directions are unavailable, and
 * the share text.
 */

export type TransportMode = 'driving' | 'cycling' | 'walking';

export const MODE_LABELS: Record<TransportMode, string> = {
  driving: 'Car',
  cycling: 'Two-wheeler',
  walking: 'Walking',
};

/**
 * Mapbox profiles. "Two-wheeler" here means motorbikes (okada), which use the
 * road network like cars but move through traffic: the free-flow driving
 * profile fits them far better than the bicycle profile (cycle lanes,
 * ~15 km/h, avoids main roads).
 */
export const PROFILE_MAP: Record<TransportMode, 'driving-traffic' | 'driving' | 'walking'> = {
  driving: 'driving-traffic',
  cycling: 'driving',
  walking: 'walking',
};

/** Typical door-to-door speeds (km/h) for an estimate when no route comes back. */
const FALLBACK_KMH: Record<TransportMode, number> = { driving: 25, cycling: 30, walking: 4.8 };
/** Roads are longer than a straight line. */
const DETOUR = 1.35;

export interface ModeRoute {
  /** Seconds. */
  duration: number;
  /** Metres. */
  distance: number;
  /** True when this is a straight-line estimate, not a real route. */
  estimated: boolean;
}

export function metersBetween(a: [number, number], b: [number, number]): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Estimated time and road distance from a straight line, for when directions fail. */
export function estimateRoute(origin: [number, number], destination: [number, number], mode: TransportMode): ModeRoute {
  const distance = metersBetween(origin, destination) * DETOUR;
  const duration = (distance / 1000 / FALLBACK_KMH[mode]) * 3600;
  return { duration, distance, estimated: true };
}

export function formatDurationSeconds(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h < 24) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return rh > 0 ? `${d} d ${rh} h` : `${d} d`;
}

export function formatDistanceMeters(meters: number | null | undefined): string {
  if (meters == null || !Number.isFinite(meters)) return '—';
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(meters < 10_000 ? 1 : 0)} km`;
}

/** Google Maps directions link to the destination (works on any phone or browser). */
export function directionsUrl(destination: { latitude: number; longitude: number }, mode: TransportMode): string {
  const travel = mode === 'walking' ? 'walking' : 'driving';
  return `https://www.google.com/maps/dir/?api=1&destination=${destination.latitude.toFixed(6)},${destination.longitude.toFixed(6)}&travelmode=${travel}`;
}

export function shareText(destination: { name: string; address?: string | null; latitude: number; longitude: number }, mode: TransportMode): string {
  const place = destination.address && destination.address !== destination.name ? `${destination.name}, ${destination.address}` : destination.name;
  return `${place}\n${directionsUrl(destination, mode)}`;
}

/**
 * Share a destination: the phone's share sheet when available, else copy the
 * text. Returns what happened (for the toast).
 */
export async function shareDestination(
  destination: { name: string; address?: string | null; latitude: number; longitude: number },
  mode: TransportMode,
  nav: { share?: (data: ShareData) => Promise<void>; clipboard?: { writeText: (t: string) => Promise<void> } } = typeof navigator !== 'undefined' ? navigator : {},
): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  const text = shareText(destination, mode);
  if (typeof nav.share === 'function') {
    try {
      await nav.share({ title: destination.name, text });
      return 'shared';
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    await nav.clipboard?.writeText(text);
    return nav.clipboard ? 'copied' : 'failed';
  } catch {
    return 'failed';
  }
}
