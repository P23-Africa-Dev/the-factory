'use client';

import { useEffect, useMemo, useState } from 'react';
import { fetchDirectionsRoute } from '@/lib/map/directions';
import { getMapboxPublicToken } from '@/lib/map/public-env';
import { env } from '@/constants/env';
import { estimateRoute, PROFILE_MAP, type ModeRoute, type TransportMode } from './routePlanner';

const MODES: TransportMode[] = ['driving', 'cycling', 'walking'];

type Fetched = Partial<Record<TransportMode, { duration: number; distance: number; coords: [number, number][] }>>;

/**
 * Routes for car, two-wheeler and walking between two points: the road route
 * where Mapbox has one, else a marked straight-line estimate.
 */
export function useModeRoutes(origin: [number, number] | null, destination: [number, number] | null) {
  const [fetched, setFetched] = useState<{ key: string; routes: Fetched } | null>(null);
  const key = origin && destination ? `${origin.join(',')}>${destination.join(',')}` : null;

  useEffect(() => {
    if (!origin || !destination || !key) return undefined;
    const token = getMapboxPublicToken() || env.MAPBOX_TOKEN;
    let cancelled = false;
    void Promise.all(
      MODES.map((m) =>
        (token ? fetchDirectionsRoute(origin, destination, token, PROFILE_MAP[m]) : Promise.resolve(null)).then((r) => [m, r] as const),
      ),
    ).then((results) => {
      if (cancelled) return;
      const routes: Fetched = {};
      for (const [m, r] of results) if (r && r.coords.length > 1) routes[m] = { duration: r.duration, distance: r.distance, coords: r.coords };
      setFetched({ key, routes });
    });
    return () => {
      cancelled = true;
    };
    // Origin/destination are captured by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const loading = key != null && fetched?.key !== key;
  const routes = useMemo((): Partial<Record<TransportMode, ModeRoute>> => {
    if (!origin || !destination || loading) return {};
    const out: Partial<Record<TransportMode, ModeRoute>> = {};
    for (const m of MODES) {
      const r = fetched?.routes[m];
      out[m] = r ? { duration: r.duration, distance: r.distance, estimated: false } : estimateRoute(origin, destination, m);
    }
    return out;
  }, [origin, destination, loading, fetched]);

  const lineFor = (mode: TransportMode): [number, number][] =>
    fetched?.key === key && fetched.routes[mode] ? fetched.routes[mode]!.coords : origin && destination ? [origin, destination] : [];

  return { routes, loading, lineFor };
}
