import type { RouteStep } from '@/lib/map/directions';

/**
 * Turn-by-turn navigation over a planned route (like Google Maps while
 * driving): where the person is along the route, the next maneuver and its
 * distance, what is left, and whether they left the route (reroute).
 */

type LngLat = [number, number];

const M_PER_DEG_LAT = 111_320;

/** Metres east/north of `origin` (accurate enough over a city route). */
function toXY(p: LngLat, origin: LngLat): [number, number] {
  const kx = M_PER_DEG_LAT * Math.cos((origin[1] * Math.PI) / 180);
  return [(p[0] - origin[0]) * kx, (p[1] - origin[1]) * M_PER_DEG_LAT];
}

export interface RouteProgress {
  /** Metres travelled along the route to the closest point. */
  alongM: number;
  /** How far the person is from the route line. */
  offRouteM: number;
  totalM: number;
  /** The rest of the route, starting at the person's projected position. */
  remaining: LngLat[];
}

/** Project a position onto the route polyline. */
export function progressAlongRoute(coords: LngLat[], position: LngLat): RouteProgress {
  if (coords.length < 2) return { alongM: 0, offRouteM: 0, totalM: 0, remaining: coords };
  const origin = coords[0];
  const p = toXY(position, origin);
  let best = { dist: Infinity, along: 0, seg: 0, point: coords[0] as LngLat };
  let cum = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const a = toXY(coords[i], origin);
    const b = toXY(coords[i + 1], origin);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    const t = len > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (len * len))) : 0;
    const qx = a[0] + t * dx;
    const qy = a[1] + t * dy;
    const d = Math.hypot(p[0] - qx, p[1] - qy);
    if (d < best.dist) {
      const lng = coords[i][0] + t * (coords[i + 1][0] - coords[i][0]);
      const lat = coords[i][1] + t * (coords[i + 1][1] - coords[i][1]);
      best = { dist: d, along: cum + t * len, seg: i, point: [lng, lat] };
    }
    cum += len;
  }
  return { alongM: best.along, offRouteM: best.dist, totalM: cum, remaining: [best.point, ...coords.slice(best.seg + 1)] };
}

/** Where each step's maneuver sits along the route (metres from the start). */
export function stepPositions(coords: LngLat[], steps: RouteStep[]): number[] {
  return steps.map((s) => progressAlongRoute(coords, s.location).alongM);
}

export interface NextManeuver {
  step: RouteStep;
  /** Metres from the person to the maneuver. */
  distanceM: number;
  /** The one after ("Then …"), when it comes soon. */
  then: RouteStep | null;
}

/** The next maneuver ahead of `alongM` (skipping the departure). */
export function nextManeuver(steps: RouteStep[], positions: number[], alongM: number): NextManeuver | null {
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].type === 'depart') continue;
    if (positions[i] > alongM + 3) {
      const after = steps[i + 1];
      return {
        step: steps[i],
        distanceM: Math.max(0, positions[i] - alongM),
        then: after && after.type !== 'arrive' && after.distance < 400 ? after : after?.type === 'arrive' ? after : null,
      };
    }
  }
  return null;
}

export interface RemainingTrip {
  distanceM: number;
  durationS: number;
  /** Clock time of arrival. */
  arrival: Date;
}

/** What is left, scaling the route's time by the distance remaining. */
export function remainingTrip(progress: RouteProgress, routeDurationS: number, now: number = Date.now()): RemainingTrip {
  const distanceM = Math.max(0, progress.totalM - progress.alongM);
  const ratio = progress.totalM > 0 ? distanceM / progress.totalM : 0;
  const durationS = routeDurationS * ratio;
  return { distanceM, durationS, arrival: new Date(now + durationS * 1000) };
}

/** Off the route long enough to plan a new one from here. */
export function shouldReroute(progress: RouteProgress, accuracyM: number | null): boolean {
  const tolerance = Math.max(60, Math.min(150, (accuracyM ?? 20) * 2));
  return progress.offRouteM > tolerance;
}

/** Banner distance: "450 m", "1.2 km", "Now". */
export function formatManeuverDistance(m: number): string {
  if (m < 15) return 'Now';
  if (m < 1000) return `${m < 100 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

/** Short instruction when Mapbox has none ("Turn right onto Allen Avenue"). */
export function maneuverText(step: RouteStep): string {
  if (step.instruction) return step.instruction;
  const onto = step.name ? ` onto ${step.name}` : '';
  if (step.type === 'arrive') return 'You have arrived';
  if (step.modifier) return `${step.modifier[0].toUpperCase()}${step.modifier.slice(1)}${onto}`;
  return `Continue${onto}`;
}
