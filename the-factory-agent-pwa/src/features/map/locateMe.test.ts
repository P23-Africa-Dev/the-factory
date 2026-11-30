import { describe, expect, it, vi } from 'vitest';
import { locateMe, type LocateDeps } from './locateMe';

const granted = { foreground: 'granted', background: 'granted', locationServicesOn: true, precise: true, native: true } as const;
const position = { latitude: 6.5, longitude: 3.3, accuracyMeters: 8, recordedAt: '2026-11-30T10:00:00Z' };

function deps(over: Partial<LocateDeps> = {}): LocateDeps {
  return {
    getPermissionStatus: vi.fn(async () => ({ ...granted })),
    requestForegroundPermission: vi.fn(async () => ({ ...granted })),
    checkLocationSettings: vi.fn(async () => ({ enabled: true, resolution: 'already_on' as const })),
    read: vi.fn(async () => position),
    ...over,
  };
}

describe('show my location', () => {
  it('reads the position when everything is on', async () => {
    const d = deps();
    await expect(locateMe(d)).resolves.toEqual({ ok: true, position });
    expect(d.checkLocationSettings).not.toHaveBeenCalled();
  });

  it('asks Android to turn device location on when it is off (the missing step)', async () => {
    const d = deps({ getPermissionStatus: vi.fn(async () => ({ ...granted, locationServicesOn: false })) });
    await expect(locateMe(d)).resolves.toEqual({ ok: true, position });
    expect(d.checkLocationSettings).toHaveBeenCalledWith({ highAccuracy: true, showDialog: true });
  });

  it('stops with gps_off when the person declines the dialog', async () => {
    const d = deps({
      getPermissionStatus: vi.fn(async () => ({ ...granted, locationServicesOn: false })),
      checkLocationSettings: vi.fn(async () => ({ enabled: false, resolution: 'declined' as const })),
    });
    await expect(locateMe(d)).resolves.toEqual({ ok: false, reason: 'gps_off' });
    expect(d.read).not.toHaveBeenCalled();
  });

  it('requests permission first, and stops when it is refused', async () => {
    const d = deps({
      getPermissionStatus: vi.fn(async () => ({ ...granted, foreground: 'prompt' as const })),
      requestForegroundPermission: vi.fn(async () => ({ ...granted, foreground: 'denied' as const })),
    });
    await expect(locateMe(d)).resolves.toEqual({ ok: false, reason: 'denied' });
  });

  it('maps read errors: timeout → unavailable, web "unavailable" → gps_off', async () => {
    await expect(locateMe(deps({ read: vi.fn(async () => Promise.reject({ code: 3 })) }))).resolves.toEqual({ ok: false, reason: 'unavailable' });
    const web = { ...granted, native: false };
    await expect(
      locateMe(deps({ getPermissionStatus: vi.fn(async () => web), read: vi.fn(async () => Promise.reject({ code: 2 })) })),
    ).resolves.toEqual({ ok: false, reason: 'gps_off' });
  });
});
