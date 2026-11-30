'use client';

import React, { Suspense, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { X } from 'lucide-react';
import dynamic from 'next/dynamic';

import { ScreenErrorBoundary } from '@/components/shared/ScreenErrorBoundary';
import {
  useGeolocation,
  useMapPresenceHeartbeat,
  useStartTask,
  useActiveTracking,
  useTaskRoute,
  hydrateLiveTaskFromRoute,
  trackingApi,
  resolveCompletionRequirements,
} from '@/features/tracking';
import { useTaskListItems, useTask, taskKeys, taskHasMapLocation } from '@/features/tasks';
import { useAuth, useAgentIdentity } from '@/features/auth';
import { getSafeAvatarSrc } from '@/lib/avatar';
import { buildTraveledSegment, sliceRemainingRoute } from '@/lib/map/route-geometry';
import {
  formatTripSummaryToast,
  summarizeTaskRoute,
} from '@/features/tracking/tripSummary';
import {
  MAP_SHEET_COLLAPSED_SNAP_INDEX,
  MAP_SHEET_EXPANDED_SNAP_INDEX,
} from '@/features/tracking/components/MapBottomSheet';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { attendanceApi } from '@/features/attendance/api';
import { useTrackingStore } from '@/store/tracking';
import { getActiveCompanyId } from '@/lib/storage/stores';
import { env } from '@/constants/env';
import { getMapboxPublicToken } from '@/lib/map/public-env';
import { fetchDirectionsRoute, type DirectionsResult } from '@/lib/map/directions';
import { getRecentDestinations, saveRecentDestination, fetchRecentDestinations, rememberRecentDestination, type RecentDestination } from '@/lib/map/recentDestinations';
import { showApiErrorToast } from '@/lib/api/errors';
import { openGoogleMapsNavigation, resolveGoogleMapsTravelMode } from '@/lib/map/googleMapsNavigation';
import { resolveTaskDestinationCoords } from '@/lib/map/resolveTaskDestinationCoords';
import {
  isDocumentHidden,
  notifyTrackingArrived,
  notifyTrackingNearDestination,
  requestTrackingNotificationPermission,
} from '@/lib/notifications/trackingAlerts';
import { getApiErrorMessage, startMapTaskSession } from '@/features/tracking/lib/startMapTaskSession';
import { useFieldTripStore } from '@/features/field-trip/store';
import { demoSyntheticStartFromDestination, isDemoOrganization } from '@/features/tracking/lib/demoTracking';
import { toast } from '@/lib/toast';
import {
  useSavedLocations,
  useCreateSavedLocation,
  type SavedLocation,
  type CreateSavedLocationInput,
} from '@/features/locations';
import { getSavedLocationType } from '@/lib/map/locationTypes';
import {
  suggestPlaces,
  retrievePlace,
  createSearchSessionToken,
  type PlaceSuggestion,
} from '@/lib/map/place-search';
import { placeAttributionLabel } from '@/lib/map/place-attribution';
import { getCachedSearchProximity, setCachedSearchProximity, warmSearchProximity } from '@/lib/map/search-proximity';
import { reverseGeocode } from '@/lib/map/reverseGeocode';
import type { SavedLocationPin } from '@/features/tracking/components/MapboxMap';
import { TrackingConnectionStatus } from '@/features/tracking/components/TrackingConnectionStatus';
import { useOfflineSyncStatus } from '@/lib/offline/useOfflineSyncStatus';
import { Plus, Eye, EyeOff, LocateFixed, Loader2 } from 'lucide-react';
import type mapboxgl from 'mapbox-gl';
import { useLocateMe } from '@/features/map/useLocateMe';
import { flyToPoint, setAccuracyCircle } from '@/features/map/mapOverlays';
import { RouteModesSheet, TripStartButtons } from '@/features/map/RouteModesSheet';
import { YouAreHereChip } from '@/features/map/YouAreHereChip';
import { TripNavigationOverlay } from '@/features/map/TripNavigationOverlay';
import { useTripNavigation } from '@/features/map/useTripNavigation';
import { useBottomNavVisibility } from '@/components/shared/BottomNavVisibility';
import { SavePlaceMenu, type SavePlaceChoice } from '@/features/map/SavePlaceMenu';
import {
  estimateRoute,
  PROFILE_MAP,
  shareDestination,
  type ModeRoute,
  type TransportMode,
} from '@/features/map/routePlanner';
import { useFieldTrip } from '@/features/field-trip/FieldTripProvider';
import { readBrowserPosition } from '@/features/field-trip/preflight';
import { FieldTripPreflightSheet } from '@/features/field-trip/components/FieldTripPreflightSheet';
import { PlacePickerSheet } from '@/features/field-trip/report/PlacePickerSheet';
import { tripReviewPath } from '@/features/field-trip/report/paths';

const MapBottomSheetDynamic = dynamic(
  () => import('@/features/tracking/components/MapBottomSheet').then((m) => m.MapBottomSheet),
  { ssr: false },
);

const MapboxMap = dynamic(() => import('@/features/tracking/components/MapboxMap'), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 bg-[#0A1D25] flex items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#75ADAF] border-t-transparent" />
    </div>
  ),
});

const NavigationRideSheet = dynamic(
  () => import('@/features/tracking/components/NavigationRideSheet').then((m) => m.NavigationRideSheet),
  { ssr: false },
);
const SaveLocationSheet = dynamic(
  () => import('@/features/locations/components/SaveLocationSheet').then((m) => m.SaveLocationSheet),
  { ssr: false },
);
const LocationDetailsSheet = dynamic(
  () => import('@/features/locations/components/LocationDetailsSheet').then((m) => m.LocationDetailsSheet),
  { ssr: false },
);
const CompleteRequirementsSheet = dynamic(
  () =>
    import('@/features/tracking/components/CompleteRequirementsSheet').then(
      (m) => m.CompleteRequirementsSheet,
    ),
  { ssr: false },
);
const LocationPermissionGate = dynamic(
  () => import('@/features/tracking/components/LocationPermissionGate').then((m) => m.LocationPermissionGate),
  { ssr: false },
);

// ─── Types & constants ────────────────────────────────────────────────────────

type MapPhase = 'idle' | 'destination_selected' | 'activity_started' | 'activity_ended';
type TrackingStatus = 'idle' | 'connecting' | 'live' | 'error';
// Transport modes, labels and Mapbox profiles: src/features/map/routePlanner.ts

interface SelectedDestination {
  name: string;
  address?: string;
  latitude: number;
  longitude: number;
  taskId: number;
  taskStatus?: string;
}

