'use client';

import React from 'react';
import { Info, Loader2, MapPin, Navigation, Play, Square } from 'lucide-react';
import { formatDistanceMeters, formatDurationSeconds, MODE_LABELS, type ModeRoute, type TransportMode } from './routePlanner';

const MODES: Array<{ mode: TransportMode; icon: string }> = [
  { mode: 'driving', icon: '/assets/car-02.png' },
  { mode: 'cycling', icon: '/assets/motorbike-02.png' },
  { mode: 'walking', icon: '/assets/walking.png' },
];

/**
 * The bottom sheet's route section (both maps): time and distance for car,
 * two-wheeler and walking, share / tasks / close, and a clear prompt before a
 * destination is chosen (instead of "---").
 */
export function RouteModesSheet({
  transportMode,
  onSelectMode,
  routes,
  hasDestination,
  loading,
  onChooseDestination,
  onShare,
  onCancel,
  onOpenTasks,
  note,
}: {
  transportMode: TransportMode;
  onSelectMode: (mode: TransportMode) => void;
  routes: Partial<Record<TransportMode, ModeRoute>>;
  hasDestination: boolean;
  loading: boolean;
  onChooseDestination: () => void;
  onShare: () => void;
  onCancel: () => void;
  /** Agents only: open "Your tasks". */
  onOpenTasks?: () => void;
  /** Small line under the modes (e.g. "Tracking records your real GPS path"). */
  note?: string | null;
}) {
  const anyEstimate = MODES.some(({ mode }) => routes[mode]?.estimated);
  const selected = hasDestination ? routes[transportMode] : undefined;
  return (
    <div className="px-5 pb-3 text-[#09232D]">
      <div className="mb-4 flex items-center justify-between">
        {/* The selected mode and its distance, e.g. "Two-wheeler · 15 km". */}
        <h4 className="font-sans text-base font-bold text-[#09232D]">
          {MODE_LABELS[transportMode]}
          {selected && (
            <span className="font-semibold text-[#1D7293]">
              {' · '}
              {selected.estimated ? '~' : ''}
              {formatDistanceMeters(selected.distance)}
            </span>
          )}
        </h4>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onShare}
            disabled={!hasDestination}
            aria-label="Share destination"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E5E9EB] transition-colors hover:bg-[#D9DFE2] disabled:opacity-40"
          >
            <img src="/assets/send-icon.png" alt="" className="h-[25px] w-[25px] object-contain" />
          </button>
          {onOpenTasks && (
            <button
              type="button"
              onClick={onOpenTasks}
              aria-label="Your tasks"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E5E9EB] transition-colors hover:bg-[#D9DFE2]"
            >
              <img src="/assets/task-icon.png" alt="" className="h-[25px] w-[25px] object-contain" />
            </button>
          )}
          <button
            type="button"
            onClick={onCancel}
            disabled={!hasDestination}
            aria-label="Clear route"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E5E9EB] transition-colors hover:bg-[#D9DFE2] disabled:opacity-40"
          >
            <img src="/assets/cancel-icon.png" alt="" className="h-[25px] w-[25px] object-contain" />
          </button>
        </div>
      </div>

      <div className="mb-3 h-[1px] bg-gray-200" />

      {!hasDestination ? (
        <button
          type="button"
          onClick={onChooseDestination}
          className="flex w-full items-center gap-3 rounded-2xl bg-[#F1F4F5] px-4 py-3 text-left active:bg-[#E5E9EB]"
        >
          <MapPin size={18} className="shrink-0 text-[#FD6046]" />
          <span className="flex-1">
            <span className="block text-sm font-semibold">Choose a destination</span>
            <span className="block text-xs text-gray-500">See the time and distance by car, two-wheeler or on foot</span>
          </span>
        </button>
      ) : (
        <>
          <div className="flex items-stretch justify-around">
            {MODES.map(({ mode, icon }) => {
              const r = routes[mode];
              const active = transportMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onSelectMode(mode)}
                  aria-pressed={active}
                  aria-label={`${MODE_LABELS[mode]}${r ? `, ${formatDurationSeconds(r.duration)}, ${formatDistanceMeters(r.distance)}` : ''}`}
                  className="relative flex flex-1 flex-row items-center justify-center gap-2 py-2 focus:outline-none"
                >
                  <img src={icon} alt="" className="h-[24px] w-[24px] object-contain" />
                  {loading && !r ? (
                    <span className="h-3 w-12 animate-pulse rounded bg-gray-200" />
                  ) : (
                    <span className={`font-sans text-xs ${active ? 'font-bold text-[#09232D]' : 'font-medium text-gray-500'}`}>
                      {r ? `${r.estimated ? '~' : ''}${formatDurationSeconds(r.duration)}` : '—'}
                    </span>
                  )}
                  {active && <span className="absolute bottom-0 left-1/4 right-1/4 h-1 rounded-full bg-[#0091FF]" />}
                </button>
              );
            })}
          </div>
          {(anyEstimate || note) && (
            <p className="mt-2 flex items-start gap-1.5 text-[11px] text-gray-500">
              <Info size={12} className="mt-0.5 shrink-0" />
              {anyEstimate ? 'Estimate (no road route available right now). ' : ''}
              {note ?? ''}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Buttons for a place destination (not a task): start a field trip toward it,
 * or hand off to Google Maps. While a trip runs: navigate + end.
 */
export function TripStartButtons({
  onTrip,
  busy,
  onStartTrip,
  onNavigate,
  onEndTrip,
}: {
  onTrip: boolean;
  busy: boolean;
  onStartTrip: () => void;
  onNavigate: () => void;
  onEndTrip: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 px-5">
      {onTrip ? (
        <button
          type="button"
          onClick={onEndTrip}
          disabled={busy}
          className="flex h-[56px] w-full items-center justify-center gap-2 rounded-[60px] bg-[#FD6046] text-sm font-bold text-white active:scale-[0.98] disabled:opacity-60"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Square size={14} fill="currentColor" />} End trip
        </button>
      ) : (
        <button
          type="button"
          onClick={onStartTrip}
          disabled={busy}
          style={{ background: 'linear-gradient(90deg, #1D7293 0%, #09232D 100%)' }}
          className="flex h-[56px] w-full items-center justify-center gap-2 rounded-[60px] text-sm font-bold text-white active:scale-[0.98] disabled:opacity-60"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Play size={15} fill="currentColor" />} Start trip
        </button>
      )}
      <button
        type="button"
        onClick={onNavigate}
        className="flex h-[48px] w-full items-center justify-center gap-2 rounded-[60px] border-2 border-[#1D7293] bg-white text-sm font-bold text-[#1D7293] active:scale-[0.98]"
      >
        <Navigation size={16} /> Navigate in Google Maps
      </button>
    </div>
  );
}
