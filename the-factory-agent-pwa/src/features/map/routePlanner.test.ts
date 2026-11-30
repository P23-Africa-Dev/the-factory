import { describe, expect, it, vi } from 'vitest';
import { directionsUrl, estimateRoute, formatDistanceMeters, formatDurationSeconds, PROFILE_MAP, shareDestination } from './routePlanner';

const dest = { name: 'Ikeja City Mall', address: 'Obafemi Awolowo Way, Ikeja', latitude: 6.6137, longitude: 3.3582 };

describe('route planner', () => {
  it('formats time and distance for the mode buttons', () => {
    expect(formatDurationSeconds(14 * 60)).toBe('14 min');
    expect(formatDurationSeconds(3 * 3600 + 5 * 60)).toBe('3 h 5 min');
    expect(formatDurationSeconds(null)).toBe('—');
    expect(formatDistanceMeters(6234)).toBe('6.2 km');
    expect(formatDistanceMeters(18_400)).toBe('18 km');
    expect(formatDistanceMeters(240)).toBe('240 m');
  });

  it('two-wheelers (motorbikes) use the road network, not bicycle routes', () => {
    expect(PROFILE_MAP.cycling).toBe('driving');
    expect(PROFILE_MAP.driving).toBe('driving-traffic');
  });

  it('estimates when no route comes back, and marks it as an estimate', () => {
    const e = estimateRoute([3.3, 6.5], [3.3, 6.59], 'walking'); // ~10 km straight
    expect(e.estimated).toBe(true);
    expect(e.distance).toBeGreaterThan(13_000);
    expect(Math.round(e.duration / 60)).toBeGreaterThan(150);
  });

  it('shares with the phone share sheet, else copies a Google Maps link', async () => {
    const share = vi.fn(async (_data: ShareData) => undefined);
    await expect(shareDestination(dest, 'driving', { share })).resolves.toBe('shared');
    expect(share.mock.calls[0]?.[0]?.text).toContain(directionsUrl(dest, 'driving'));

    const writeText = vi.fn(async (_text: string) => undefined);
    await expect(shareDestination(dest, 'walking', { clipboard: { writeText } })).resolves.toBe('copied');
    expect(writeText.mock.calls[0]?.[0]).toContain('travelmode=walking');

    const cancel = vi.fn(async () => Promise.reject(Object.assign(new Error('x'), { name: 'AbortError' })));
    await expect(shareDestination(dest, 'driving', { share: cancel, clipboard: { writeText } })).resolves.toBe('cancelled');
  });
});