interface GeocodedPlace {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

const EMPTY_POLYLINE: [number, number][] = [];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function canStartTaskActivity(status?: string): boolean {
  return (
    status === 'pending' ||
    status === 'in_progress' ||
    status === 'paused' ||
    status === 'resumed'
  );
}

const LocationIcon = () => (
  <svg width="20" height="20" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="flex-shrink-0">
    <path d="M9.07847 14.2443C8.7894 14.515 8.40293 14.6663 8.00073 14.6663C7.59853 14.6663 7.21213 14.515 6.923 14.2443C4.27535 11.7503 0.727174 8.96427 2.45751 4.91945C3.39309 2.73245 5.63889 1.33301 8.00073 1.33301C10.3626 1.33301 12.6084 2.73245 13.544 4.91945C15.2721 8.95921 11.7327 11.7589 9.07847 14.2443Z" stroke="#FD6046" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
    <path d="M10.3346 7.33333C10.3346 8.622 9.28997 9.66667 8.0013 9.66667C6.71264 9.66667 5.66797 8.622 5.66797 7.33333C5.66797 6.04467 6.71264 5 8.0013 5C9.28997 5 10.3346 6.04467 10.3346 7.33333Z" stroke="#FD6046" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);

// ─── LocationCard ─────────────────────────────────────────────────────────────

function LocationCard({
  destination,
  customOrigin,
  onPickDestination,
  onPickOrigin,
  onClearOrigin,
}: {
  destination: SelectedDestination | null;
  customOrigin: GeocodedPlace | null;
  onPickDestination: () => void;
  onPickOrigin: () => void;
  onClearOrigin: () => void;
}) {
  return (
    <div className="mx-4 mt-4 bg-white rounded-2xl p-4 shadow-lg flex flex-col select-none border border-gray-100">
      {/* Origin row */}
      <div className="flex items-center justify-between cursor-pointer" onClick={onPickOrigin}>
        <div className="flex items-center flex-1 min-w-0">
          <div className="w-3.5 h-3.5 rounded-full bg-[#09232D] mr-3 flex-shrink-0" />
          {customOrigin ? (
            <span className="font-sans font-semibold text-sm text-[#09232D] truncate">
              {customOrigin.name}
            </span>
          ) : (
            <span className="font-sans font-semibold text-sm text-[#09232D] truncate">
              Your Location
            </span>
          )}
        </div>
        {customOrigin ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onClearOrigin();
            }}
            className="text-gray-400 hover:text-gray-600 px-2 text-xs font-sans"
          >
            ✕
          </button>
        ) : (
          <span className="text-xs font-semibold text-[#75ADAF] font-sans">Edit</span>
        )}
      </div>

      <div className="h-[1px] bg-gray-100 my-2.5" />

      {/* Destination row */}
      <div className="flex items-center cursor-pointer" onClick={onPickDestination}>
        <LocationIcon />
        <div className="flex-1 min-w-0 ml-3">
          {destination ? (
            <span className="font-sans font-bold text-sm text-[#09232D] block truncate">
              {destination.address ?? destination.name}
            </span>
          ) : (
            <div className="flex items-center text-gray-400 font-sans text-xs">
              <span>Choose destination</span>
              <span className="ml-1 text-sm font-bold leading-none">›</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── ActivityButton ───────────────────────────────────────────────────────────

function ActivityButton({
  phase,
  hasDestination,
  isStarting,
  taskStatus,
  onStart,
}: {
  phase: MapPhase;
  hasDestination: boolean;
  isStarting: boolean;
  taskStatus?: string;
  onStart: () => void;
}) {
  if (!hasDestination) {
    return null;
  }

  if (taskStatus === 'completed' || taskStatus === 'cancelled') {
    return (
      <div className="mx-auto w-[344px] h-[67px] rounded-[60px] bg-[#D1D5D8] flex items-center justify-center">
        <span className="font-sans font-medium text-sm text-[#8F9098]">Task Closed</span>
      </div>
    );
  }

  if (phase === 'activity_ended') {
    return (
      <div className="mx-auto w-[344px] h-[67px] rounded-[60px] bg-[#D1D5D8] flex items-center justify-center">
        <span className="font-sans font-medium text-sm text-[#8F9098]">Task Ended</span>
      </div>
    );
  }

  const canStart =
    hasDestination &&
    phase === 'destination_selected' &&
    canStartTaskActivity(taskStatus);

  const activeButtonStyle = {
    background: 'linear-gradient(90deg, #1D7293 0%, #09232D 100%)',
    boxShadow: 'inset 0px 4px 8px -2px rgba(0, 0, 0, 0.4)',
    width: '344px',
    height: '67px',
    borderRadius: '60px',
    padding: '10px',
    gap: '8px',
  };

  const disabledButtonStyle = {
    backgroundColor: '#D1D5D8',
    width: '344px',
    height: '67px',
    borderRadius: '60px',
    padding: '10px',
    gap: '8px',
  };

  if (phase === 'activity_started') {
    return null;
  }

  if (isStarting) {
    return (
      <div
        style={activeButtonStyle}
        className="mx-auto flex items-center justify-center gap-3 text-white"
      >
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
        <span className="font-sans font-bold text-sm">Starting task…</span>
      </div>
    );
  }

  return (
    <button
      onClick={canStart ? onStart : undefined}
      disabled={!canStart}
      style={canStart ? activeButtonStyle : disabledButtonStyle}
      className={`mx-auto flex items-center justify-center transition-all duration-200 ${
        canStart ? 'text-white active:scale-[0.98]' : 'text-[#8F9098] cursor-not-allowed'
      }`}
    >
      <span className="font-sans font-bold text-sm text-center">
        Start Task
      </span>
    </button>
  );
}

function GoogleMapsActivityButton({
  canStart,
  isStarting,
  onProceed,
}: {
  canStart: boolean;
  isStarting: boolean;
  onProceed: () => void;
}) {
  if (isStarting) return null;

  return (
    <button
      type="button"
      onClick={canStart ? onProceed : undefined}
      disabled={!canStart}
      className={`mx-auto w-[344px] h-[52px] rounded-[60px] border-2 flex items-center justify-center gap-2 font-sans font-bold text-sm transition-all ${
        canStart
          ? 'border-[#1D7293] bg-white text-[#1D7293] active:scale-[0.98]'
          : 'border-[#D1D5D8] bg-[#E8EAEB] text-[#8F9098] cursor-not-allowed'
      }`}
    >
      <img src="/assets/navigation-03.png" alt="" className="w-5 h-5 object-contain" />
      Proceed with Google Maps
    </button>
  );
}

// ─── DestinationSearch ────────────────────────────────────────────────────────

function DestinationSearch({
  searchQuery,
  onQueryChange,
  results,
  taskResults,
  onSelect,
  onSelectSuggestion,
  onClose,
  isResolving,
  onChooseOnMap,
}: {
  searchQuery: string;
  onQueryChange: (q: string) => void;
  results: RecentDestination[];
  taskResults: RecentDestination[];
  onSelect: (dest: RecentDestination) => void;
  onSelectSuggestion: (suggestion: PlaceSuggestion) => void;
  onClose: () => void;
  isResolving?: boolean;
  suggestions?: PlaceSuggestion[];
  /** Pick the destination by moving the map under a pin. */
  onChooseOnMap?: () => void;
}) {
  const showTasks = taskResults.length > 0 && !searchQuery.trim();
  const hasSuggestions = results.length > 0;

  return (
    <div className="fixed inset-0 bg-[#051014]/75 z-[10000] overflow-y-auto flex flex-col font-sans">
      {/* Click outside backdrop overlay */}
      <div className="fixed inset-0 z-0" onClick={onClose} />

      <div className="relative z-10 w-full pt-4 flex-1 flex flex-col">
        {/* Search header container */}
        <div className="mx-4 mt-2 bg-white rounded-2xl p-4 shadow-lg flex flex-col border border-gray-100">
          <div className="flex items-center text-gray-400">
            <div className="w-3.5 h-3.5 rounded-full bg-gray-300 mr-3" />
            <span className="text-xs font-semibold text-gray-400">Your Location</span>
          </div>

          <div className="h-[1px] bg-gray-100 my-2.5" />

          <div className="flex items-center gap-3">
            <LocationIcon />
            <input
              type="text"
              placeholder="Search places…"
              value={searchQuery}
              onChange={(e) => onQueryChange(e.target.value)}
              autoFocus
              disabled={isResolving}
              className="flex-1 bg-transparent border-none text-[#09232D] text-base focus:outline-none placeholder-gray-400 font-semibold p-0 disabled:opacity-60"
            />
            {isResolving ? (
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#1D7293] border-t-transparent flex-shrink-0" />
            ) : (
              <button onClick={onClose} className="text-gray-400 hover:text-gray-600 focus:outline-none">
                <X size={18} />
              </button>
            )}
          </div>
        </div>

        {/* Results List */}
        <div className="mx-4 mt-3 bg-[#0B1E26] rounded-2xl overflow-hidden shadow-2xl border border-white/5 flex-1 max-h-[400px] overflow-y-auto pb-4">
          {onChooseOnMap && (
            <button
              type="button"
              onClick={onChooseOnMap}
              className="flex w-full items-center gap-3 border-b border-white/5 px-4 py-3.5 text-left active:bg-white/5"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1D7293]/25 text-[#75ADAF]">
                <LocateFixed size={16} />
              </span>
              <span>
                <span className="block text-sm font-semibold text-white">Choose on map</span>
                <span className="block text-xs text-white/50">Move the map under the pin</span>
              </span>
            </button>
          )}
          {showTasks && (
            <div>
              <div className="px-4 pt-4 pb-2 text-white font-bold text-sm tracking-wider uppercase opacity-40">
                Your Tasks
              </div>
              <div className="divide-y divide-white/5">
                {taskResults.map((item) => (
                  <div
                    key={`task-${item.taskId}`}
                    onClick={() => onSelect(item)}
                    className="flex items-center gap-3.5 px-4 py-3.5 cursor-pointer hover:bg-white/[0.04] transition-colors active:opacity-70"
                  >
                    <div className="w-9 h-9 rounded-full bg-[#09232D] flex items-center justify-center flex-shrink-0 border border-white/5">
                      <img src="/assets/task-icon.png" alt="Task" className="w-4.5 h-4.5 object-contain" />
                    </div>
                    <div className="flex-1 min-w-0 leading-tight">
                      <p className="text-sm font-semibold text-white truncate">{item.name}</p>
                      {item.address && (
                        <p className="text-[10px] text-gray-400 truncate mt-1">{item.address}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {hasSuggestions ? (
            <div>
              <div className="px-4 pt-4 pb-2 text-white font-bold text-sm tracking-wider uppercase opacity-40">
                {searchQuery.trim() ? 'Places' : 'Recent'}
              </div>
              <div className="divide-y divide-white/5">
                {results.map((item, index) => {
                  // Distinguish between PlaceSuggestion (from search) and RecentDestination
                  const isSuggestion = 'id' in item && 'provider' in item;
                  return (
                    <div
                      key={isSuggestion ? (item as unknown as PlaceSuggestion).id : index}
                      onClick={() =>
                        isSuggestion
                          ? onSelectSuggestion(item as unknown as PlaceSuggestion)
                          : onSelect(item)
                      }
                      className={`flex items-center gap-3.5 px-4 py-3.5 cursor-pointer hover:bg-white/[0.04] transition-colors active:opacity-70 ${
                        isResolving ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      <div className="w-9 h-9 rounded-full bg-[#09232D] flex items-center justify-center flex-shrink-0 border border-white/5">
                        <img
                          src="/assets/clock-arrow-up.png"
                          alt="Recent"
                          className="w-4.5 h-4.5 object-contain"
                        />
                      </div>
                      <div className="flex-1 min-w-0 leading-tight">
                        <p className="text-sm font-semibold text-white truncate">
                          {item.name}
                          {isSuggestion && (item as unknown as PlaceSuggestion).category && (
                            <span className="ml-2 text-[10px] font-medium text-[#75ADAF] capitalize">
                              {(item as unknown as PlaceSuggestion).category!.replace(/_/g, ' ')}
                            </span>
                          )}
                          {isSuggestion &&
                            (() => {
                              const s = item as unknown as PlaceSuggestion;
                              const label = placeAttributionLabel(
                                s.sources,
                                s.provider,
                                s.attributionVisible,
                              );
                              return label ? (
                                <span className="ml-1.5 text-[9px] font-medium text-white/40">
                                  {label}
                                </span>
                              ) : null;
                            })()}
                        </p>
                        {('placeFormatted' in item
                          ? (item as unknown as PlaceSuggestion).placeFormatted
                          : item.address) && (
                          <p className="text-[10px] text-gray-400 truncate mt-1">
                            {'placeFormatted' in item
                              ? (item as unknown as PlaceSuggestion).placeFormatted
                              : item.address}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : !showTasks ? (
            <div className="flex items-center justify-center py-10 text-gray-400 text-xs font-semibold uppercase tracking-wider">
              {searchQuery.trim() ? 'No destinations found' : 'Search for a place or pick a task'}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}


// ─── OriginSearch ─────────────────────────────────────────────────────────────

function OriginSearch({
  query,
  onQueryChange,
  results,
  destination,
  onSelectSuggestion,
  onUseMyLocation,
  onClose,
  isResolving,
}: {
  query: string;
  onQueryChange: (q: string) => void;
  results: PlaceSuggestion[];
  destination: SelectedDestination | null;
  onSelectSuggestion: (suggestion: PlaceSuggestion) => void;
  onUseMyLocation: () => void;
  onClose: () => void;
  isResolving?: boolean;
}) {
  return (
    <div className="fixed inset-0 bg-[#051014]/75 z-[10000] overflow-y-auto flex flex-col font-sans">
      <div className="fixed inset-0 z-0" onClick={onClose} />

      <div className="relative z-10 w-full pt-4 flex-1 flex flex-col">
        <div className="mx-4 mt-2 bg-white rounded-2xl p-4 shadow-lg flex flex-col border border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-3.5 h-3.5 rounded-full bg-[#09232D] mr-1" />
            <input
              type="text"
              placeholder="Your starting point..."
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              autoFocus
              disabled={isResolving}
              className="flex-1 bg-transparent border-none text-[#09232D] text-base focus:outline-none placeholder-gray-400 font-semibold p-0 disabled:opacity-60"
            />
            {isResolving ? (
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#1D7293] border-t-transparent flex-shrink-0" />
            ) : (
              <button onClick={onClose} className="text-gray-400 hover:text-gray-600 focus:outline-none">
                <X size={18} />
              </button>
            )}
          </div>

          <div className="h-[1px] bg-gray-100 my-2.5" />

          <div className="flex items-center text-gray-400 font-sans text-xs">
            <LocationIcon />
            <span className="ml-3 truncate font-bold text-gray-400">
              {destination ? (destination.address ?? destination.name) : 'No destination set'}
            </span>
          </div>
        </div>

        {/* Results List */}
        <div className="mx-4 mt-3 bg-[#0B1E26] rounded-2xl overflow-hidden shadow-2xl border border-white/5 flex-1 max-h-[400px] overflow-y-auto pb-4">
          <div
            onClick={onUseMyLocation}
            className="flex items-center gap-3.5 px-4 py-3.5 cursor-pointer hover:bg-white/[0.04] transition-colors active:opacity-70 border-b border-white/5"
          >
            <div className="w-9 h-9 rounded-full bg-[#09232D] flex items-center justify-center flex-shrink-0 border border-white/5">
              <div className="w-2.5 h-2.5 rounded-full bg-[#75ADAF]" />
            </div>
            <div className="flex-1 min-w-0 leading-tight">
              <p className="text-sm font-semibold text-white">Use my current location</p>
              <p className="text-[10px] text-gray-400 truncate mt-1">GPS — Your Location</p>
            </div>
          </div>
          {results.length > 0 ? (
            <div className="divide-y divide-white/5">
              {results.map((item) => (
                <div
                  key={item.id}
                  onClick={() => !isResolving && onSelectSuggestion(item)}
                  className={`flex items-center gap-3.5 px-4 py-3.5 cursor-pointer hover:bg-white/[0.04] transition-colors active:opacity-70 ${
                    isResolving ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  <div className="w-9 h-9 rounded-full bg-[#09232D] flex items-center justify-center flex-shrink-0 border border-white/5">
                    <div className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                  </div>
                  <div className="flex-1 min-w-0 leading-tight">
                    <p className="text-sm font-semibold text-white truncate">
                      {item.name}
                      {item.category && (
                        <span className="ml-2 text-[10px] font-medium text-[#75ADAF] capitalize">
                          {item.category.replace(/_/g, ' ')}
                        </span>
                      )}
                      {(() => {
                        const label = placeAttributionLabel(
                          item.sources,
                          item.provider,
                          item.attributionVisible,
                        );
                        return label ? (
                          <span className="ml-1.5 text-[9px] font-medium text-white/40">{label}</span>
                        ) : null;
                      })()}
                    </p>
                    {item.placeFormatted && item.placeFormatted !== item.name && (
                      <p className="text-[10px] text-gray-400 truncate mt-1">{item.placeFormatted}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-center py-10 text-gray-400 text-xs font-semibold uppercase tracking-wider">
              {query.trim() ? 'No places found' : 'Type an address to search'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}


// ─── Main Content Component ───────────────────────────────────────────────────

function MapContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();

  const taskIdParam = searchParams.get('taskId');
  const destName = searchParams.get('destName');
  const destAddress = searchParams.get('destAddress');
  const destLat = searchParams.get('destLat');
  const destLng = searchParams.get('destLng');

  const isFromTrackingScreen = Boolean(taskIdParam);
  const [phase, setPhase] = useState<MapPhase>(
    isFromTrackingScreen ? 'activity_started' : 'idle',
  );
  const [transportMode, setTransportMode] = useState<TransportMode>('cycling');
  const [selectedDestination, setSelectedDestination] = useState<SelectedDestination | null>(() => {
    if (destName && destLat && destLng) {
      return {
        name: destName,
        address: destAddress || undefined,
        latitude: Number(destLat),
        longitude: Number(destLng),
        taskId: 0,
      };
    }
    return null;
  });
  const [isDestSearchOpen, setIsDestSearchOpen] = useState(false);
  const [isOriginSearchOpen, setIsOriginSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [geoDestResults, setGeoDestResults] = useState<PlaceSuggestion[]>([]);
  const [isDestResolving, setIsDestResolving] = useState(false);
  const [originQuery, setOriginQuery] = useState('');
  const [originGeoResults, setOriginGeoResults] = useState<PlaceSuggestion[]>([]);
  const [isOriginResolving, setIsOriginResolving] = useState(false);
  const [customOrigin, setCustomOrigin] = useState<GeocodedPlace | null>(null);
  const [recentDestinations, setRecentDestinations] = useState<RecentDestination[]>([]);
  const [hasArrived, setHasArrived] = useState(false);
  const [plannedRoute, setPlannedRoute] = useState<[number, number][]>([]);
  const [isRouteLoading, setIsRouteLoading] = useState(false);
  // Shared session tokens — rotate after each retrieval (Mapbox billing model)
  const destSessionTokenRef = useRef(createSearchSessionToken());
  const originSessionTokenRef = useRef(createSearchSessionToken());
  const destSearchAbortRef = useRef<AbortController | null>(null);
  const originSearchAbortRef = useRef<AbortController | null>(null);
  const destSearchRequestIdRef = useRef(0);
  const originSearchRequestIdRef = useRef(0);
  // Debounce place-search so we bill one Autocomplete request per typing pause,
  // not one per keystroke.
  const destSearchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const originSearchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isLaunchingRide, setIsLaunchingRide] = useState(false);
  const [trackingStatus, setTrackingStatus] = useState<TrackingStatus>(
    isFromTrackingScreen ? 'live' : 'idle',
  );
  const [sheetSnapIndex, setSheetSnapIndex] = useState(MAP_SHEET_EXPANDED_SNAP_INDEX);
  const startRideInFlightRef = useRef(false);
  const nearAlertShownRef = useRef(false);
  const [distanceRemainingM, setDistanceRemainingM] = useState<number | null>(null);
  /** Baseline distance at navigation start — progress is measured from here, not from a stale route origin. */
  const [initialDistanceRemainingM, setInitialDistanceRemainingM] = useState<number | null>(null);
  const [routesByMode, setRoutesByMode] = useState<Partial<Record<TransportMode, DirectionsResult>>>({});
  const transportModeRef = useRef<TransportMode>(transportMode);
  useEffect(() => {
    transportModeRef.current = transportMode;
  }, [transportMode]);
  // Permission gate overlay for the Start flow: null = hidden.
  const [permGate, setPermGate] = useState<'request' | 'denied' | null>(null);
  const [resumePermBusy, setResumePermBusy] = useState(false);
  const resumePermBootRef = useRef(false);

  // Saved organization locations
  const { data: savedLocations = [] } = useSavedLocations();
  const [showBusinessPins, setShowBusinessPins] = useState(true);
  const { data: attendanceMapSnapshot } = useQuery({
    queryKey: ['attendance-map-snapshot'],
    queryFn: attendanceApi.getMapSnapshot,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const clockInPin = useMemo(() => {
    const item = attendanceMapSnapshot?.items?.[0] as
      | {
          latitude?: number;
          longitude?: number;
          agent_name?: string;
          avatar_url?: string | null;
          is_late?: boolean;
        }
      | undefined;
    if (!item || typeof item.latitude !== 'number' || typeof item.longitude !== 'number') {
      return null;
    }
    return {
      latitude: item.latitude,
      longitude: item.longitude,
      agentName: item.agent_name ?? 'You',
      avatarUrl: item.avatar_url ?? null,
      isLate: Boolean(item.is_late),
    };
  }, [attendanceMapSnapshot]);
  const { mutateAsync: createSavedLocation, isPending: isSavingLocation } = useCreateSavedLocation();
  const [pinMode, setPinMode] = useState(false);
  const [pendingPin, setPendingPin] = useState<{ lat: number; lng: number; address: string | null; focusSearch?: boolean } | null>(null);
  const [selectedSavedId, setSelectedSavedId] = useState<number | null>(null);

  const { lastPosition, getCurrentPosition, resolveCurrentPosition, checkPermission, requestPermission, ensureLocationPermission, retryLocationPermission, startWatching, stopWatching, isWatching } = useGeolocation();
  // "Show my location" (turns device location on when needed) and its result.
  const { locate, busy: locating } = useLocateMe();
  const [located, setLocated] = useState<{ lng: number; lat: number; accuracy: number | null } | null>(null);
  const [youChip, setYouChip] = useState<{ lng: number; lat: number; address: string | null } | null>(null);
  const mapInstanceRef = useRef<mapboxgl.Map | null>(null);
  const handleMapReady = useCallback((map: mapboxgl.Map) => {
    mapInstanceRef.current = map;
  }, []);
  // "+": save a place (current location / pick on map / search).
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  // Full-screen "move the map under the pin" picker, opened at what was on screen.
  const [pickOnMap, setPickOnMap] = useState<{ mode: 'save' | 'destination'; lat: number; lng: number } | null>(null);
  const openPickOnMap = useCallback(
    (mode: 'save' | 'destination') => {
      const c = mapInstanceRef.current?.getCenter();
      setPickOnMap({
        mode,
        lat: c?.lat ?? located?.lat ?? lastPosition?.coords.latitude ?? 6.5244,
        lng: c?.lng ?? located?.lng ?? lastPosition?.coords.longitude ?? 3.3792,
      });
    },
    [located, lastPosition],
  );
  // Field trip started from the map toward a place.
  const fieldTrip = useFieldTrip();
  const [tripPreflightOpen, setTripPreflightOpen] = useState(false);
  const [tripBusy, setTripBusy] = useState(false);
  const { startTracking, stopTracking, activeTaskId } = useActiveTracking();
  const { data: tasks = [] } = useTaskListItems();
  const { mutateAsync: startTaskAsync, isPending: isStarting } = useStartTask();
  const { user } = useAuth();
  const { displayName, profile } = useAgentIdentity();
  const [isOnline, setIsOnline] = useState(true);
  const { stats: offlineStats } = useOfflineSyncStatus(8_000);
  const currentAgentId = user?.id != null ? Number(user.id) : null;

  useEffect(() => {
    const sync = () => setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  // Opening /map without ?taskId while a task is being tracked (e.g. from the
  // field-trip card or a menu): show that task's map. Never stop its tracking —
  // only the agent ends a task.
  useEffect(() => {
    if (isFromTrackingScreen) return;
    if (activeTaskId == null) return;
    router.replace(`/map?taskId=${activeTaskId}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only redirect
  }, []);

  // Determine which task to work with — filter to only tasks assigned to this agent
  const resolvedTaskId = useMemo((): number | null => {
    if (taskIdParam) return Number(taskIdParam);
    const myTasks =
      currentAgentId !== null
        ? tasks.filter((t) => t.assignedAgentId === currentAgentId)
        : tasks;
    const active = myTasks.find((t) => t.status === 'in_progress');
    if (active) return Number(active.id);
    const pending = myTasks.find((t) => t.status === 'pending');
    return pending ? Number(pending.id) : null;
  }, [taskIdParam, tasks, currentAgentId]);

  const trackingTaskId = useMemo((): number | null => {
    const selected = selectedDestination?.taskId ?? 0;
    if (selected > 0) return selected;
    return resolvedTaskId;
  }, [selectedDestination?.taskId, resolvedTaskId]);

  const { data: activeTask } = useTask(resolvedTaskId ? String(resolvedTaskId) : '');
  const { data: trackingTask } = useTask(trackingTaskId ? String(trackingTaskId) : '');
  const companyId = trackingTask?.companyId ?? activeTask?.companyId ?? getActiveCompanyId() ?? 0;

  useMapPresenceHeartbeat({
    companyId: companyId > 0 ? companyId : null,
    enabled: isOnline && trackingTaskId == null && activeTaskId == null,
    latitude: lastPosition?.coords.latitude ?? null,
    longitude: lastPosition?.coords.longitude ?? null,
    accuracyMeters: lastPosition?.coords.accuracy ?? null,
  });

  useEffect(() => {
    if (!taskIdParam || !trackingTask) return;
    if (!taskHasMapLocation(trackingTask)) {
      toast.error('No map location', 'This task has no destination. Open task details to update status.');
      router.replace(`/task/${taskIdParam}`);
    }
  }, [taskIdParam, trackingTask, router]);

  const { data: taskRoute } = useTaskRoute(
    trackingTaskId,
    companyId,
    Boolean(trackingTaskId && companyId),
  );

  const liveTask = useTrackingStore((s) =>
    trackingTaskId ? s.liveTaskMap[trackingTaskId] : undefined,
  );

  useEffect(() => {
    if (!trackingTaskId || !taskRoute) return;
    hydrateLiveTaskFromRoute(trackingTaskId, taskRoute);
    if (taskRoute.arrival) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate arrival from persisted route
      setHasArrived(true);
    }
    // Seed distance/ETA from last known agent position vs destination.
    const lastPoint =
      taskRoute.points.length > 0 ? taskRoute.points[taskRoute.points.length - 1] : null;
    if (lastPoint && taskRoute.destination) {
      const dist = haversineMeters(
        lastPoint.latitude,
        lastPoint.longitude,
        taskRoute.destination.latitude,
        taskRoute.destination.longitude,
      );
      setDistanceRemainingM((prev) => (prev == null ? dist : prev));
    }
  }, [trackingTaskId, taskRoute]);

  useEffect(() => {
    if (liveTask?.status === 'arrived' || liveTask?.arrivedAt) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync arrived flag from live task store
      setHasArrived(true);
    }
  }, [liveTask?.status, liveTask?.arrivedAt]);

  if (phase === 'activity_started' && distanceRemainingM != null && initialDistanceRemainingM == null) {
    setInitialDistanceRemainingM(distanceRemainingM);
  }

  useEffect(() => {
    if (!isFromTrackingScreen || !trackingTaskId) return;
    startTracking(trackingTaskId, companyId, {
      onArrived: () => setHasArrived(true),
      onNearDestination: () => {
        if (!nearAlertShownRef.current) {
          nearAlertShownRef.current = true;
          void notifyTrackingNearDestination(trackingTaskId);
        }
      },
      onDistanceRemaining: (m) => setDistanceRemainingM(m),
    });
    useTrackingStore.getState().setActiveTrackingTaskId(trackingTaskId);
  }, [isFromTrackingScreen, trackingTaskId, companyId, startTracking]);

  // Resume via /map?taskId=… — ensure location permission without the tracking gate page.
  useEffect(() => {
    if (!isFromTrackingScreen || !trackingTaskId || resumePermBootRef.current) return;

    void (async () => {
      resumePermBootRef.current = true;
      const status = await checkPermission();

      if (status === 'denied') {
        setPermGate('denied');
        return;
      }
      if (status !== 'granted') {
        setPermGate('request');
        return;
      }

      try {
        const pos = await resolveCurrentPosition();
        useTrackingStore.getState().upsertTask(trackingTaskId, {
          lastPosition: [pos.coords.longitude, pos.coords.latitude],
        });
        setPermGate(null);
      } catch {
        setPermGate('request');
      }
    })();
  }, [isFromTrackingScreen, trackingTaskId, checkPermission, resolveCurrentPosition]);

  const handleResumePermission = useCallback(async (): Promise<void> => {
    if (!trackingTaskId) return;
    setResumePermBusy(true);
    try {
      const status = await retryLocationPermission();
      if (status === 'denied') {
        setPermGate('denied');
        return;
      }
      const pos = await resolveCurrentPosition();
      useTrackingStore.getState().upsertTask(trackingTaskId, {
        lastPosition: [pos.coords.longitude, pos.coords.latitude],
      });
      setPermGate(null);
      if (companyId) {
        void trackingApi.getTaskRoute(trackingTaskId, companyId).then((route) => {
          hydrateLiveTaskFromRoute(trackingTaskId, route);
          if (route.arrival) setHasArrived(true);
        }).catch(() => {});
      }
    } catch {
      toast.error('Location error', 'Could not get your current position. Please try again.');
    } finally {
      setResumePermBusy(false);
    }
  }, [trackingTaskId, companyId, retryLocationPermission, resolveCurrentPosition]);

  // Restore destination on resume (e.g. /map?taskId=…) before task detail fetch completes.
  useEffect(() => {
    if (!isFromTrackingScreen) return;
    if (selectedDestination) return;
    const dest = taskRoute?.destination ?? liveTask?.destination;
    if (!dest) return;
    const taskId = trackingTaskId ?? 0;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore destination before task detail loads
    setSelectedDestination({
      name: trackingTask?.title ?? activeTask?.title ?? 'Destination',
      address: trackingTask?.address ?? activeTask?.address ?? undefined,
      latitude: dest.latitude,
      longitude: dest.longitude,
      taskId,
      taskStatus: trackingTask?.status ?? activeTask?.status,
    });
  }, [
    isFromTrackingScreen,
    selectedDestination,
    taskRoute?.destination,
    liveTask?.destination,
    trackingTaskId,
    trackingTask?.title,
    trackingTask?.address,
    trackingTask?.status,
    activeTask?.title,
    activeTask?.address,
    activeTask?.status,
  ]);

  // Auto-fill destination from resolved task
  useEffect(() => {
    if (!isFromTrackingScreen) return;
    if (selectedDestination !== null) return;
    if (!activeTask || !taskHasMapLocation(activeTask)) return;
    setTimeout(() => setSelectedDestination({
      name: activeTask.title,
      address: activeTask.address ?? undefined,
      latitude: activeTask.latitude,
      longitude: activeTask.longitude,
      taskId: Number(activeTask.id),
    }), 0);
  }, [isFromTrackingScreen, activeTask, selectedDestination]);

  // Advance idle → destination_selected when destination arrives
  useEffect(() => {
    if (phase === 'idle' && selectedDestination) {
      setTimeout(() => setPhase('destination_selected'), 0);
    }
  }, [phase, selectedDestination]);

  // Load recents on mount (local instant + server sync)
  useEffect(() => {
    setTimeout(() => setRecentDestinations(getRecentDestinations()), 0);
    void fetchRecentDestinations().then(setRecentDestinations);
  }, []);

  const searchGeoDestPlaces = useCallback(async (query: string): Promise<void> => {
    if (!query.trim()) {
      destSearchAbortRef.current?.abort();
      setGeoDestResults([]);
      return;
    }
    destSearchAbortRef.current?.abort();
    const abort = new AbortController();
    destSearchAbortRef.current = abort;
    const requestId = ++destSearchRequestIdRef.current;

    try {
      let proximity: [number, number] | undefined = lastPosition
        ? [lastPosition.coords.longitude, lastPosition.coords.latitude]
        : undefined;
      if (proximity) {
        setCachedSearchProximity(proximity[0], proximity[1]);
      } else {
        const cached = getCachedSearchProximity();
        if (cached) proximity = cached;
        else warmSearchProximity();
      }
      const suggestions = await suggestPlaces(query, {
        sessionToken: destSessionTokenRef.current,
        proximity,
        limit: 12,
        signal: abort.signal,
      });
      if (requestId !== destSearchRequestIdRef.current) return;
      if (suggestions.length > 0) {
        setGeoDestResults(suggestions);
      } else {
        setGeoDestResults([]);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (requestId !== destSearchRequestIdRef.current) return;
      // Keep last good results on hard failure.
    }
  }, [lastPosition]);

  const handleDestSuggestionSelect = useCallback(async (suggestion: PlaceSuggestion): Promise<void> => {
    setIsDestResolving(true);
    const place = await retrievePlace(suggestion);
    setIsDestResolving(false);
    // Rotate session token after retrieval (Mapbox billing model)
    destSessionTokenRef.current = createSearchSessionToken();
    if (!place) return;

    const newDest: RecentDestination = {
      name: place.name,
      address: place.address || undefined,
      latitude: place.lat,
      longitude: place.lng,
    };
    setSelectedDestination({
      name: place.name,
      address: place.address || undefined,
      latitude: place.lat,
      longitude: place.lng,
      taskId: 0,
    });
    saveRecentDestination(newDest);
    void rememberRecentDestination({
      ...newDest,
      provider: place.provider,
      provider_place_id: suggestion.id,
    });
    setRecentDestinations(getRecentDestinations());
    setSearchQuery('');
    setGeoDestResults([]);
    setIsDestSearchOpen(false);
  }, []);

  const searchOriginPlaces = useCallback(async (query: string): Promise<void> => {
    if (!query.trim()) {
      originSearchAbortRef.current?.abort();
      setOriginGeoResults([]);
      return;
    }
    originSearchAbortRef.current?.abort();
    const abort = new AbortController();
    originSearchAbortRef.current = abort;
    const requestId = ++originSearchRequestIdRef.current;

    try {
      let proximity: [number, number] | undefined = lastPosition
        ? [lastPosition.coords.longitude, lastPosition.coords.latitude]
        : undefined;
      if (proximity) {
        setCachedSearchProximity(proximity[0], proximity[1]);
      } else {
        const cached = getCachedSearchProximity();
        if (cached) proximity = cached;
        else warmSearchProximity();
      }
      const suggestions = await suggestPlaces(query, {
        sessionToken: originSessionTokenRef.current,
        proximity,
        limit: 12,
        signal: abort.signal,
      });
      if (requestId !== originSearchRequestIdRef.current) return;
      if (suggestions.length > 0) {
        setOriginGeoResults(suggestions);
      } else {
        setOriginGeoResults([]);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (requestId !== originSearchRequestIdRef.current) return;
    }
  }, [lastPosition]);

  const handleOriginSuggestionSelect = useCallback(async (suggestion: PlaceSuggestion): Promise<void> => {
    setIsOriginResolving(true);
    const place = await retrievePlace(suggestion);
    setIsOriginResolving(false);
    // Rotate session token after retrieval
    originSessionTokenRef.current = createSearchSessionToken();
    if (!place) return;

    setCustomOrigin({
      name: place.name,
      address: place.address || '',
      latitude: place.lat,
      longitude: place.lng,
    });
    setOriginQuery('');
    setOriginGeoResults([]);
    setIsOriginSearchOpen(false);
  }, []);

  // Boot GPS for map preview. We deliberately do NOT force a permission prompt
  // on page load — the Start flow prompts when the user actually starts a task,
  // which avoids a surprise prompt and a duplicate request. We also suspend this
  // preview watcher during active tracking, since the location reporter owns the
  // GPS watch then (prevents two concurrent watchPosition subscriptions).
  useEffect(() => {
    let mounted = true;
    const bootLocation = async () => {
      const status = await checkPermission();
      if (status !== 'granted') return;
      try {
        await getCurrentPosition();
      } catch {
        // ignore — GPS may be temporarily unavailable
      }
      if (mounted && phase !== 'activity_started') {
        await startWatching(() => {});
      } else if (mounted && isFromTrackingScreen) {
        // Resume after refresh: one-shot GPS fix so route/ETA can compute before reporter starts.
        try {
          await getCurrentPosition();
        } catch {
          // best-effort — restored route origin may still come from taskRoute
        }
      }
    };
    void bootLocation();
    return () => {
      mounted = false;
      // Never tear down the shared native FGS while an active ride owns the watch.
      const activeId = useTrackingStore.getState().activeTrackingTaskId;
      if (activeId == null && phase !== 'activity_started') {
        stopWatching();
      }
    };
  }, [checkPermission, getCurrentPosition, startWatching, stopWatching, phase, isFromTrackingScreen]);

  // Real-time polyline from WebSocket store
  const livePolyline = liveTask?.polyline ?? EMPTY_POLYLINE;

  const geofenceRadius =
    liveTask?.destination?.radiusMeters ??
    taskRoute?.destination.radius_meters ??
    activeTask?.proximityThreshold ??
    null;

  // Route origin: prefer live GPS, then restored tracking state (resume after refresh).
  const routeOriginPosition = useMemo((): [number, number] | null => {
    if (customOrigin) return [customOrigin.longitude, customOrigin.latitude];
    if (lastPosition) return [lastPosition.coords.longitude, lastPosition.coords.latitude];
    if (located) return [located.lng, located.lat];
    if (liveTask?.lastPosition) return liveTask.lastPosition;
    const routePoints = taskRoute?.points;
    if (routePoints && routePoints.length > 0) {
      const last = routePoints[routePoints.length - 1];
      return [last.longitude, last.latitude];
    }
    if (taskRoute?.start) {
      return [taskRoute.start.longitude, taskRoute.start.latitude];
    }
    return null;
  }, [customOrigin, lastPosition, located, liveTask?.lastPosition, taskRoute]);

  const effectiveOriginLat = routeOriginPosition?.[1] ?? null;
  const effectiveOriginLng = routeOriginPosition?.[0] ?? null;

  // Fetch routes for all 3 transport modes in parallel using the Mapbox Directions API.
  // Each mode uses its correct profile: driving-traffic (real congestion), cycling, walking.
  // The displayed route geometry on the map also switches per mode from the pre-fetched data.
  useEffect(() => {
    const token = getMapboxPublicToken() || env.MAPBOX_TOKEN;
    if (!token || !selectedDestination) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- route fetch gate
      setIsRouteLoading(false);
      return;
    }
    if (effectiveOriginLng == null || effectiveOriginLat == null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- route fetch gate
      setIsRouteLoading(false);
      return;
    }

    const origin: [number, number] = [effectiveOriginLng, effectiveOriginLat];
    const destination: [number, number] = [selectedDestination.longitude, selectedDestination.latitude];
    const fallback: [number, number][] = [origin, destination];
    let cancelled = false;
    setIsRouteLoading(true);

    const modes = (['driving', 'cycling', 'walking'] as const);

    void Promise.all(
      modes.map((mode) =>
        fetchDirectionsRoute(origin, destination, token, PROFILE_MAP[mode]).then((result) => ({
          mode,
          result,
        })),
      ),
    ).then((results) => {
      if (cancelled) return;

      const byMode: Partial<Record<TransportMode, DirectionsResult>> = {};
      for (const { mode, result } of results) {
        if (result) byMode[mode] = result;
      }
      setRoutesByMode(byMode);

      // Set the map route to whichever mode is currently selected
      const current = byMode[transportModeRef.current];
      setPlannedRoute(current && current.coords.length > 1 ? current.coords : fallback);

      // Seed distance remaining from the driving route (most relevant for initial display)
      const seedDist = byMode.driving?.distance ?? byMode.cycling?.distance ?? null;
      setDistanceRemainingM((prev) => (prev == null ? seedDist : prev));

      setIsRouteLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [
    effectiveOriginLng,
    effectiveOriginLat,
    selectedDestination?.latitude,
    selectedDestination?.longitude,
  ]);

  // When the user switches transport mode, instantly swap the map route from cached data
  useEffect(() => {
    const result = routesByMode[transportMode];
    if (result && result.coords.length > 1) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- swap cached route geometry for mode
      setPlannedRoute(result.coords);
    }
  }, [transportMode, routesByMode]);

  // ETA per mode — directly from the Mapbox API duration (seconds → minutes)
  const etaByMode = useMemo((): Record<TransportMode, number | null> => {
    return {
      driving:  routesByMode.driving  ? Math.ceil(routesByMode.driving.duration  / 60) : null,
      cycling:  routesByMode.cycling  ? Math.ceil(routesByMode.cycling.duration  / 60) : null,
      walking:  routesByMode.walking  ? Math.ceil(routesByMode.walking.duration  / 60) : null,
    };
  }, [routesByMode]);

  // Time + distance per mode for the sheet: the real route, or a marked
  // estimate when directions are unavailable (never a bare "---").
  const modeRoutes = useMemo((): Partial<Record<TransportMode, ModeRoute>> => {
    if (!selectedDestination || effectiveOriginLng == null || effectiveOriginLat == null || isRouteLoading) {
      return Object.fromEntries(
        (['driving', 'cycling', 'walking'] as const)
          .filter((m) => routesByMode[m])
          .map((m) => [m, { duration: routesByMode[m]!.duration, distance: routesByMode[m]!.distance, estimated: false }]),
      );
    }
    const origin: [number, number] = [effectiveOriginLng, effectiveOriginLat];
    const dest: [number, number] = [selectedDestination.longitude, selectedDestination.latitude];
    const out: Partial<Record<TransportMode, ModeRoute>> = {};
    for (const m of ['driving', 'cycling', 'walking'] as const) {
      const r = routesByMode[m];
      out[m] = r ? { duration: r.duration, distance: r.distance, estimated: false } : estimateRoute(origin, dest, m);
    }
    return out;
  }, [routesByMode, selectedDestination, effectiveOriginLng, effectiveOriginLat, isRouteLoading]);

  // Search results: active task destinations + recents
  const taskDestOptions = useMemo((): RecentDestination[] =>
    tasks
      .filter((t) => taskHasMapLocation(t))
      .map((t) => ({
        name: t.title,
        address: t.address ?? undefined,
        latitude: t.latitude,
        longitude: t.longitude,
        taskId: Number(t.id),
        taskStatus: t.status,
      })),
    [tasks],
  );

  const searchResults = useMemo((): (RecentDestination | PlaceSuggestion)[] => {
    const seen = new Set<string>();
    const combined: (RecentDestination | PlaceSuggestion)[] = [];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      for (const loc of savedLocations) {
        if (!loc.isActive) continue;
        const matches =
          loc.name.toLowerCase().includes(q) ||
          (loc.address?.toLowerCase().includes(q) ?? false) ||
          (loc.type?.toLowerCase().includes(q) ?? false);
        if (matches && !seen.has(loc.name)) {
          seen.add(loc.name);
          combined.push({
            name: loc.name,
            address: loc.address ?? undefined,
            latitude: loc.latitude,
            longitude: loc.longitude,
          });
        }
      }
      for (const r of geoDestResults) {
        if (seen.has(r.name)) continue;
        seen.add(r.name);
        combined.push(r);
      }
    }

    const taskRecents: RecentDestination[] = [];
    const seenTaskIds = new Set<number>();
    for (const rd of recentDestinations) {
      if (rd.taskId !== undefined && seenTaskIds.has(rd.taskId)) continue;
      if (rd.taskId !== undefined) seenTaskIds.add(rd.taskId);
      taskRecents.push(rd);
    }

    if (!searchQuery.trim()) {
      const taskIds = new Set(taskDestOptions.map((t) => t.taskId).filter((id): id is number => id != null));
      return taskRecents.filter((r) => r.taskId == null || !taskIds.has(r.taskId));
    }

    const q = searchQuery.toLowerCase();
    for (const td of taskDestOptions) {
      if (
        !seen.has(td.name) &&
        (td.name.toLowerCase().includes(q) || (td.address?.toLowerCase().includes(q) ?? false))
      ) {
        seen.add(td.name);
        combined.push(td);
      }
    }
    for (const r of taskRecents) {
      if (
        !seen.has(r.name) &&
        (r.name.toLowerCase().includes(q) || (r.address?.toLowerCase().includes(q) ?? false))
      ) {
        combined.push(r);
      }
    }
    return combined;
  }, [taskDestOptions, recentDestinations, searchQuery, geoDestResults, savedLocations]);

  // ── Handlers ────────────────────────────────────────────────────────────────

  const handleOpenDestSearch = useCallback(() => {
    if (phase === 'activity_started') return;
    setSearchQuery('');
    setGeoDestResults([]);
    setIsDestSearchOpen(true);
  }, [phase]);

  const handleOpenOriginSearch = useCallback(() => {
    if (phase === 'activity_started') return;
    setOriginQuery('');
    setOriginGeoResults([]);
    setIsOriginSearchOpen(true);
  }, [phase]);

  const handleSelectDestination = useCallback((dest: RecentDestination) => {
    const taskIdForDest = dest.taskId ?? 0;
    const matchedTask = taskIdForDest > 0 ? tasks.find((t) => t.id === String(taskIdForDest)) : undefined;
    setSelectedDestination({
      name: dest.name,
      address: dest.address,
      latitude: dest.latitude,
      longitude: dest.longitude,
      taskId: taskIdForDest,
      taskStatus: matchedTask?.status ?? dest.taskStatus,
    });
    setPhase('destination_selected');
    saveRecentDestination(dest);
    void rememberRecentDestination(dest);
    setTimeout(() => setRecentDestinations(getRecentDestinations()), 0);
    setIsDestSearchOpen(false);
    setSearchQuery('');
    setGeoDestResults([]);
  }, [tasks]);

  const handleSelectOrigin = useCallback(async (suggestion: PlaceSuggestion): Promise<void> => {
    await handleOriginSuggestionSelect(suggestion);
  }, [handleOriginSuggestionSelect]);

  /**
   * Find the person: permission → Android's "turn on location" dialog → fix.
   * Keeps following them afterwards. Returns the position (or null, with one
   * clear toast saying how to fix it).
   */
  const findMe = useCallback(async () => {
    const pos = await locate();
    if (!pos) return null;
    setLocated({ lng: pos.longitude, lat: pos.latitude, accuracy: pos.accuracyMeters });
    // Location is on now: keep the dot following them (best effort).
    if (phase !== 'activity_started') void startWatching(() => {}).catch(() => {});
    return pos;
  }, [locate, phase, startWatching]);

  const handleShowMyLocation = useCallback(() => {
    setPinMode(false);
    void (async () => {
      const pos = await findMe();
      if (!pos) return;
      const map = mapInstanceRef.current;
      if (map) {
        flyToPoint(map, pos.longitude, pos.latitude);
        setAccuracyCircle(map, { lng: pos.longitude, lat: pos.latitude, meters: pos.accuracyMeters ?? 30 });
      }
      setYouChip({ lng: pos.longitude, lat: pos.latitude, address: null });
      const address = await reverseGeocode(pos.longitude, pos.latitude);
      setYouChip((prev) => (prev && prev.lat === pos.latitude && prev.lng === pos.longitude ? { ...prev, address } : prev));
    })();
  }, [findMe]);

  const handleUseMyLocation = useCallback(() => {
    setCustomOrigin(null);
    setIsOriginSearchOpen(false);
    setOriginQuery('');
    setOriginGeoResults([]);
    void findMe();
  }, [findMe]);

  const handleClearOrigin = useCallback(() => {
    setCustomOrigin(null);
    void handleUseMyLocation();
  }, [handleUseMyLocation]);

  const SEARCH_DEBOUNCE_MS = 300;
  const SEARCH_MIN_CHARS = 2;

  const handleDestQueryChange = useCallback((q: string) => {
    setSearchQuery(q);
    if (destSearchDebounceRef.current) clearTimeout(destSearchDebounceRef.current);
    if (q.trim().length < SEARCH_MIN_CHARS) {
      setGeoDestResults([]);
      return;
    }
    destSearchDebounceRef.current = setTimeout(() => {
      void searchGeoDestPlaces(q);
    }, SEARCH_DEBOUNCE_MS);
  }, [searchGeoDestPlaces]);

  const handleOriginQueryChange = useCallback((q: string) => {
    setOriginQuery(q);
    if (originSearchDebounceRef.current) clearTimeout(originSearchDebounceRef.current);
    if (q.trim().length < SEARCH_MIN_CHARS) {
      setOriginGeoResults([]);
      return;
    }
    originSearchDebounceRef.current = setTimeout(() => {
      void searchOriginPlaces(q);
    }, SEARCH_DEBOUNCE_MS);
  }, [searchOriginPlaces]);

  useEffect(() => {
    return () => {
      if (destSearchDebounceRef.current) clearTimeout(destSearchDebounceRef.current);
      if (originSearchDebounceRef.current) clearTimeout(originSearchDebounceRef.current);
    };
  }, []);

  const runStartSession = useCallback(async (permissionRetry = false) => {
    if (!selectedDestination?.taskId) return null;
    if (startRideInFlightRef.current || isLaunchingRide) return null;

    const taskId = selectedDestination.taskId;
    const existingTask = tasks.find((t) => t.id === String(taskId));
    const isResume = existingTask?.status === 'in_progress';

    if (!companyId) {
      toast.error('Session error', 'Company context is missing. Please reload and try again.');
      return null;
    }

    startRideInFlightRef.current = true;
    setIsLaunchingRide(true);
    setTrackingStatus('connecting');
    setInitialDistanceRemainingM(null);
    nearAlertShownRef.current = false;

    const markTrackingLive = () => {
      setTrackingStatus('live');
      queryClient.invalidateQueries({ queryKey: taskKeys.all });
    };

    const beginSession = (opts: {
      arrived?: boolean;
      trackingSessionId?: number;
      startPoint: [number, number];
    }) => {
      const { arrived, trackingSessionId, startPoint } = opts;
      const avatarUrl = getSafeAvatarSrc(user?.avatar_url ?? null);
      const point =
        startPoint ??
        useTrackingStore.getState().liveTaskMap[taskId]?.lastPosition ??
        (effectiveOriginLng != null && effectiveOriginLat != null
          ? ([effectiveOriginLng, effectiveOriginLat] as [number, number])
          : null);

      useTrackingStore.getState().upsertTask(taskId, {
        ...(trackingSessionId != null ? { trackingSessionId } : {}),
        status: arrived ? 'arrived' : 'tracking',
        lastPosition: point,
        polyline: point ? [point] : [],
        agentName: displayName,
        agentAvatar: avatarUrl,
        taskTitle: selectedDestination?.name ?? existingTask?.title ?? 'Task',
      });
      setPhase('activity_started');
      setIsLaunchingRide(false);
      if (arrived) setHasArrived(true);
      startTracking(taskId, companyId, {
        onArrived: () => setHasArrived(true),
        onNearDestination: () => {
          if (!nearAlertShownRef.current) {
            nearAlertShownRef.current = true;
            void notifyTrackingNearDestination(taskId);
          }
        },
        onDistanceRemaining: (m) => setDistanceRemainingM(m),
      });
    };

    try {
      const demoSyntheticStart =
        isDemoOrganization(profile) && selectedDestination
          ? demoSyntheticStartFromDestination(
              selectedDestination.latitude,
              selectedDestination.longitude,
            )
          : null;

      const result = await startMapTaskSession({
        taskId,
        companyId,
        isResume,
        lastPosition,
        syntheticStart: demoSyntheticStart,
        customOrigin: customOrigin
          ? { latitude: customOrigin.latitude, longitude: customOrigin.longitude }
          : null,
        effectiveOriginLng,
        effectiveOriginLat,
        resolveLocationPermission: permissionRetry
          ? retryLocationPermission
          : ensureLocationPermission,
        resolveCurrentPosition,
        startTaskAsync,
        beginSession,
        markTrackingLive,
        stopTracking,
        onRouteHydrated: (arrived) => {
          if (arrived) setHasArrived(true);
        },
        onRollback: () => {
          setPhase('destination_selected');
          setIsLaunchingRide(false);
          setTrackingStatus('error');
        },
      });

      if (!result.ok) {
        if (result.reason === 'permission_denied') {
          setIsLaunchingRide(false);
          setTrackingStatus('idle');
          setPermGate('denied');
        } else if (result.reason === 'location_error') {
          setIsLaunchingRide(false);
          setPhase('destination_selected');
          setTrackingStatus('idle');
          toast.error('Location error', 'Could not get your current position. Please try again.');
        } else if (result.reason === 'api_error') {
          toast.error('Could not start task', getApiErrorMessage(result.error));
        }
        return null;
      }

      setPermGate(null);
      if (result.kind === 'resume') {
        toast.success('Tracking resumed', 'You are live again.');
      } else if (result.kind === 'reconnect') {
        toast.success('Tracking active', 'Reconnected to your task.');
      } else {
        toast.success('Task started', 'Tracking is now active.');
      }

      return result;
    } finally {
      startRideInFlightRef.current = false;
    }
  }, [
    selectedDestination,
    tasks,
    companyId,
    isLaunchingRide,
    startTaskAsync,
    startTracking,
    stopTracking,
    ensureLocationPermission,
    retryLocationPermission,
    resolveCurrentPosition,
    lastPosition,
    customOrigin,
    effectiveOriginLng,
    effectiveOriginLat,
    displayName,
    user?.avatar_url,
    queryClient,
  ]);

  const handleStartActivity = useCallback(async (permissionRetry = false): Promise<void> => {
    await runStartSession(permissionRetry);
  }, [runStartSession]);

  useEffect(() => {
    if (!permGate) return;

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void checkPermission().then((status) => {
        if (status !== 'granted') return;
        if (isFromTrackingScreen && phase === 'activity_started') {
          void handleResumePermission();
        } else if (permGate === 'denied') {
          void handleStartActivity(true);
        } else {
          setPermGate(null);
        }
      });
    };

    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [permGate, checkPermission, isFromTrackingScreen, phase, handleResumePermission, handleStartActivity]);

  const resolveOpenDestination = useCallback(() => {
    const taskRecord =
      trackingTask ??
      (selectedDestination?.taskId
        ? tasks.find((t) => t.id === String(selectedDestination.taskId))
        : undefined);

    return resolveTaskDestinationCoords({
      liveDestination: liveTask?.destination ?? null,
      routeDestination: taskRoute?.destination ?? null,
      selectedDestination,
      taskRecord: taskRecord
        ? { latitude: taskRecord.latitude, longitude: taskRecord.longitude }
        : null,
    });
  }, [
    trackingTask,
    selectedDestination,
    tasks,
    liveTask?.destination,
    taskRoute?.destination,
  ]);

  const openTaskInGoogleMaps = useCallback(() => {
    const destination = resolveOpenDestination();

    if (!destination) {
      toast.error(
        'Destination unavailable',
        'This task has no valid map coordinates. Update the task location before navigating.',
      );
      return;
    }

    try {
      openGoogleMapsNavigation({
        destination,
        travelMode: resolveGoogleMapsTravelMode(transportMode),
        useDeviceLocationAsOrigin: true,
      });
    } catch {
      toast.error(
        'Destination unavailable',
        'Could not open Google Maps with a valid destination for this task.',
      );
    }
  }, [resolveOpenDestination, transportMode]);

  const handleProceedWithGoogleMaps = useCallback(async (): Promise<void> => {
    if (!resolveOpenDestination()) {
      toast.error(
        'Destination unavailable',
        'This task has no valid map coordinates. Update the task location before navigating.',
      );
      return;
    }

    const notifPerm = await requestTrackingNotificationPermission();
    if (notifPerm === 'denied' || notifPerm === 'unsupported') {
      toast.info(
        'Notifications disabled',
        'Alerts will only show inside the app while you use Google Maps.',
      );
    }

    const result = await runStartSession();
    if (!result?.ok) return;

    openTaskInGoogleMaps();
  }, [runStartSession, openTaskInGoogleMaps]);

  const handleOpenGoogleMaps = useCallback((): void => {
    openTaskInGoogleMaps();
  }, [openTaskInGoogleMaps]);

  useEffect(() => {
    if (phase !== 'activity_started' || trackingStatus === 'live') return;
    if (liveTask?.lastUpdatedAt || isWatching) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- promote connecting to live when GPS resumes
      setTrackingStatus('live');
    }
  }, [phase, trackingStatus, liveTask?.lastUpdatedAt, isWatching]);

  // Success feedback when the agent reaches the destination (once per session).
  const arrivedToastShownRef = useRef(false);
  const autoOpenedCompleteRef = useRef(false);
  useEffect(() => {
    if (phase !== 'activity_started') {
      arrivedToastShownRef.current = false;
      return;
    }
    if (hasArrived && !arrivedToastShownRef.current) {
      arrivedToastShownRef.current = true;
      const taskId = trackingTaskId ?? selectedDestination?.taskId;
      if (isDocumentHidden() && taskId) {
        void notifyTrackingArrived(taskId);
      } else {
        toast.success('Destination reached', 'You can complete the task now.');
      }
    }
  }, [phase, hasArrived, trackingTaskId, selectedDestination?.taskId]);

  // Auto-open completion requirements when configured on the task.
  useEffect(() => {
    if (!hasArrived) {
      autoOpenedCompleteRef.current = false;
      return;
    }
    if (autoOpenedCompleteRef.current) return;
    if (phase !== 'activity_started') return;
    if (!trackingTask) return;
    if (!resolveCompletionRequirements(trackingTask).hasConfiguredRequirements) return;
    const open = setTimeout(() => {
      autoOpenedCompleteRef.current = true;
      setPhase('activity_ended');
    }, 0);
    return () => clearTimeout(open);
  }, [hasArrived, phase, trackingTask]);

  const handleEndActivity = useCallback((): void => {
    if (hasArrived) {
      // Keep GPS/tracking alive while the completion sheet is open (matches auto-open path).
      setPhase('activity_ended');
      return;
    }
    const pausedTaskId = trackingTaskId;
    const company = companyId;
    // Not at destination — pause tracking, do not open completion workflow.
    void (async () => {
      await stopTracking({ reason: 'paused' });
      setTrackingStatus('idle');
      setPhase('destination_selected');
      if (pausedTaskId && company) {
        try {
          const route = await trackingApi.getTaskRoute(pausedTaskId, company);
          const summary = summarizeTaskRoute(route);
          toast.info('Tracking paused', formatTripSummaryToast(summary, 'paused'));
          return;
        } catch {
          // fall through to generic copy
        }
      }
      toast.info('Tracking paused', 'Your task is still in progress. Tap Start when you are ready to continue.');
    })();
  }, [stopTracking, hasArrived, trackingTaskId, companyId]);

  const handleShareDestination = useCallback(() => {
    if (!selectedDestination) return;
    void shareDestination(selectedDestination, transportMode).then((result) => {
      if (result === 'copied') toast.success('Link copied', 'Directions to this place are on your clipboard.');
      else if (result === 'failed') toast.error('Could not share', 'Sharing is not available on this device.');
    });
  }, [selectedDestination, transportMode]);

  // ── Field trip toward a place (not a task) ────────────────────────────────
  const onFieldTripNow = fieldTrip.local != null;
  const placeDestination = selectedDestination && (selectedDestination.taskId ?? 0) <= 0 ? selectedDestination : null;

  const handleStartTrip = useCallback(() => {
    if (!placeDestination) return;
    if (fieldTrip.local) {
      toast.info('You are already on a trip', 'End it first to start a new one.');
      return;
    }
    if (fieldTrip.reportDue && fieldTrip.reportPolicy === 'required') {
      const dueId = fieldTrip.reportDue.trip_id;
      toast.warning('Finish your last trip report first', 'It only takes a minute.', {
        action: { label: 'Finish report', onClick: () => router.push(tripReviewPath(dueId)) },
      });
      return;
    }
    // GPS, permissions and battery checks, exactly like starting from Home.
    setTripPreflightOpen(true);
  }, [placeDestination, fieldTrip.local, fieldTrip.reportDue, fieldTrip.reportPolicy, router]);

  const handleTripPreflightReady = useCallback(
    (position: { latitude: number; longitude: number; accuracyMeters: number | null; recordedAt: string } | null) => {
      setTripPreflightOpen(false);
      if (!placeDestination) return;
      setTripBusy(true);
      void fieldTrip
        .startTrip(position, {
          name: placeDestination.name,
          address: placeDestination.address ?? null,
          latitude: placeDestination.latitude,
          longitude: placeDestination.longitude,
        })
        .then((ok) => {
          if (ok) toast.success('Trip started', `Tracking your trip to ${placeDestination.name}.`);
        })
        .finally(() => setTripBusy(false));
    },
    [placeDestination, fieldTrip],
  );

  const handleEndTrip = useCallback(() => {
    setTripBusy(true);
    void (async () => {
      const position = await readBrowserPosition(5_000).catch(() => null);
      const ended = await fieldTrip.endTrip(position);
      setTripBusy(false);
      if (ended?.report_status === 'due') router.push(tripReviewPath(ended.id));
    })();
  }, [fieldTrip, router]);

  const handleNavigatePlace = useCallback(() => {
    if (!selectedDestination) return;
    try {
      openGoogleMapsNavigation({
        destination: { latitude: selectedDestination.latitude, longitude: selectedDestination.longitude },
        travelMode: resolveGoogleMapsTravelMode(transportMode),
        useDeviceLocationAsOrigin: !customOrigin,
        ...(customOrigin ? { origin: { latitude: customOrigin.latitude, longitude: customOrigin.longitude } } : {}),
      });
    } catch {
      toast.error('Could not open Google Maps', 'Try again, or check that Google Maps is installed.');
    }
  }, [selectedDestination, transportMode, customOrigin]);

  // Back on the map during a trip started toward a place: show that place again.
  const tripDestination = fieldTrip.local?.destination ?? fieldTrip.serverTrip?.destination ?? null;
  useEffect(() => {
    if (!tripDestination || selectedDestination || phase === 'activity_started') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the trip's destination once
    setSelectedDestination({
      name: tripDestination.name,
      address: tripDestination.address ?? undefined,
      latitude: tripDestination.latitude,
      longitude: tripDestination.longitude,
      taskId: 0,
    });
    // Only when a trip with a destination appears (not on every edit).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripDestination?.latitude, tripDestination?.longitude]);

  // On a trip toward the place shown: Google Maps-style navigation view.
  const tripNavActive =
    onFieldTripNow &&
    phase !== 'activity_started' &&
    tripDestination != null &&
    placeDestination != null &&
    Math.abs(placeDestination.latitude - tripDestination.latitude) < 1e-5 &&
    Math.abs(placeDestination.longitude - tripDestination.longitude) < 1e-5;

  // Follow the GPS closely while navigating (speed, heading, progress).
  useEffect(() => {
    if (tripNavActive && !isWatching) void startWatching(() => {}).catch(() => {});
  }, [tripNavActive, isWatching, startWatching]);

  // Full-screen navigation: the tab bar would cover the time / distance bar.
  const { hide: hideBottomNav, show: showBottomNav } = useBottomNavVisibility();
  useEffect(() => {
    if (!tripNavActive) return;
    hideBottomNav();
    return () => showBottomNav();
  }, [tripNavActive, hideBottomNav, showBottomNav]);

  const handleCancelRoute = useCallback(() => {
    if (phase === 'activity_started') return;
    setSelectedDestination(null);
    setPlannedRoute([]);
    setPhase('idle');
  }, [phase]);

  const handleOpenTaskPicker = useCallback(() => {
    if (phase === 'activity_started') return;
    handleOpenDestSearch();
  }, [phase, handleOpenDestSearch]);

  const handleTaskDone = useCallback((): void => {
    queryClient.invalidateQueries({ queryKey: taskKeys.all });
    setPhase('idle');
    setSelectedDestination(null);
    setHasArrived(false);
    setPlannedRoute([]);
    setTrackingStatus('idle');
  }, [queryClient]);

  // ── Saved locations ──────────────────────────────────────────────────────────

  const savedLocationPins = useMemo<SavedLocationPin[]>(
    () => {
      if (!showBusinessPins) return [];
      return savedLocations
        .filter((loc) => loc.isActive)
        .map((loc) => ({
          id: loc.id,
          name: loc.name,
          type: loc.type,
          longitude: loc.longitude,
          latitude: loc.latitude,
          color: getSavedLocationType(loc.type).color,
          selected: loc.id === selectedSavedId,
        }));
    },
    [savedLocations, selectedSavedId, showBusinessPins],
  );

  const selectedSavedLocation = useMemo<SavedLocation | null>(
    () => savedLocations.find((loc) => loc.id === selectedSavedId) ?? null,
    [savedLocations, selectedSavedId],
  );

  const handleMapPin = useCallback((lng: number, lat: number) => {
    setPinMode(false);
    setPendingPin({ lat, lng, address: null });
    void reverseGeocode(lng, lat).then((address) => {
      setPendingPin((prev) =>
        prev && prev.lat === lat && prev.lng === lng ? { ...prev, address } : prev,
      );
    });
  }, []);

  const handleSavedLocationClick = useCallback((id: number) => {
    setSelectedSavedId(id);
  }, []);

  /** Save where I am now: same locate flow, then the save form, prefilled. */
  const handleSaveCurrentLocation = useCallback(() => {
    setPinMode(false);
    void (async () => {
      const pos = await findMe();
      if (!pos) return;
      const { latitude, longitude } = pos;
      setPendingPin({ lat: latitude, lng: longitude, address: null });
      const address = await reverseGeocode(longitude, latitude);
      setPendingPin((prev) => (prev && prev.lat === latitude && prev.lng === longitude ? { ...prev, address } : prev));
    })();
  }, [findMe]);

  const handleSavePlaceChoice = useCallback(
    (choice: SavePlaceChoice) => {
      setSaveMenuOpen(false);
      setSelectedSavedId(null);
      if (choice === 'current') handleSaveCurrentLocation();
      else if (choice === 'pick') openPickOnMap('save');
      else if (choice === 'search') {
        // The form's address search sets the real spot; start from what's on screen.
        const c = mapInstanceRef.current?.getCenter();
        const lat = c?.lat ?? located?.lat ?? lastPosition?.coords.latitude;
        const lng = c?.lng ?? located?.lng ?? lastPosition?.coords.longitude;
        if (lat != null && lng != null) setPendingPin({ lat, lng, address: null, focusSearch: true });
      }
    },
    [handleSaveCurrentLocation, located, lastPosition, openPickOnMap],
  );

  const handleSubmitSavedLocation = useCallback(
    async (input: CreateSavedLocationInput) => {
      try {
        await createSavedLocation(input);
        setPendingPin(null);
      } catch (err) {
        showApiErrorToast(err, 'Could not save location');
      }
    },
    [createSavedLocation],
  );

  const handleTogglePinMode = useCallback(() => {
    setSelectedSavedId(null);
    setPendingPin(null);
    setPinMode((prev) => !prev);
  }, []);

  // Derived positions
  const isNavigating = phase === 'activity_started';
  // Field trip (not a task): show the person's own live route and position.
  const onFieldTrip = useFieldTripStore((s) => s.local != null);
  const tripTrail = useFieldTripStore((s) => s.trail);
  const tripPosition = useFieldTripStore((s) => s.lastPosition);
  const showTripOnMap = onFieldTrip && !isNavigating;
  // Navigating a trip: always the real GPS position (never a typed starting point).
  const navLng = lastPosition?.coords.longitude ?? tripPosition?.[0] ?? null;
  const navLat = lastPosition?.coords.latitude ?? tripPosition?.[1] ?? null;
  const agentLng = isNavigating
    ? liveTask?.lastPosition?.[0] ?? lastPosition?.coords.longitude ?? customOrigin?.longitude ?? null
    : tripNavActive
      ? navLng
      : customOrigin?.longitude ?? (showTripOnMap ? tripPosition?.[0] : null) ?? lastPosition?.coords.longitude ?? located?.lng ?? null;
  const agentLat = isNavigating
    ? liveTask?.lastPosition?.[1] ?? lastPosition?.coords.latitude ?? customOrigin?.latitude ?? null
    : tripNavActive
      ? navLat
      : customOrigin?.latitude ?? (showTripOnMap ? tripPosition?.[1] : null) ?? lastPosition?.coords.latitude ?? located?.lat ?? null;
  const agentPosition = useMemo<[number, number] | null>(
    () => (agentLng != null && agentLat != null ? [agentLng, agentLat] : null),
    [agentLng, agentLat],
  );

  const tripNav = useTripNavigation({
    active: tripNavActive,
    position: tripNavActive ? agentPosition : null,
    accuracyM: lastPosition?.coords.accuracy ?? null,
    destination: tripNavActive && placeDestination ? [placeDestination.longitude, placeDestination.latitude] : null,
    mode: transportMode,
  });

  const mapMode = isNavigating || tripNavActive ? 'navigation' as const : 'preview' as const;
  const traveledCoords = useMemo(
    () => (showTripOnMap && tripTrail.length > 1 ? tripTrail : buildTraveledSegment(livePolyline)),
    [showTripOnMap, tripTrail, livePolyline],
  );
  const remainingRouteCoords = useMemo(() => {
    if (tripNavActive && tripNav.remainingCoords) return tripNav.remainingCoords;
    if (!isNavigating) return plannedRoute;
    return agentPosition ? sliceRemainingRoute(plannedRoute, agentPosition) : plannedRoute;
  }, [tripNavActive, tripNav.remainingCoords, isNavigating, plannedRoute, agentPosition]);

  // Use the API's accurate distance for the selected mode; fall back to haversine if not yet loaded
  const totalRouteDistanceM = useMemo(() => {
    const apiDist = routesByMode[transportMode]?.distance;
    if (apiDist != null) return apiDist;
    if (plannedRoute.length < 2) return null;
    let total = 0;
    for (let i = 1; i < plannedRoute.length; i++) {
      total += haversineMeters(
        plannedRoute[i - 1][1],
        plannedRoute[i - 1][0],
        plannedRoute[i][1],
        plannedRoute[i][0],
      );
    }
    return total;
  }, [routesByMode, transportMode, plannedRoute]);

  const agentAvatarUrl = getSafeAvatarSrc(user?.avatar_url ?? null);
  const agentMarker = useMemo(
    () => ({
      displayName,
      avatarUrl: isOnline ? agentAvatarUrl : null,
      preferInitials: !isOnline,
      headingDegrees: isNavigating
        ? liveTask?.lastHeadingDegrees ?? lastPosition?.coords.heading ?? null
        : lastPosition?.coords.heading ?? null,
      speedMps: isNavigating
        ? liveTask?.lastSpeedMps ?? lastPosition?.coords.speed ?? null
        : lastPosition?.coords.speed ?? null,
    }),
    [
      displayName,
      isOnline,
      agentAvatarUrl,
      isNavigating,
      liveTask?.lastHeadingDegrees,
      liveTask?.lastSpeedMps,
      lastPosition?.coords.heading,
      lastPosition?.coords.speed,
    ],
  );

  const rideTrackingStatus = useMemo((): 'connecting' | 'live' | 'error' => {
    if (trackingStatus === 'error') return 'error';
    if (trackingStatus === 'connecting') return 'connecting';
    return 'live';
  }, [trackingStatus]);

  const destinationMarkerKind = (selectedDestination?.taskId ?? 0) > 0 ? 'task' as const : 'place' as const;

  const selectedDestTask = useMemo(
    () => (selectedDestination?.taskId ? tasks.find((t) => t.id === String(selectedDestination.taskId)) : undefined),
    [selectedDestination, tasks],
  );

  const selectedDestLng = selectedDestination?.longitude ?? null;
  const selectedDestLat = selectedDestination?.latitude ?? null;
  const destinationPosition = useMemo<[number, number] | null>(
    () => (selectedDestLng != null && selectedDestLat != null ? [selectedDestLng, selectedDestLat] : null),
    [selectedDestLng, selectedDestLat],
  );

  const isSheetCollapsed = sheetSnapIndex <= MAP_SHEET_COLLAPSED_SNAP_INDEX;
  const showMapChrome = !isDestSearchOpen && !isOriginSearchOpen;

  const handleSheetSnapChange = useCallback((snapIndex: number) => {
    setSheetSnapIndex(snapIndex);
  }, []);

  useEffect(() => {
    if (selectedDestination) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- expand sheet when destination is selected
      setSheetSnapIndex(MAP_SHEET_EXPANDED_SNAP_INDEX);
    }
  }, [selectedDestination?.taskId, selectedDestination?.latitude, selectedDestination?.longitude]);

  return (
    <div className="fixed inset-0 flex flex-col bg-[#0A1D25] text-white overflow-hidden select-none">
      {/* Dynamic Mapbox Map */}
      <div className="absolute inset-0 z-0">
        <MapboxMap
          agentPosition={agentPosition}
          destinationPosition={destinationPosition}
          traveledCoords={traveledCoords}
          remainingRouteCoords={remainingRouteCoords}
          mode={mapMode}
          agentMarker={agentMarker}
          destinationMarkerKind={destinationMarkerKind}
          radiusMeters={geofenceRadius}
          arrived={hasArrived}
          dimmed={phase === 'activity_ended'}
          savedLocations={savedLocationPins}
          onSavedLocationClick={handleSavedLocationClick}
          clockInPin={phase === 'idle' ? clockInPin : null}
          pinMode={pinMode}
          onMapPin={handleMapPin}
          onMapReady={handleMapReady}
          onRecenterWithoutPosition={handleShowMyLocation}
        />
      </div>

      <TrackingConnectionStatus className="absolute left-1/2 -translate-x-1/2 z-[16] pointer-events-none top-[calc(env(safe-area-inset-top,16px)+8px)]" />

      {(isLaunchingRide || isStarting || trackingStatus === 'connecting') && (
        <div className="absolute inset-x-0 top-1/2 z-[15] flex justify-center pointer-events-none px-6">
          <div className="bg-[#09232D]/90 text-white rounded-2xl px-5 py-4 shadow-xl flex items-center gap-3 max-w-sm w-full border border-white/10">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#75ADAF] border-t-transparent flex-shrink-0" />
            <div className="min-w-0">
              <p className="font-sans font-bold text-sm truncate">
                Starting your ride…
              </p>
              <p className="font-sans text-xs text-white/70 truncate">
                Connecting GPS tracking and task session
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Top overlay: location card + arrival banner */}
      {showMapChrome && !tripNavActive && (
        <div
          className={`relative z-10 flex flex-col w-full pt-[env(safe-area-inset-top,16px)] transition-all duration-300 ease-out ${
            isSheetCollapsed
              ? 'opacity-0 -translate-y-3 pointer-events-none'
              : 'opacity-100 translate-y-0 pointer-events-none'
          }`}
        >
          <div className="pointer-events-auto">
            <LocationCard
              destination={selectedDestination}
              customOrigin={customOrigin}
              onPickDestination={handleOpenDestSearch}
              onPickOrigin={handleOpenOriginSearch}
              onClearOrigin={handleClearOrigin}
            />
          </div>
          {hasArrived && phase === 'activity_started' && (
            <div className="mx-4 mt-2 bg-[#113948] border-l-4 border-[#75ADAF] rounded-xl p-3 shadow-lg flex items-center justify-center pointer-events-auto select-none">
              <span className="font-sans font-bold text-xs text-white text-center">
                You&apos;ve arrived at the destination!
              </span>
            </div>
          )}
        </div>
      )}

      {/* Saved-location controls (hidden during active navigation) */}
      {showMapChrome && phase !== 'activity_started' && !tripNavActive && (
        <div className="absolute right-4 bottom-[44%] z-20 flex flex-col gap-3 items-end pointer-events-none">
          {pinMode && (
            <div className="pointer-events-auto bg-[#09232D]/90 text-white text-xs font-semibold rounded-xl px-3 py-2 shadow-lg border border-white/10 max-w-[200px] text-right">
              Tap the map or long-press to drop a pin
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowBusinessPins((visible) => !visible)}
            className="pointer-events-auto w-12 h-12 rounded-full bg-white shadow-lg flex items-center justify-center active:scale-95 transition-transform border border-gray-100"
            aria-label={showBusinessPins ? 'Hide business pins' : 'Show business pins'}
            title={showBusinessPins ? 'Hide Pins' : 'Show Pins'}
          >
            {showBusinessPins ? (
              <EyeOff size={20} className="text-[#1D7293]" />
            ) : (
              <Eye size={20} className="text-[#1D7293]" />
            )}
          </button>
          <button
            type="button"
            onClick={handleShowMyLocation}
            disabled={locating}
            className="pointer-events-auto w-12 h-12 rounded-full bg-white shadow-lg flex items-center justify-center active:scale-95 transition-transform border border-gray-100 disabled:opacity-80"
            aria-label="Show my location"
            title="Show my location"
          >
            {locating ? (
              <Loader2 size={20} className="animate-spin text-[#1D7293]" />
            ) : (
              <LocateFixed size={20} className="text-[#1D7293]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => (pinMode ? handleTogglePinMode() : setSaveMenuOpen(true))}
            className={`pointer-events-auto w-14 h-14 rounded-full shadow-lg flex items-center justify-center active:scale-95 transition-all ${
              pinMode ? 'bg-[#FD6046] text-white rotate-45' : 'bg-[#1D7293] text-white'
            }`}
            aria-label={pinMode ? 'Cancel pin mode' : 'Save a place'}
            title={pinMode ? 'Cancel' : 'Save a place'}
          >
            <Plus size={26} />
          </button>
        </div>
      )}

      {/* After "Show my location": where you are, with "Save this spot". */}
      {showMapChrome && youChip && phase !== 'activity_started' && !selectedDestination && (
        <div className="absolute inset-x-4 top-[calc(env(safe-area-inset-top,16px)+150px)] z-20 flex justify-center pointer-events-none">
          <YouAreHereChip
            className="w-full max-w-md"
            latitude={youChip.lat}
            longitude={youChip.lng}
            address={youChip.address}
            onSave={() => {
              setPendingPin({ lat: youChip.lat, lng: youChip.lng, address: youChip.address });
              setYouChip(null);
            }}
            onClose={() => setYouChip(null)}
          />
        </div>
      )}

      <SavePlaceMenu open={saveMenuOpen} locating={locating} onChoose={handleSavePlaceChoice} onClose={() => setSaveMenuOpen(false)} />

      {pickOnMap && (
        <PlacePickerSheet
          title={pickOnMap.mode === 'save' ? 'Pick the place to save' : 'Choose your destination'}
          initial={{ latitude: pickOnMap.lat, longitude: pickOnMap.lng, address: null }}
          onClose={() => setPickOnMap(null)}
          onPick={(p) => {
            const mode = pickOnMap.mode;
            setPickOnMap(null);
            if (mode === 'save') {
              setPendingPin({ lat: p.latitude, lng: p.longitude, address: p.address });
            } else {
              handleSelectDestination({
                name: p.address?.split(',')[0] || 'Dropped pin',
                address: p.address ?? undefined,
                latitude: p.latitude,
                longitude: p.longitude,
              });
            }
          }}
        />
      )}

      {tripPreflightOpen && (
        <FieldTripPreflightSheet open onClose={() => setTripPreflightOpen(false)} onReady={handleTripPreflightReady} />
      )}

      {/* Destination search overlay */}
      {isDestSearchOpen && (
        <DestinationSearch
          searchQuery={searchQuery}
          onQueryChange={handleDestQueryChange}
          results={searchResults as RecentDestination[]}
          taskResults={taskDestOptions}
          onSelect={handleSelectDestination}
          onSelectSuggestion={handleDestSuggestionSelect}
          onChooseOnMap={() => {
            setIsDestSearchOpen(false);
            setSearchQuery('');
            setGeoDestResults([]);
            openPickOnMap('destination');
          }}
          onClose={() => {
            setIsDestSearchOpen(false);
            setSearchQuery('');
            setGeoDestResults([]);
          }}
          isResolving={isDestResolving}
        />
      )}

      {/* Origin search overlay */}
      {isOriginSearchOpen && (
        <OriginSearch
          query={originQuery}
          onQueryChange={handleOriginQueryChange}
          results={originGeoResults}
          destination={selectedDestination}
          onSelectSuggestion={handleSelectOrigin}
          onUseMyLocation={handleUseMyLocation}
          onClose={() => {
            setIsOriginSearchOpen(false);
            setOriginQuery('');
            setOriginGeoResults([]);
          }}
          isResolving={isOriginResolving}
        />
      )}

      {/* Trip toward a place: turn-by-turn view instead of the planner. */}
      {showMapChrome && tripNavActive && placeDestination && (
        <TripNavigationOverlay
          destinationName={placeDestination.name}
          maneuver={tripNav.maneuver}
          remaining={tripNav.remaining}
          speedKmh={lastPosition?.coords.speed != null && lastPosition.coords.speed >= 0 ? lastPosition.coords.speed * 3.6 : null}
          rerouting={tripNav.rerouting}
          ending={tripBusy || fieldTrip.local?.phase === 'ending'}
          onEnd={handleEndTrip}
          onOpenGoogleMaps={handleNavigatePlace}
        />
      )}

      {/* Bottom draggable sheet */}
      {showMapChrome && !tripNavActive && (
        <MapBottomSheetDynamic visible onSnapChange={handleSheetSnapChange}>
          {phase === 'activity_started' ? (
            <NavigationRideSheet
              destinationName={selectedDestination?.name ?? 'Destination'}
              etaMinutes={etaByMode[transportMode]}
              distanceRemainingM={distanceRemainingM}
              totalDistanceM={initialDistanceRemainingM ?? totalRouteDistanceM}
              trackingStatus={rideTrackingStatus}
              lastUpdatedAt={liveTask?.lastUpdatedAt ?? null}
              hasArrived={hasArrived}
              arrivedAt={liveTask?.arrivedAt ?? null}
              isOffline={!isOnline}
              queuedLocationCount={offlineStats.pendingLocations}
              onEnd={handleEndActivity}
              onOpenGoogleMaps={handleOpenGoogleMaps}
            />
          ) : (
            <>
              <RouteModesSheet
                transportMode={transportMode}
                onSelectMode={setTransportMode}
                routes={modeRoutes}
                hasDestination={selectedDestination != null}
                loading={isRouteLoading}
                onChooseDestination={handleOpenDestSearch}
                onCancel={handleCancelRoute}
                onOpenTasks={handleOpenTaskPicker}
                onShare={handleShareDestination}
                note={
                  placeDestination && customOrigin
                    ? 'Route from your chosen starting point. A trip records your real GPS path.'
                    : null
                }
              />
              {placeDestination ? (
                <div className="bg-[#F2F4F5] pt-3 pb-4">
                  <TripStartButtons
                    onTrip={onFieldTripNow}
                    busy={tripBusy || (fieldTrip.local?.phase === 'ending')}
                    onStartTrip={handleStartTrip}
                    onNavigate={handleNavigatePlace}
                    onEndTrip={handleEndTrip}
                  />
                </div>
              ) : selectedDestination ? (
              <div className="bg-[#F2F4F5] px-4 pt-3 pb-4 flex flex-col gap-3">
                <ActivityButton
                  phase={phase}
                  hasDestination={(selectedDestination?.taskId ?? 0) > 0}
                  isStarting={isStarting || isLaunchingRide}
                  taskStatus={selectedDestination?.taskStatus ?? selectedDestTask?.status}
                  onStart={handleStartActivity}
                />
                <GoogleMapsActivityButton
                  canStart={
                    (selectedDestination?.taskId ?? 0) > 0 &&
                    phase === 'destination_selected' &&
                    canStartTaskActivity(selectedDestination?.taskStatus ?? selectedDestTask?.status)
                  }
                  isStarting={isStarting || isLaunchingRide}
                  onProceed={() => void handleProceedWithGoogleMaps()}
                />
              </div>
              ) : null}
            </>
          )}
        </MapBottomSheetDynamic>
      )}

      {/* Saved location details */}
      {selectedSavedLocation && (
        <LocationDetailsSheet
          location={selectedSavedLocation}
          onClose={() => setSelectedSavedId(null)}
          onNavigate={(loc) => {
            setSelectedSavedId(null);
            handleSelectDestination({
              name: loc.name,
              address: loc.address ?? undefined,
              latitude: loc.latitude,
              longitude: loc.longitude,
            });
          }}
        />
      )}

      {/* Save location form */}
      {pendingPin && (
        <SaveLocationSheet
          visible
          latitude={pendingPin.lat}
          longitude={pendingPin.lng}
          initialAddress={pendingPin.address}
          searchFirst={pendingPin.focusSearch}
          isSubmitting={isSavingLocation}
          onClose={() => setPendingPin(null)}
          onSubmit={handleSubmitSavedLocation}
          onCoordinatesChange={(lat, lng, address) => {
            setPendingPin({ lat, lng, address });
          }}
        />
      )}

      {/* Complete requirements sheet */}
      {selectedDestination && selectedDestination.taskId > 0 && (
        <CompleteRequirementsSheet
          visible={phase === 'activity_ended'}
          taskId={selectedDestination.taskId}
          task={trackingTask ?? activeTask}
          hasArrived={hasArrived}
          onDone={handleTaskDone}
          onDismiss={() => {
            if (hasArrived) {
              setPhase('activity_started');
              // Only show Live when GPS is actually running / has a recent fix.
              if (isWatching || liveTask?.lastUpdatedAt) {
                setTrackingStatus('live');
              } else if (activeTaskId != null) {
                setTrackingStatus('connecting');
              } else if (trackingTaskId && companyId) {
                setTrackingStatus('connecting');
                startTracking(trackingTaskId, companyId, {
                  onArrived: () => setHasArrived(true),
                  onNearDestination: () => {
                    if (!nearAlertShownRef.current) {
                      nearAlertShownRef.current = true;
                      void notifyTrackingNearDestination(trackingTaskId);
                    }
                  },
                  onDistanceRemaining: (m) => setDistanceRemainingM(m),
                });
              } else {
                setTrackingStatus('idle');
              }
            } else {
              setPhase('destination_selected');
            }
          }}
        />
      )}

      {/* Location permission gate for the Start flow */}
      {permGate && (
        <div className="absolute inset-0 z-[99999] bg-[#0A1D25]/95 backdrop-blur-sm">
          <LocationPermissionGate
            mode={permGate}
            isBusy={isLaunchingRide || resumePermBusy}
            isResume={isFromTrackingScreen}
            onRequest={() => {
              if (isFromTrackingScreen && phase === 'activity_started') {
                void handleResumePermission();
              } else {
                void handleStartActivity(permGate === 'denied');
              }
            }}
            onDismiss={() => setPermGate(null)}
            fullScreen
          />
        </div>
      )}
    </div>
  );
}

export default function MapPage() {
  return (
    <ScreenErrorBoundary screenName="MapActivity">
      <Suspense fallback={
        <div className="flex flex-1 items-center justify-center min-h-screen bg-[#0A1D25]">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#75ADAF] border-t-transparent" />
        </div>
      }>
        <MapContent />
      </Suspense>
    </ScreenErrorBoundary>
  );
}
