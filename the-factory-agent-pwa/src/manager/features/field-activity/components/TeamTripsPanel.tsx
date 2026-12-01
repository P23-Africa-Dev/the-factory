'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight, ExternalLink, Loader2, Route, X } from 'lucide-react';
import type mapboxgl from 'mapbox-gl';
import { useAgentJourneys, useFieldActivityLive, useJourneyDetail } from '../queries';
import { coordinatesOf } from '@/features/field-trip/journeyDetail';
import { placeLine } from '@/features/field-trip/report/place';
import { formatDistanceMeters, formatDurationSeconds } from '@/features/map/routePlanner';
import { showTripOverlay } from '@/features/map/mapOverlays';

function timeLabel(iso?: string | null): string {
  return iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '…';
}

function dayLabel(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}

/**
 * A team member's trips on the manager map: the active trip (drawn live) and
 * recent trips (tap one to draw its route and numbered stops).
 */
export function TeamTripsPanel({
  agentId,
  getMap,
  onShowingChange,
}: {
  agentId: number;
  /** The map to draw on (null until it has loaded). */
  getMap: () => mapboxgl.Map | null;
  /** A trip route is on the map (the page hides its own route preview). */
  onShowingChange?: (showing: boolean) => void;
}) {
  const router = useRouter();
  const { data: live = [] } = useFieldActivityLive();
  const activeSession = live.find((s) => Number(s.user_id) === agentId && s.status === 'active') ?? null;
  const { data: history, isLoading: loadingHistory } = useAgentJourneys(agentId, { preset: 'last_30_days', per_page: 10 });
  const trips = useMemo(
    () => (history?.items ?? []).filter((j) => (j.source ?? 'field_trip') === 'field_trip').slice(0, 10),
    [history?.items],
  );

  // The active trip is shown by default; tapping another trip shows that one.
  const [picked, setPicked] = useState<number | 'none' | null>(null);
  const shownId = picked === 'none' ? null : picked ?? activeSession?.session_id ?? null;
  const { data: detail, isFetching } = useJourneyDetail(shownId ?? undefined, shownId != null);

  useEffect(() => {
    const map = getMap();
    if (!map || !detail || detail.journey.id !== shownId) return undefined;
    const coordinates = (detail.route?.coordinates ?? []) as [number, number][];
    if (coordinates.length === 0 && (detail.stops ?? []).length === 0) return undefined;
    const running = detail.journey.status === 'active';
    const cleanup = showTripOverlay(map, {
      coordinates,
      running,
      stops: (detail.stops ?? []).map((s, i) => {
        const [lng, lat] = coordinatesOf(s) ?? [Number(s.longitude), Number(s.latitude)];
        const label = s.lead_name || s.location_name || s.address || `Stop ${i + 1}`;
        // Don't repeat the address when it is already the title.
        const address = s.address && s.address !== label ? s.address : null;
        return {
          latitude: lat,
          longitude: lng,
          label,
          detail: [address, placeLine(s.address, s.place)].filter(Boolean).join(' · ') || null,
        };
      }),
    });
    onShowingChange?.(true);
    return () => {
      cleanup();
      onShowingChange?.(false);
    };
    // Redraw when the route grows (live trip) or another trip is chosen.
  }, [detail, shownId, getMap, onShowingChange]);

  const shown = detail && detail.journey.id === shownId ? detail : null;

  return (
    <div className="mt-3 rounded-xl border border-white/10 bg-white/5 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#75ADAF]">
          <Route className="h-3.5 w-3.5" /> Trips
        </span>
        {shownId != null && (
          <button
            type="button"
            onClick={() => setPicked('none')}
            className="flex items-center gap-1 text-[10px] font-semibold text-white/60"
          >
            <X className="h-3 w-3" /> Clear route
          </button>
        )}
      </div>

      {activeSession && (
        <button
          type="button"
          onClick={() => setPicked(null)}
          className={`mb-2 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left ${
            shownId === activeSession.session_id ? 'bg-[#FD6046]/20 ring-1 ring-[#FD6046]/50' : 'bg-white/5'
          }`}
        >
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#FD6046] opacity-70" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#FD6046]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-bold text-white">On a trip now</span>
            <span className="block truncate text-[10px] text-white/60">
              {formatDistanceMeters(activeSession.distance_meters)} · {activeSession.stop_count ?? 0} stops · last update {timeLabel(activeSession.last_recorded_at)}
            </span>
          </span>
        </button>
      )}

      {loadingHistory ? (
        <p className="flex items-center gap-1.5 py-2 text-[11px] text-white/60">
          <Loader2 className="h-3 w-3 animate-spin" /> Loading trips…
        </p>
      ) : trips.length === 0 && !activeSession ? (
        <p className="py-1 text-[11px] text-white/50">No field trips in the last 30 days.</p>
      ) : (
        <div className="max-h-48 space-y-1 overflow-y-auto">
          {trips
            .filter((t) => t.id !== activeSession?.session_id)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setPicked(t.id)}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left ${shownId === t.id ? 'bg-[#1D7293]/40 ring-1 ring-[#75ADAF]/60' : 'hover:bg-white/5'}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-white">
                    {t.destination?.name ? `Trip to ${t.destination.name}` : `${dayLabel(t.started_at ?? t.clock_in_at)} trip`}
                  </span>
                  <span className="block truncate text-[10px] text-white/55">
                    {dayLabel(t.started_at ?? t.clock_in_at)} {timeLabel(t.started_at ?? t.clock_in_at)} to {timeLabel(t.ended_at ?? t.clock_out_at)} ·{' '}
                    {formatDistanceMeters(t.distance_meters)} · {t.stop_count} stops
                    {t.report_status === 'due' ? ' · report due' : t.report_status === 'submitted' ? ' · report in' : ''}
                  </span>
                </span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-white/40" />
              </button>
            ))}
        </div>
      )}

      {shownId != null && (
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-white/10 pt-2">
          <span className="truncate text-[10px] text-white/60">
            {isFetching && !shown ? 'Drawing route…' : shown ? `${formatDistanceMeters(shown.journey.distance_meters)} · ${formatDurationSeconds(Number(shown.stats?.active_seconds ?? 0))} · ${(shown.stops ?? []).length} stops` : ''}
          </span>
          <button
            type="button"
            onClick={() => router.push(`/manager/field-activity/journeys/${shownId}`)}
            className="flex shrink-0 items-center gap-1 rounded-lg bg-[#FD6046] px-2.5 py-1 text-[10px] font-bold text-white"
          >
            Trip details <ExternalLink className="h-3 w-3" />
          </button>
        </div>
      )}
    </div>
  );
}
