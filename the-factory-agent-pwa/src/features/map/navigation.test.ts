import { describe, expect, it } from 'vitest';
import type { RouteStep } from '@/lib/map/directions';
import {
  formatManeuverDistance,
  nextManeuver,
  progressAlongRoute,
  remainingTrip,
  shouldReroute,
  stepPositions,
} from './navigation';

// An L-shaped route: ~1.1 km north, then ~1.1 km east (Lagos).
const route: [number, number][] = [
  [3.38, 6.5],
  [3.38, 6.51],
  [3.39, 6.51],
];
const step = (type: string, modifier: string | null, location: [number, number], instruction: string, distance = 0): RouteStep => ({
  type, modifier, location, instruction, name: '', distance, duration: 0,
});
const steps: RouteStep[] = [
  step('depart', null, [3.38, 6.5], 'Head north'),
  step('turn', 'right', [3.38, 6.51], 'Turn right onto Allen Avenue', 1100),
  step('arrive', null, [3.39, 6.51], 'You have arrived'),
];

describe('trip navigation', () => {
  it('finds where the person is along the route and how far off it', () => {
    const p = progressAlongRoute(route, [3.3801, 6.505]); // halfway up the first leg, ~11 m east
    expect(Math.round(p.alongM / 10) * 10).toBe(560);
    expect(p.offRouteM).toBeGreaterThan(5);
    expect(p.offRouteM).toBeLessThan(20);
    expect(Math.round(p.totalM / 100)).toBe(22);
    expect(p.remaining[p.remaining.length - 1]).toEqual([3.39, 6.51]);
  });

  it('announces the next turn with its distance, then the arrival', () => {
    const positions = stepPositions(route, steps);
    const halfway = progressAlongRoute(route, [3.38, 6.505]);
    const next = nextManeuver(steps, positions, halfway.alongM)!;
    expect(next.step.instruction).toBe('Turn right onto Allen Avenue');
    expect(formatManeuverDistance(next.distanceM)).toBe('550 m');
    expect(next.then?.type).toBe('arrive');

    const pastTurn = progressAlongRoute(route, [3.385, 6.51]);
    expect(nextManeuver(steps, positions, pastTurn.alongM)!.step.type).toBe('arrive');
  });

  it('scales the remaining time by the distance left, with an arrival time', () => {
    const p = progressAlongRoute(route, [3.38, 6.51]); // at the corner: half done
    const r = remainingTrip(p, 600, Date.parse('2026-11-30T09:00:00Z'));
    // The east leg is a touch shorter than the north one at this latitude.
    expect(r.durationS).toBeGreaterThan(290);
    expect(r.durationS).toBeLessThan(310);
    expect(Math.abs(r.arrival.getTime() - Date.parse('2026-11-30T09:05:00Z'))).toBeLessThan(10_000);
  });

  it('reroutes only when clearly off the route', () => {
    expect(shouldReroute(progressAlongRoute(route, [3.3803, 6.505]), 10)).toBe(false); // ~33 m
    expect(shouldReroute(progressAlongRoute(route, [3.382, 6.505]), 10)).toBe(true); // ~220 m
  });
});
