'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/lib/toast';
import { isNativeAndroid } from '@/features/tracking/native/capacitorPlatform';
import { useGeolocation } from '@/features/tracking/hooks/useGeolocation';
import { defaultLocateDeps, locateMe, openAppSettings, type LocatedPosition, type LocateResult } from './locateMe';

/** One read at a time across the whole app (map buttons, search, recenter). */
let inFlight: Promise<LocateResult> | null = null;
const listeners = new Set<(busy: boolean) => void>();
function setBusy(b: boolean) {
  listeners.forEach((l) => l(b));
}

/**
 * Find the person's position with the steps a real map app takes: permission,
 * Android's "turn on location" dialog, then a fix. Failures show ONE clear
 * toast with a way to fix it (no stacking, no silent failures).
 */
export function useLocateMe() {
  const { resolveCurrentPosition } = useGeolocation();
  const [busy, setBusyState] = useState<boolean>(() => inFlight !== null);
  // "Try again" / "Turn on" in the toast run the same flow again.
  const retryRef = useRef<() => void>(() => {});

  useEffect(() => {
    listeners.add(setBusyState);
    return () => {
      listeners.delete(setBusyState);
    };
  }, []);

  const locate = useCallback(
    async (options: { quiet?: boolean } = {}): Promise<LocatedPosition | null> => {
      if (!inFlight) {
        setBusy(true);
        inFlight = locateMe(
          defaultLocateDeps(async () => {
            const loc = await resolveCurrentPosition();
            return {
              latitude: loc.coords.latitude,
              longitude: loc.coords.longitude,
              accuracyMeters: loc.coords.accuracy ?? null,
              recordedAt: new Date(loc.timestamp || Date.now()).toISOString(),
            };
          }),
        ).finally(() => {
          inFlight = null;
          setBusy(false);
        });
      }
      const result = await inFlight;
      if (result.ok) return result.position;
      if (!options.quiet) explain(result.reason, () => retryRef.current());
      return null;
    },
    [resolveCurrentPosition],
  );

  useEffect(() => {
    retryRef.current = () => void locate();
  }, [locate]);

  return { locate, busy };
}

function explain(reason: Exclude<LocateResult, { ok: true }>['reason'], retry: () => void): void {
  const native = isNativeAndroid();
  switch (reason) {
    case 'denied':
      toast.error(
        'Location access needed',
        native ? 'Allow location for Factory 23 in Settings, then try again.' : 'Allow location for this site in your browser settings, then try again.',
        { id: 'locate-me', action: native ? { label: 'Open settings', onClick: () => void openAppSettings() } : undefined },
      );
      return;
    case 'gps_off':
      toast.error('Location is off', 'Turn on device location to see where you are.', {
        id: 'locate-me',
        action: { label: 'Turn on', onClick: retry },
      });
      return;
    case 'unsupported':
      toast.error('Location not available', 'This device or browser cannot share its location.', { id: 'locate-me' });
      return;
    default:
      toast.error("Can't find you right now", 'GPS signal is weak. Move to an open area and try again.', {
        id: 'locate-me',
        action: { label: 'Try again', onClick: retry },
      });
  }
}
