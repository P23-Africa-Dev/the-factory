import {
  checkLocationSettings,
  getPermissionStatus,
  openAppSettings,
  requestForegroundPermission,
  type LocationPermissionStatus,
  type LocationSettingsResult,
} from '@/features/tracking/native/locationSettings';

export interface LocatedPosition {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  recordedAt: string;
}

export type LocateResult =
  | { ok: true; position: LocatedPosition }
  | { ok: false; reason: 'denied' | 'gps_off' | 'unavailable' | 'unsupported' };

export interface LocateDeps {
  getPermissionStatus: () => Promise<LocationPermissionStatus>;
  requestForegroundPermission: () => Promise<LocationPermissionStatus>;
  checkLocationSettings: (o: { highAccuracy?: boolean; showDialog?: boolean }) => Promise<LocationSettingsResult>;
  /** One position (high accuracy, falling back to a recent or coarse fix). */
  read: () => Promise<LocatedPosition>;
}

/**
 * "Show my location" done right, the same way a field trip starts:
 * 1. ask for location permission if it was never asked;
 * 2. on the Android app, if device location (GPS) is off, show Google's
 *    "Turn on device location?" dialog — the step the map was missing;
 * 3. read one position.
 */
export async function locateMe(deps: LocateDeps): Promise<LocateResult> {
  let status = await deps.getPermissionStatus();

  if (status.foreground !== 'granted') {
    if (status.native || status.foreground === 'prompt') {
      status = await deps.requestForegroundPermission();
    }
    if (status.native && status.foreground !== 'granted') return { ok: false, reason: 'denied' };
  }

  if (status.native && !status.locationServicesOn) {
    const settings = await deps.checkLocationSettings({ highAccuracy: true, showDialog: true });
    if (!settings.enabled) return { ok: false, reason: 'gps_off' };
  }

  try {
    return { ok: true, position: await deps.read() };
  } catch (err) {
    const code = (err as { code?: number })?.code;
    if (code === 1) return { ok: false, reason: 'denied' };
    if (code === -1) return { ok: false, reason: 'unsupported' };
    // Web: "position unavailable" usually means location is off on the device.
    if (code === 2 && !status.native) return { ok: false, reason: 'gps_off' };
    return { ok: false, reason: 'unavailable' };
  }
}

export const defaultLocateDeps = (read: LocateDeps['read']): LocateDeps => ({
  getPermissionStatus,
  requestForegroundPermission,
  checkLocationSettings,
  read,
});

export { openAppSettings };
