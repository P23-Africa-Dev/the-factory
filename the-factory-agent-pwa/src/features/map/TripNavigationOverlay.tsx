'use client';

import React, { useState } from 'react';
import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Loader2,
  Navigation,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react';
import type { RouteStep } from '@/lib/map/directions';
import { formatDistanceMeters, formatDurationSeconds } from './routePlanner';
import { formatManeuverDistance, maneuverText, type NextManeuver, type RemainingTrip } from './navigation';

function ManeuverIcon({ step, size }: { step: RouteStep; size: number }) {
  const m = step.modifier ?? '';
  if (step.type === 'arrive') return <Flag size={size} />;
  if (step.type === 'roundabout' || step.type === 'rotary') return m.includes('left') ? <RotateCcw size={size} /> : <RotateCw size={size} />;
  if (m === 'uturn') return <RotateCcw size={size} />;
  if (m === 'sharp right' || m === 'right') return <CornerUpRight size={size} />;
  if (m === 'sharp left' || m === 'left') return <CornerUpLeft size={size} />;
  if (m === 'slight right') return <ArrowUpRight size={size} />;
  if (m === 'slight left') return <ArrowUpLeft size={size} />;
  return <ArrowUp size={size} />;
}

/**
 * Navigation view while on a trip toward a place, in the spirit of Google
 * Maps: next-turn banner on top, time / distance / arrival at the bottom,
 * end (✕) and hand-off to Google Maps, live speed.
 */
export function TripNavigationOverlay({
  destinationName,
  maneuver,
  remaining,
  speedKmh,
  rerouting,
  ending,
  onEnd,
  onOpenGoogleMaps,
}: {
  destinationName: string;
  maneuver: NextManeuver | null;
  remaining: RemainingTrip | null;
  speedKmh: number | null;
  rerouting: boolean;
  ending: boolean;
  onEnd: () => void;
  onOpenGoogleMaps: () => void;
}) {
  const [confirmEnd, setConfirmEnd] = useState(false);
  const arrived = remaining != null && remaining.distanceM < 40;

  return (
    <>
      {/* Next turn */}
      <div className="pointer-events-none absolute inset-x-3 top-[calc(env(safe-area-inset-top,0px)+44px)] z-30">
        <div className="pointer-events-auto overflow-hidden rounded-2xl bg-[#0F6B4E] text-white shadow-xl">
          <div className="flex items-center gap-3 px-4 py-3">
            <span className="shrink-0">
              {rerouting ? (
                <Loader2 size={34} className="animate-spin" />
              ) : arrived ? (
                <Flag size={34} />
              ) : maneuver ? (
                <ManeuverIcon step={maneuver.step} size={38} />
              ) : (
                <ArrowUp size={38} />
              )}
            </span>
            <div className="min-w-0 flex-1">
              {rerouting ? (
                <p className="text-lg font-bold">Finding a new route…</p>
              ) : arrived ? (
                <>
                  <p className="text-xl font-bold leading-tight">You have arrived</p>
                  <p className="truncate text-sm text-white/85">{destinationName}</p>
                </>
              ) : maneuver ? (
                <>
                  <p className="text-2xl font-bold leading-tight">{formatManeuverDistance(maneuver.distanceM)}</p>
                  <p className="line-clamp-2 text-sm font-semibold leading-snug text-white/95">{maneuverText(maneuver.step)}</p>
                </>
              ) : (
                <>
                  <p className="text-lg font-bold leading-tight">Head to {destinationName}</p>
                  <p className="text-xs text-white/80">Follow the blue line</p>
                </>
              )}
            </div>
          </div>
          {!rerouting && !arrived && maneuver?.then && (
            <div className="flex items-center gap-2 bg-[#0A5A41] px-4 py-1.5 text-sm font-semibold">
              Then <ManeuverIcon step={maneuver.then} size={18} />
              <span className="truncate text-xs font-medium text-white/80">{maneuver.then.name}</span>
            </div>
          )}
        </div>
      </div>

      {/* Speed */}
      {speedKmh != null && (
        <div className="pointer-events-none absolute bottom-[132px] left-4 z-30 flex h-14 w-14 flex-col items-center justify-center rounded-full border border-gray-200 bg-white text-[#09232D] shadow-lg">
          <span className="text-lg font-bold leading-none">{Math.round(speedKmh)}</span>
          <span className="text-[9px] font-semibold text-gray-500">km/h</span>
        </div>
      )}

      {/* Time / distance / arrival */}
      <div className="absolute inset-x-0 bottom-0 z-30 rounded-t-3xl bg-white px-4 pb-[calc(env(safe-area-inset-bottom,0px)+14px)] pt-3 text-[#09232D] shadow-[0_-6px_24px_rgba(0,0,0,0.15)]">
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-gray-200" />
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setConfirmEnd(true)}
            disabled={ending}
            aria-label="End trip"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-gray-200 active:bg-gray-100 disabled:opacity-60"
          >
            {ending ? <Loader2 size={20} className="animate-spin" /> : <X size={22} />}
          </button>
          <div className="min-w-0 flex-1 text-center">
            <p className="text-2xl font-bold leading-tight text-[#0F6B4E]">
              {remaining ? formatDurationSeconds(remaining.durationS) : '—'}
            </p>
            <p className="truncate text-sm text-gray-500">
              {remaining
                ? `${formatDistanceMeters(remaining.distanceM)} · ${remaining.arrival.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                : `To ${destinationName}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenGoogleMaps}
            aria-label="Navigate in Google Maps"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#E8F0FE] text-[#1A73E8] active:scale-95"
          >
            <Navigation size={22} />
          </button>
        </div>
      </div>

      {confirmEnd && (
        <div className="fixed inset-0 z-[60000] flex items-end justify-center bg-black/50" role="dialog" aria-modal="true" aria-label="End trip">
          <div className="w-full max-w-md rounded-t-[28px] bg-white px-5 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] pt-5 text-[#09232D]">
            <h2 className="text-[16px] font-semibold">End this trip?</h2>
            <p className="mt-1 text-[13px] text-gray-500">Your route and stops are saved to Journey History.</p>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setConfirmEnd(false)} className="h-12 flex-1 rounded-2xl border border-gray-200 text-[13px] font-medium">
                Keep going
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmEnd(false);
                  onEnd();
                }}
                className="h-12 flex-1 rounded-2xl bg-[#FD6046] text-[13px] font-semibold text-white"
              >
                End trip
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
