'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { env } from '@/constants/env';
import { getMapboxPublicToken } from '@/lib/map/public-env';
import { fetchDirectionsRoute, type DirectionsResult } from '@/lib/map/directions';
import { PROFILE_MAP, type TransportMode } from './routePlanner';
import {
  nextManeuver,
  progressAlongRoute,
  remainingTrip,
  shouldReroute,
  stepPositions,
  type NextManeuver,
  type RemainingTrip,
} from './navigation';

type LngLat = [number, number];

const REROUTE_COOLDOWN_MS = 20_000;

/**
 * Turn-by-turn state for a trip toward a place: the route is planned once
 * from where the person is (and again only when they leave it), and progress,
 * next maneuver and time left follow each GPS fix.
 */
export function useTripNavigation({
  active,
  position,
  accuracyM,
  destination,
  mode,
}: {
  active: boolean;
  position: LngLat | null;
  accuracyM: number | null;
  destination: LngLat | null;
  mode: TransportMode;
}): {
  remainingCoords: LngLat[] | null;
  maneuver: NextManeuver | null;
  remaining: RemainingTrip | null;
  rerouting: boolean;
} {
  // Where the current route was planned from (set on start and on reroute).
  const [origin, setOrigin] = useState<LngLat | null>(null);
  const [route, setRoute] = useState<{ key: string; result: DirectionsResult } | null>(null);
  const lastRerouteAt = useRef(0);

  const hasPosition = position != null;
  useEffect(() => {
    if (!active) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- leave navigation
      setOrigin(null);
      setRoute(null);
      return;
    }
    if (!origin && position) setOrigin(position);
    // Plan once a position is known; later fixes don't replan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, hasPosition, origin]);

  const destLng = destination?.[0];
  const destLat = destination?.[1];
  const routeKey = origin && destLng != null && destLat != null ? `${mode}:${origin.join(',')}>${destLng},${destLat}` : null;

  useEffect(() => {
    if (!routeKey || !origin || destLng == null || destLat == null) return;
    const token = getMapboxPublicToken() || env.MAPBOX_TOKEN;
    if (!token) return;
    let cancelled = false;
    void fetchDirectionsRoute(origin, [destLng, destLat], token, PROFILE_MAP[mode]).then((result) => {
      if (!cancelled && result && result.coords.length > 1) setRoute({ key: routeKey, result });
    });
    return () => {
      cancelled = true;
    };
  }, [routeKey, origin, destLng, destLat, mode]);

  const result = route?.result ?? null;
  const positions = useMemo(() => (result?.steps ? stepPositions(result.coords, result.steps) : []), [result]);
  const progress = useMemo(
    () => (active && result && position ? progressAlongRoute(result.coords, position) : null),
    [active, result, position],
  );

  // Left the route: plan again from here (not more than every 20 s).
  const offRoute = progress != null && shouldReroute(progress, accuracyM);
  useEffect(() => {
    if (!offRoute || !position) return;
    const now = Date.now();
    if (now - lastRerouteAt.current < REROUTE_COOLDOWN_MS) return;
    lastRerouteAt.current = now;
    setOrigin(position);
  }, [offRoute, position]);

  const rerouting = active && routeKey != null && route?.key !== routeKey;
  const maneuver = useMemo(
    () => (progress && result?.steps?.length ? nextManeuver(result.steps, positions, progress.alongM) : null),
    [progress, result, positions],
  );
  const remaining = useMemo(
    () => (progress && result ? remainingTrip(progress, result.duration) : null),
    [progress, result],
  );

  return {
    // Off the road (inside a compound, a car park): join the marker to the route.
    remainingCoords: progress
      ? progress.offRouteM > 8 && position
        ? [position, ...progress.remaining]
        : progress.remaining
      : result?.coords ?? null,
    maneuver,
    remaining,
    rerouting,
  };
}
