'use client';

import React, { Suspense, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import {
  MapPin,
  Plus,
  Eye,
  EyeOff,
  Users,
  Navigation,
  Search,
  X,
  Route,
  CheckCircle2,
  Clock,
  ExternalLink,
  RefreshCw,
  Briefcase,
} from 'lucide-react';

import { ScreenErrorBoundary } from '@/components/shared/ScreenErrorBoundary';
import { useFieldTripStore } from '@/features/field-trip/store';
import { useAuth } from '@/features/auth';
import { getSafeAvatarSrc } from '@/lib/avatar';
import {
  useGeolocation,
  useFleetAgentLocations,
  useTrackingHealth,
  useTaskRoute,
  type FleetAgentLocation,
} from '@/manager/features/tracking';
import { useTaskListItems, taskHasMapLocation } from '@/manager/features/tasks';
import { useAttendanceMapSnapshots } from '@/manager/features/attendance';
import {
  useSavedLocations,
  useCreateSavedLocation,
  type SavedLocation,
  type CreateSavedLocationInput,
} from '@/manager/features/locations';
import { getSavedLocationType } from '@/lib/map/locationTypes';
import {
  suggestPlaces,
  retrievePlace,
  createSearchSessionToken,
  type PlaceSuggestion,
} from '@/lib/map/place-search';
import { reverseGeocode } from '@/lib/map/reverseGeocode';
import { resolveTaskDestinationCoords } from '@/lib/map/resolveTaskDestinationCoords';
import type { SavedLocationPin, FleetAgentPin } from '@/manager/features/tracking/components/MapboxMap';
import {
  MAP_SHEET_COLLAPSED_SNAP_INDEX,
  MAP_SHEET_EXPANDED_SNAP_INDEX,
} from '@/manager/features/tracking/components/MapBottomSheet';
import { TrackingConnectionStatus } from '@/manager/features/tracking/components/TrackingConnectionStatus';
import { toast } from '@/lib/toast';
import { showApiErrorToast } from '@/lib/api/errors';
import { LocateFixed, Loader2 } from 'lucide-react';
import type mapboxgl from 'mapbox-gl';
import { useLocateMe } from '@/features/map/useLocateMe';
import { flyToPoint, setAccuracyCircle } from '@/features/map/mapOverlays';
import { RouteModesSheet, TripStartButtons } from '@/features/map/RouteModesSheet';
import { TripNavigationOverlay } from '@/features/map/TripNavigationOverlay';
import { useTripNavigation } from '@/features/map/useTripNavigation';
import { useBottomNavVisibility } from '@/components/shared/BottomNavVisibility';
import { YouAreHereChip } from '@/features/map/YouAreHereChip';
import { SavePlaceMenu, type SavePlaceChoice } from '@/features/map/SavePlaceMenu';
import { TeamTripsPanel } from '@/manager/features/field-activity/components/TeamTripsPanel';
import { useModeRoutes } from '@/features/map/useModeRoutes';
import { shareDestination, type TransportMode } from '@/features/map/routePlanner';
import { useFieldTrip } from '@/features/field-trip/FieldTripProvider';
import { readBrowserPosition } from '@/features/field-trip/preflight';
import { FieldTripPreflightSheet } from '@/features/field-trip/components/FieldTripPreflightSheet';
import { PlacePickerSheet } from '@/features/field-trip/report/PlacePickerSheet';
import { tripReviewPath } from '@/features/field-trip/report/paths';
import { openGoogleMapsNavigation, resolveGoogleMapsTravelMode } from '@/lib/map/googleMapsNavigation';

const MapBottomSheetDynamic = dynamic(
  () => import('@/manager/features/tracking/components/MapBottomSheet').then((m) => m.MapBottomSheet),
  { ssr: false },
);

const MapboxMap = dynamic(() => import('@/manager/features/tracking/components/MapboxMap'), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 bg-[#0A1D25] flex items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#75ADAF] border-t-transparent" />
    </div>
  ),
});

const SaveLocationSheet = dynamic(
  () => import('@/manager/features/locations/components/SaveLocationSheet').then((m) => m.SaveLocationSheet),
  { ssr: false },
);

const LocationDetailsSheet = dynamic(
  () => import('@/manager/features/locations/components/LocationDetailsSheet').then((m) => m.LocationDetailsSheet),
  { ssr: false },
);

type FleetStatusFilter = 'all' | 'online' | 'en_route' | 'delayed' | 'offline';
type BottomSheetTab = 'agents' | 'tasks' | 'places';

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return 'No recent ping';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'Just now';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function normalizeAgentStatus(agent: FleetAgentLocation): 'online' | 'en_route' | 'delayed' | 'offline' {
  const raw = String(agent.status ?? '').toLowerCase();
  if (raw === 'en_route' || raw === 'tracking' || (agent.active_task_id && agent.is_online)) {
    return 'en_route';
  }
  if (raw === 'delayed' || raw === 'stale') {
    return 'delayed';
  }
  if (agent.is_online || raw === 'online' || raw === 'active') {
    return 'online';
  }
  return 'offline';
}

function MapContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const agentIdParam = searchParams.get('agentId');
  const taskIdParam = searchParams.get('taskId');
  const locationIdParam = searchParams.get('locationId');
  const clockInLatParam = searchParams.get('clockInLat');
  const clockInLngParam = searchParams.get('clockInLng');
  const clockInNameParam = searchParams.get('clockInName');

  const { lastPosition: managerGpsLocation, startWatching } = useGeolocation();

  // "Show my location" (turns device location on when needed).
  const { locate, busy: locating } = useLocateMe();
  const [located, setLocated] = useState<{ lng: number; lat: number; accuracy: number | null } | null>(null);
  const [youChip, setYouChip] = useState<{ lng: number; lat: number; address: string | null } | null>(null);
  const mapInstanceRef = useRef<mapboxgl.Map | null>(null);
  const handleMapReady = useCallback((map: mapboxgl.Map) => {
    mapInstanceRef.current = map;
  }, []);
  const getMap = useCallback(() => mapInstanceRef.current, []);
  // "+": save a place; full-screen pin picker.
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  const [pickOnMap, setPickOnMap] = useState<{ lat: number; lng: number } | null>(null);
  // Routes and a trip of the manager's own toward a place.
  const [transportMode, setTransportMode] = useState<TransportMode>('driving');
  const fieldTrip = useFieldTrip();
  const [tripPreflightOpen, setTripPreflightOpen] = useState(false);
  const [tripBusy, setTripBusy] = useState(false);
  // A team member's trip is drawn on the map (hide the route preview then).
  const [teamTripShown, setTeamTripShown] = useState(false);

  // Live Fleet Queries
  const {
    data: fleetAgents = [],
    isLoading: isFleetLoading,
    refetch: refetchFleet,
  } = useFleetAgentLocations();
  const { data: trackingHealth } = useTrackingHealth();
  const { data: allTasks = [] } = useTaskListItems();
  const { data: savedLocations = [] } = useSavedLocations();
  const createLocationMutation = useCreateSavedLocation();
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const { data: attendanceSnapshots = [] } = useAttendanceMapSnapshots(todayIso);

  // Layer visibility toggles
  const [showAgentLayer, setShowAgentLayer] = useState(true);
  const [showSavedPlaces, setShowSavedPlaces] = useState(true);
  const [showClockIns, setShowClockIns] = useState(false);

  // Filters & active selections
  const [statusFilter, setStatusFilter] = useState<FleetStatusFilter>('all');
  const [sheetTab, setSheetTab] = useState<BottomSheetTab>('agents');
  const [, setSheetSnapIndex] = useState<number>(MAP_SHEET_COLLAPSED_SNAP_INDEX);
  const [selectedAgentId, setSelectedAgentId] = useState<number | null>(
    agentIdParam ? Number(agentIdParam) : null,
  );
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(
    taskIdParam ? Number(taskIdParam) : null,
  );
  const [selectedSavedLocation, setSelectedSavedLocation] = useState<SavedLocation | null>(null);

  // Saved Location Pin Creation state
  const [isPinMode, setIsPinMode] = useState(false);
  const [pendingPinCoords, setPendingPinCoords] = useState<{
    latitude: number;
    longitude: number;
    address?: string;
    searchFirst?: boolean;
  } | null>(null);

  // Search bar state
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [placeSuggestions, setPlaceSuggestions] = useState<PlaceSuggestion[]>([]);
  const [isResolvingPlace, setIsResolvingPlace] = useState(false);
  const searchSessionRef = useRef<string>(createSearchSessionToken());

  // Custom inspected destination / route
  const [customDestination, setCustomDestination] = useState<{
    name: string;
    address?: string;
    latitude: number;
    longitude: number;
    radiusMeters?: number | null;
    kind: 'task' | 'place';
  } | null>(null);

  // Selected Task Route from backend
  const { data: selectedTaskRoute } = useTaskRoute(selectedTaskId);

  // Apply deep links when their destination changes or becomes available.
  const deepLinkedTask = taskIdParam ? allTasks.find((task) => Number(task.id) === Number(taskIdParam)) : undefined;
  const deepLinkedLocation = locationIdParam ? savedLocations.find((location) => location.id === Number(locationIdParam)) : undefined;
  const [previousAgentParam, setPreviousAgentParam] = useState<string | null>(null);
  const [previousTaskLink, setPreviousTaskLink] = useState<typeof deepLinkedTask>();
  const [previousLocationLink, setPreviousLocationLink] = useState<typeof deepLinkedLocation>();

  if (previousAgentParam !== agentIdParam) {
    setPreviousAgentParam(agentIdParam);
    const id = agentIdParam ? Number(agentIdParam) : NaN;
    if (Number.isFinite(id)) {
      setSelectedAgentId(id);
      setSheetTab('agents');
    }
  }
  if (previousTaskLink !== deepLinkedTask) {
    setPreviousTaskLink(deepLinkedTask);
    if (deepLinkedTask) {
      setSelectedTaskId(Number(deepLinkedTask.id));
      const coords = resolveTaskDestinationCoords(deepLinkedTask);
      if (coords) {
        setCustomDestination({
          name: deepLinkedTask.title,
          address: deepLinkedTask.location ?? undefined,
          latitude: coords.latitude,
          longitude: coords.longitude,
          radiusMeters: deepLinkedTask.proximityThreshold ?? 100,
          kind: 'task',
        });
      }
    }
  }
  if (previousLocationLink !== deepLinkedLocation) {
    setPreviousLocationLink(deepLinkedLocation);
    if (deepLinkedLocation) setSelectedSavedLocation(deepLinkedLocation);
  }

  // Selected Agent object
  const selectedAgent = useMemo(
    () => fleetAgents.find((a) => a.agent_id === selectedAgentId) ?? null,
    [fleetAgents, selectedAgentId],
  );

  // Filtered Fleet Agents
  const filteredAgents = useMemo(() => {
    return fleetAgents.filter((agent) => {
      const normStatus = normalizeAgentStatus(agent);
      if (statusFilter !== 'all' && normStatus !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = agent.name?.toLowerCase().includes(q);
        const matchTask = agent.active_task_title?.toLowerCase().includes(q);
        return Boolean(matchName || matchTask);
      }
      return true;
    });
  }, [fleetAgents, statusFilter, searchQuery]);

  // Fleet counts by status
  const fleetCounts = useMemo(() => {
    const counts = { all: fleetAgents.length, online: 0, en_route: 0, delayed: 0, offline: 0 };
    for (const a of fleetAgents) {
      const st = normalizeAgentStatus(a);
      counts[st] += 1;
    }
    return counts;
  }, [fleetAgents]);

  // Map pins for Fleet Agents
  const fleetAgentPins = useMemo<FleetAgentPin[]>(() => {
    if (!showAgentLayer) return [];
    return filteredAgents
      .filter(
        (a) =>
          typeof a.latitude === 'number' &&
          typeof a.longitude === 'number' &&
          Number.isFinite(a.latitude) &&
          Number.isFinite(a.longitude),
      )
      .map((a) => ({
        agentId: a.agent_id,
        name: a.name,
        avatarUrl: a.avatar_url,
        latitude: a.latitude as number,
        longitude: a.longitude as number,
        status: normalizeAgentStatus(a),
        selected: a.agent_id === selectedAgentId,
      }));
  }, [showAgentLayer, filteredAgents, selectedAgentId]);

  // Map pins for Saved Locations
  const savedLocationPins = useMemo<SavedLocationPin[]>(() => {
    if (!showSavedPlaces) return [];
    return savedLocations.map((loc) => {
      const meta = getSavedLocationType(loc.type);
      return {
        id: loc.id,
        name: loc.name,
        type: loc.type,
        latitude: loc.latitude,
        longitude: loc.longitude,
        color: meta.color,
        selected: selectedSavedLocation?.id === loc.id,
      };
    });
  }, [showSavedPlaces, savedLocations, selectedSavedLocation]);

  // Clock-in pin (either from URL param or from today's attendance snapshots when toggled)
  const activeClockInPin = useMemo(() => {
    if (clockInLatParam && clockInLngParam) {
      return {
        latitude: Number(clockInLatParam),
        longitude: Number(clockInLngParam),
        agentName: clockInNameParam || 'Agent Clock-In',
        isLate: false,
      };
    }
    if (showClockIns && attendanceSnapshots.length > 0) {
      const snap =
        (selectedAgentId
          ? attendanceSnapshots.find((s) => s.user_id === selectedAgentId)
          : attendanceSnapshots[0]) ?? attendanceSnapshots[0];
      if (snap && typeof snap.latitude === 'number' && typeof snap.longitude === 'number') {
        return {
          latitude: snap.latitude,
          longitude: snap.longitude,
          agentName: snap.user_name ?? snap.agent_name ?? 'Agent',
          avatarUrl: snap.avatar_url,
          isLate: snap.status === 'late',
        };
      }
    }
    return null;
  }, [clockInLatParam, clockInLngParam, clockInNameParam, showClockIns, attendanceSnapshots, selectedAgentId]);

  // Center position for MapboxMap (`agentPosition` prop centers camera when updated)
  // The manager's own field trip: shown when nothing else is selected.
  const onFieldTrip = useFieldTripStore((s) => s.local != null);
  const tripTrail = useFieldTripStore((s) => s.trail);
  const tripPosition = useFieldTripStore((s) => s.lastPosition);
  const { user: authUser } = useAuth();

  const focusedMapPosition = useMemo<[number, number] | null>(() => {
    if (
      selectedAgent &&
      typeof selectedAgent.longitude === 'number' &&
      typeof selectedAgent.latitude === 'number'
    ) {
      return [selectedAgent.longitude, selectedAgent.latitude];
    }
    if (activeClockInPin) {
      return [activeClockInPin.longitude, activeClockInPin.latitude];
    }
    if (selectedSavedLocation) {
      return [selectedSavedLocation.longitude, selectedSavedLocation.latitude];
    }
    // Right after "Show my location": stay on the manager (team positions
    // refresh every 20 s and would otherwise pull the camera away).
    if (youChip) {
      return [youChip.lng, youChip.lat];
    }
    if (onFieldTrip && tripPosition) {
      return tripPosition;
    }
    if (fleetAgentPins.length > 0) {
      return [fleetAgentPins[0].longitude, fleetAgentPins[0].latitude];
    }
    if (managerGpsLocation) {
      return [managerGpsLocation.coords.longitude, managerGpsLocation.coords.latitude];
    }
    return null;
  }, [selectedAgent, activeClockInPin, selectedSavedLocation, youChip, onFieldTrip, tripPosition, fleetAgentPins, managerGpsLocation]);

  // Route polyline for selected task or agent
  const traveledRouteCoords = useMemo<[number, number][]>(() => {
    if (!selectedTaskRoute?.points?.length) {
      // No task route selected: draw the manager's own field trip, if any.
      return !selectedAgent && onFieldTrip && tripTrail.length > 1 ? tripTrail : [];
    }
    return selectedTaskRoute.points
      .filter((p) => typeof p.longitude === 'number' && typeof p.latitude === 'number')
      .map((p) => [p.longitude, p.latitude] as [number, number]);
  }, [selectedTaskRoute, selectedAgent, onFieldTrip, tripTrail]);

  // Route preview: from the selected team member, else from the manager
  // (GPS / "show my location" / own trip), for car, two-wheeler and walking.
  const routeOrigin = useMemo<[number, number] | null>(() => {
    if (selectedAgent && typeof selectedAgent.longitude === 'number' && typeof selectedAgent.latitude === 'number') {
      return [selectedAgent.longitude, selectedAgent.latitude];
    }
    if (onFieldTrip && tripPosition) return tripPosition;
    if (managerGpsLocation) return [managerGpsLocation.coords.longitude, managerGpsLocation.coords.latitude];
    if (located) return [located.lng, located.lat];
    return null;
  }, [selectedAgent, onFieldTrip, tripPosition, managerGpsLocation, located]);
  const routeDestination = useMemo<[number, number] | null>(
    () => (customDestination ? [customDestination.longitude, customDestination.latitude] : null),
    [customDestination],
  );
  const { routes: modeRoutes, loading: routesLoading, lineFor } = useModeRoutes(routeOrigin, routeDestination);
  const plannedRouteCoords = teamTripShown ? [] : lineFor(transportMode);

  // Place Search autocomplete
  useEffect(() => {
    let cancelled = false;
    const q = searchQuery.trim();
    if (!isSearchOpen || q.length < 2) {
      const clear = setTimeout(() => setPlaceSuggestions([]), 0);
      return () => clearTimeout(clear);
    }
    const timer = setTimeout(async () => {
      try {
        const proximity: [number, number] | undefined = focusedMapPosition
          ? [focusedMapPosition[0], focusedMapPosition[1]]
          : undefined;
        const results = await suggestPlaces(q, {
          sessionToken: searchSessionRef.current,
          proximity,
        });
        if (!cancelled) setPlaceSuggestions(results);
      } catch {
        if (!cancelled) setPlaceSuggestions([]);
      }
    }, 260);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, isSearchOpen, focusedMapPosition]);

  const handleSelectPlaceSuggestion = useCallback(async (suggestion: PlaceSuggestion) => {
    setIsResolvingPlace(true);
    try {
      const resolved = await retrievePlace(suggestion);
      searchSessionRef.current = createSearchSessionToken();
      if (resolved) {
        setCustomDestination({
          name: resolved.name || suggestion.name,
          address: resolved.address || suggestion.placeFormatted,
          latitude: resolved.lat,
          longitude: resolved.lng,
          kind: 'place',
        });
        setIsSearchOpen(false);
      }
    } catch (err) {
      showApiErrorToast(err, 'Could not retrieve place coordinates.');
    } finally {
      setIsResolvingPlace(false);
    }
  }, []);

  const handleMapPinDrop = useCallback(async (lng: number, lat: number) => {
    setIsPinMode(false);
    setPendingPinCoords({ latitude: lat, longitude: lng });
    try {
      const addr = await reverseGeocode(lng, lat);
      if (addr) {
        setPendingPinCoords({ latitude: lat, longitude: lng, address: addr });
      }
    } catch {
      // keep coordinates even if reverse geocode fails
    }
  }, []);

  const handleSaveNewLocation = useCallback(
    async (input: CreateSavedLocationInput) => {
      try {
        await createLocationMutation.mutateAsync(input);
        setPendingPinCoords(null);
        toast.success('Organization location saved.');
      } catch (err) {
        showApiErrorToast(err, 'Failed to save location.');
      }
    },
    [createLocationMutation],
  );

  const tasksWithCoords = useMemo(
    () => allTasks.filter((t) => taskHasMapLocation(t)),
    [allTasks],
  );

  // ── Show my location / save a place ─────────────────────────────────────
  const findMe = useCallback(async () => {
    const pos = await locate();
    if (!pos) return null;
    setLocated({ lng: pos.longitude, lat: pos.latitude, accuracy: pos.accuracyMeters });
    void startWatching(() => {}).catch(() => {});
    return pos;
  }, [locate, startWatching]);

  const handleShowMyLocation = useCallback(() => {
    setIsPinMode(false);
    void (async () => {
      const pos = await findMe();
      if (!pos) return;
      // Focus on the manager, not a team member.
      setSelectedAgentId(null);
      setSelectedTaskId(null);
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

  const handleSavePlaceChoice = useCallback(
    (choice: SavePlaceChoice) => {
      setSaveMenuOpen(false);
      setSelectedSavedLocation(null);
      const c = mapInstanceRef.current?.getCenter();
      const lat = c?.lat ?? located?.lat ?? managerGpsLocation?.coords.latitude ?? 6.5244;
      const lng = c?.lng ?? located?.lng ?? managerGpsLocation?.coords.longitude ?? 3.3792;
      if (choice === 'pick') {
        setPickOnMap({ lat, lng });
        return;
      }
      if (choice === 'search') {
        setPendingPinCoords({ latitude: lat, longitude: lng, searchFirst: true });
        return;
      }
      void (async () => {
        const pos = await findMe();
        if (!pos) return;
        setPendingPinCoords({ latitude: pos.latitude, longitude: pos.longitude });
        const address = await reverseGeocode(pos.longitude, pos.latitude);
        if (address) setPendingPinCoords((p) => (p && p.latitude === pos.latitude ? { ...p, address } : p));
      })();
    },
    [findMe, located, managerGpsLocation],
  );

  // ── The manager's own trip toward a place ───────────────────────────────
  const ownPlaceDestination = customDestination && customDestination.kind === 'place' && !selectedAgent ? customDestination : null;

  const handleStartTrip = useCallback(() => {
    if (!ownPlaceDestination) return;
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
    setTripPreflightOpen(true);
  }, [ownPlaceDestination, fieldTrip.local, fieldTrip.reportDue, fieldTrip.reportPolicy, router]);

  const handleTripPreflightReady = useCallback(
    (position: { latitude: number; longitude: number; accuracyMeters: number | null; recordedAt: string } | null) => {
      setTripPreflightOpen(false);
      if (!ownPlaceDestination) return;
      setTripBusy(true);
      void fieldTrip
        .startTrip(position, {
          name: ownPlaceDestination.name,
          address: ownPlaceDestination.address ?? null,
          latitude: ownPlaceDestination.latitude,
          longitude: ownPlaceDestination.longitude,
        })
        .then((ok) => {
          if (ok) toast.success('Trip started', `Tracking your trip to ${ownPlaceDestination.name}.`);
        })
        .finally(() => setTripBusy(false));
    },
    [ownPlaceDestination, fieldTrip],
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
    if (!customDestination) return;
    try {
      openGoogleMapsNavigation({
        destination: { latitude: customDestination.latitude, longitude: customDestination.longitude },
        travelMode: resolveGoogleMapsTravelMode(transportMode),
        useDeviceLocationAsOrigin: true,
      });
    } catch {
      toast.error('Could not open Google Maps', 'Try again, or check that Google Maps is installed.');
    }
  }, [customDestination, transportMode]);

  const handleShareDestination = useCallback(() => {
    if (!customDestination) return;
    void shareDestination(customDestination, transportMode).then((result) => {
      if (result === 'copied') toast.success('Link copied', 'Directions to this place are on your clipboard.');
      else if (result === 'failed') toast.error('Could not share', 'Sharing is not available on this device.');
    });
  }, [customDestination, transportMode]);

  // Back on the map during a trip toward a place: show that place again.
  const tripDestination = fieldTrip.local?.destination ?? fieldTrip.serverTrip?.destination ?? null;
  useEffect(() => {
    if (!tripDestination || customDestination) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the trip's destination once
    setCustomDestination({
      name: tripDestination.name,
      address: tripDestination.address ?? undefined,
      latitude: tripDestination.latitude,
      longitude: tripDestination.longitude,
      kind: 'place',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripDestination?.latitude, tripDestination?.longitude]);

  // Own trip toward the place shown: Google Maps-style navigation view.
  const tripNavActive =
    fieldTrip.local != null &&
    !teamTripShown &&
    tripDestination != null &&
    ownPlaceDestination != null &&
    Math.abs(ownPlaceDestination.latitude - tripDestination.latitude) < 1e-5 &&
    Math.abs(ownPlaceDestination.longitude - tripDestination.longitude) < 1e-5;
  const navLng = managerGpsLocation?.coords.longitude ?? tripPosition?.[0] ?? null;
  const navLat = managerGpsLocation?.coords.latitude ?? tripPosition?.[1] ?? null;
  const navPosition = useMemo<[number, number] | null>(
    () => (navLng != null && navLat != null ? [navLng, navLat] : null),
    [navLng, navLat],
  );
  const tripNav = useTripNavigation({
    active: tripNavActive,
    position: tripNavActive ? navPosition : null,
    accuracyM: managerGpsLocation?.coords.accuracy ?? null,
    destination: tripNavActive && ownPlaceDestination ? [ownPlaceDestination.longitude, ownPlaceDestination.latitude] : null,
    mode: transportMode,
  });
  const { hide: hideBottomNav, show: showBottomNav } = useBottomNavVisibility();
  useEffect(() => {
    if (!tripNavActive) return;
    hideBottomNav();
    void startWatching(() => {}).catch(() => {});
    return () => showBottomNav();
  }, [tripNavActive, hideBottomNav, showBottomNav, startWatching]);

  return (
    <div className="relative w-full h-dvh overflow-hidden bg-[#0A1D25] select-none font-sans">
      {/* Mapbox Canvas */}
      <MapboxMap
        agentPosition={tripNavActive ? navPosition : focusedMapPosition}
        destinationPosition={
          customDestination ? [customDestination.longitude, customDestination.latitude] : null
        }
        traveledCoords={traveledRouteCoords}
        remainingRouteCoords={tripNavActive && tripNav.remainingCoords ? tripNav.remainingCoords : plannedRouteCoords}
        agentMarker={
          tripNavActive
            ? {
                displayName: authUser?.name ?? 'You',
                avatarUrl: getSafeAvatarSrc(authUser?.avatar_url ?? null),
                headingDegrees: managerGpsLocation?.coords.heading ?? null,
                speedMps: managerGpsLocation?.coords.speed ?? null,
              }
            : // Own field trip: show "you" (avatar) at the live position.
              onFieldTrip && !selectedAgent && !activeClockInPin && !selectedSavedLocation && tripPosition
              ? { displayName: authUser?.name ?? 'You', avatarUrl: getSafeAvatarSrc(authUser?.avatar_url ?? null) }
              : undefined
        }
        mode={tripNavActive ? 'navigation' : 'preview'}
        destinationMarkerKind={customDestination?.kind ?? 'place'}
        radiusMeters={customDestination?.radiusMeters ?? null}
        arrived={false}
        fleetAgents={fleetAgentPins}
        onFleetAgentClick={(agentId) => {
          setSelectedAgentId(agentId);
          const agent = fleetAgents.find((a) => a.agent_id === agentId);
          if (agent?.active_task_id) {
            setSelectedTaskId(agent.active_task_id);
          }
          setSheetTab('agents');
        }}
        savedLocations={savedLocationPins}
        onSavedLocationClick={(locId) => {
          const found = savedLocations.find((l) => l.id === locId) ?? null;
          setSelectedSavedLocation(found);
        }}
        clockInPin={activeClockInPin}
        pinMode={isPinMode}
        onMapPin={handleMapPinDrop}
        onMapReady={handleMapReady}
        onRecenterWithoutPosition={handleShowMyLocation}
      />

      {/* Right side: show my location + save a place */}
      <div className={`absolute right-4 bottom-[46%] z-20 flex flex-col items-end gap-3 pointer-events-none ${tripNavActive ? 'hidden' : ''}`}>
        <button
          type="button"
          onClick={handleShowMyLocation}
          disabled={locating}
          className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full border border-gray-100 bg-white shadow-lg active:scale-95 disabled:opacity-80"
          aria-label="Show my location"
          title="Show my location"
        >
          {locating ? <Loader2 size={20} className="animate-spin text-[#1D7293]" /> : <LocateFixed size={20} className="text-[#1D7293]" />}
        </button>
        <button
          type="button"
          onClick={() => setSaveMenuOpen(true)}
          className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#1D7293] text-white shadow-lg active:scale-95"
          aria-label="Save a place"
          title="Save a place"
        >
          <Plus size={26} />
        </button>
      </div>

      {youChip && !selectedAgent && !tripNavActive && (
        <div className="absolute inset-x-4 top-[180px] z-20 flex justify-center pointer-events-none">
          <YouAreHereChip
            className="w-full max-w-md"
            latitude={youChip.lat}
            longitude={youChip.lng}
            address={youChip.address}
            onSave={() => {
              setPendingPinCoords({ latitude: youChip.lat, longitude: youChip.lng, address: youChip.address ?? undefined });
              setYouChip(null);
            }}
            onClose={() => setYouChip(null)}
          />
        </div>
      )}

      <SavePlaceMenu open={saveMenuOpen} locating={locating} onChoose={handleSavePlaceChoice} onClose={() => setSaveMenuOpen(false)} />

      {pickOnMap && (
        <PlacePickerSheet
          title="Pick the place to save"
          initial={{ latitude: pickOnMap.lat, longitude: pickOnMap.lng, address: null }}
          onClose={() => setPickOnMap(null)}
          onPick={(p) => {
            setPickOnMap(null);
            setPendingPinCoords({ latitude: p.latitude, longitude: p.longitude, address: p.address ?? undefined });
          }}
        />
      )}

      {tripPreflightOpen && (
        <FieldTripPreflightSheet open onClose={() => setTripPreflightOpen(false)} onReady={handleTripPreflightReady} />
      )}

      {/* Top Command Overlay */}
      <div className={`absolute top-0 left-0 right-0 z-20 pt-3 px-4 pointer-events-none flex flex-col gap-2.5 ${tripNavActive ? 'hidden' : ''}`}>
        {/* Connection / Live Relay Status */}
        <TrackingConnectionStatus className="pointer-events-auto self-center" />

        {/* Fleet Search & Command Bar */}
        <div className="pointer-events-auto bg-[#0A1D25]/95 backdrop-blur-md border border-white/10 rounded-2xl p-3 shadow-2xl">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1D7293]/30 border border-[#75ADAF]/30 flex items-center justify-center flex-shrink-0">
              <Users className="w-4 h-4 text-[#75ADAF]" />
            </div>
            <button
              type="button"
              onClick={() => setIsSearchOpen(true)}
              className="flex-1 text-left min-w-0"
            >
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-white truncate">
                  {selectedAgent
                    ? `Tracking: ${selectedAgent.name}`
                    : customDestination
                      ? customDestination.name
                      : 'Search agents, tasks, or places…'}
                </span>
              </div>
              <p className="text-[10px] text-white/60 truncate">
                {fleetCounts.online + fleetCounts.en_route} active in field ·{' '}
                {tasksWithCoords.length} mapped tasks
                {trackingHealth?.status ? ` · Relay ${trackingHealth.status}` : ''}
              </p>
            </button>

            {(selectedAgentId || customDestination) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedAgentId(null);
                  setSelectedTaskId(null);
                  setCustomDestination(null);
                }}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/70"
                title="Clear selection"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => refetchFleet()}
              className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-white/80 active:scale-95 transition-all"
              title="Refresh Fleet Positions"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isFleetLoading ? 'animate-spin text-[#75ADAF]' : ''}`} />
            </button>
          </div>

          {/* Layer Toggles Row */}
          <div className="flex items-center gap-1.5 mt-2.5 pt-2.5 border-t border-white/10 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setShowAgentLayer((v) => !v)}
              className={`px-2.5 py-1 rounded-full text-[10px] font-semibold flex items-center gap-1 border transition-all whitespace-nowrap ${
                showAgentLayer
                  ? 'bg-[#10B981]/20 border-[#10B981]/50 text-[#10B981]'
                  : 'bg-white/5 border-white/10 text-white/50'
              }`}
            >
              <Users className="w-3 h-3" />
              Agents ({fleetAgentPins.length})
            </button>

            <button
              type="button"
              onClick={() => setShowSavedPlaces((v) => !v)}
              className={`px-2.5 py-1 rounded-full text-[10px] font-semibold flex items-center gap-1 border transition-all whitespace-nowrap ${
                showSavedPlaces
                  ? 'bg-[#75ADAF]/20 border-[#75ADAF]/50 text-[#75ADAF]'
                  : 'bg-white/5 border-white/10 text-white/50'
              }`}
            >
              {showSavedPlaces ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              Places ({savedLocations.length})
            </button>

            <button
              type="button"
              onClick={() => setShowClockIns((v) => !v)}
              className={`px-2.5 py-1 rounded-full text-[10px] font-semibold flex items-center gap-1 border transition-all whitespace-nowrap ${
                showClockIns
                  ? 'bg-[#F59E0B]/20 border-[#F59E0B]/50 text-[#F59E0B]'
                  : 'bg-white/5 border-white/10 text-white/50'
              }`}
            >
              <Clock className="w-3 h-3" />
              Clock-Ins ({attendanceSnapshots.length})
            </button>

            <button
              type="button"
              onClick={() => {
                if (isPinMode) setIsPinMode(false);
                else setSaveMenuOpen(true);
              }}
              className={`ml-auto px-2.5 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 border transition-all whitespace-nowrap ${
                isPinMode
                  ? 'bg-[#FD6046] border-[#FD6046] text-white'
                  : 'bg-white/10 border-white/15 text-white'
              }`}
            >
              <Plus className="w-3 h-3" />
              {isPinMode ? 'Tap Map…' : 'Pin Place'}
            </button>
          </div>
        </div>
      </div>

      {/* Search Modal */}
      {isSearchOpen && (
        <div className="fixed inset-0 z-[10000] bg-[#051014]/80 backdrop-blur-sm p-4 flex flex-col">
          <div className="bg-[#0B1E26] border border-white/10 rounded-2xl p-3.5 shadow-2xl">
            <div className="flex items-center gap-2.5">
              <Search className="w-4 h-4 text-[#75ADAF]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search field agent, task title, or street address…"
                autoFocus
                className="flex-1 bg-transparent text-white text-sm font-medium focus:outline-none placeholder-white/40"
              />
              {isResolvingPlace ? (
                <div className="w-4 h-4 rounded-full border-2 border-[#75ADAF] border-t-transparent animate-spin" />
              ) : (
                <button
                  type="button"
                  onClick={() => setIsSearchOpen(false)}
                  className="text-white/60 hover:text-white p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="mt-3 bg-[#0B1E26] border border-white/10 rounded-2xl overflow-y-auto max-h-[70vh] divide-y divide-white/5">
            {/* Matching Fleet Agents */}
            {filteredAgents.length > 0 && (
              <div className="p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#75ADAF] mb-2">
                  Field Agents ({filteredAgents.length})
                </p>
                <div className="space-y-1.5">
                  {filteredAgents.slice(0, 6).map((agent) => (
                    <button
                      key={agent.agent_id}
                      type="button"
                      onClick={() => {
                        setSelectedAgentId(agent.agent_id);
                        setIsSearchOpen(false);
                      }}
                      className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-white/5 text-left transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-[#1D7293] text-white text-xs font-bold flex items-center justify-center flex-shrink-0">
                          {agent.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{agent.name}</p>
                          <p className="text-[10px] text-white/50 truncate">
                            {agent.active_task_title || formatRelativeTime(agent.last_seen_at)}
                          </p>
                        </div>
                      </div>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/10 text-white/80 capitalize">
                        {normalizeAgentStatus(agent).replace('_', ' ')}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Mapbox Place Suggestions */}
            {placeSuggestions.length > 0 && (
              <div className="p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#75ADAF] mb-2">
                  Map Places
                </p>
                <div className="space-y-1.5">
                  {placeSuggestions.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectPlaceSuggestion(item)}
                      className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/5 text-left"
                    >
                      <MapPin className="w-4 h-4 text-[#FD6046] flex-shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white truncate">{item.name}</p>
                        {item.placeFormatted && (
                          <p className="text-[10px] text-white/50 truncate">{item.placeFormatted}</p>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Own trip toward a place: turn-by-turn view. */}
      {tripNavActive && ownPlaceDestination && (
        <TripNavigationOverlay
          destinationName={ownPlaceDestination.name}
          maneuver={tripNav.maneuver}
          remaining={tripNav.remaining}
          speedKmh={managerGpsLocation?.coords.speed != null && managerGpsLocation.coords.speed >= 0 ? managerGpsLocation.coords.speed * 3.6 : null}
          rerouting={tripNav.rerouting}
          ending={tripBusy || fieldTrip.local?.phase === 'ending'}
          onEnd={handleEndTrip}
          onOpenGoogleMaps={handleNavigatePlace}
        />
      )}

      {/* Fleet Command Bottom Sheet */}
      <MapBottomSheetDynamic
        visible={!tripNavActive}
        onSnapChange={setSheetSnapIndex}
      >
        <div className="px-4 pb-24 pt-1 text-[#09232D] font-sans">
          {/* Route to the chosen place: time + distance per mode, own trip toward it */}
          {customDestination && !teamTripShown && (
            <div className="-mx-4 mb-3 border-b border-gray-100 pb-3">
              <p className="px-5 pb-1 text-xs font-semibold text-gray-500 truncate">
                {selectedAgent ? `${selectedAgent.name} → ` : 'You → '}
                <span className="text-[#09232D]">{customDestination.name}</span>
              </p>
              <RouteModesSheet
                transportMode={transportMode}
                onSelectMode={setTransportMode}
                routes={modeRoutes}
                hasDestination
                loading={routesLoading}
                onChooseDestination={() => setIsSearchOpen(true)}
                onShare={handleShareDestination}
                onCancel={() => setCustomDestination(null)}
                note={routeOrigin ? null : 'Tap "Show my location" to route from where you are.'}
              />
              {ownPlaceDestination && (
                <TripStartButtons
                  onTrip={fieldTrip.local != null}
                  busy={tripBusy || fieldTrip.local?.phase === 'ending'}
                  onStartTrip={handleStartTrip}
                  onNavigate={handleNavigatePlace}
                  onEndTrip={handleEndTrip}
                />
              )}
            </div>
          )}

          {/* Selected Agent Live Telemetry Card */}
          {selectedAgent && (
            <div className="mb-3 p-3.5 rounded-2xl bg-[#0A1D25] text-white border border-white/10 shadow-lg">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-[#1D7293] border-2 border-[#75ADAF] flex items-center justify-center font-bold text-sm flex-shrink-0">
                    {selectedAgent.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h4 className="font-bold text-sm text-white truncate">{selectedAgent.name}</h4>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#10B981]/20 text-[#10B981]">
                        {normalizeAgentStatus(selectedAgent).replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-white/60 truncate">
                      Last ping: {formatRelativeTime(selectedAgent.last_seen_at)}
                      {typeof selectedAgent.speed_mps === 'number' && selectedAgent.speed_mps > 0
                        ? ` · ${(selectedAgent.speed_mps * 3.6).toFixed(1)} km/h`
                        : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedAgentId(null)}
                  className="text-white/50 hover:text-white p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {selectedAgent.active_task_title && (
                <div className="mt-2.5 px-3 py-2 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[9px] uppercase tracking-wider text-[#75ADAF] font-bold block">
                      Active Task
                    </span>
                    <p className="text-xs font-semibold text-white truncate">
                      {selectedAgent.active_task_title}
                    </p>
                  </div>
                  {selectedAgent.active_task_id && (
                    <button
                      type="button"
                      onClick={() => router.push(`/manager/task/${selectedAgent.active_task_id}`)}
                      className="px-2.5 py-1 rounded-lg bg-[#FD6046] text-white text-[10px] font-bold flex items-center gap-1 flex-shrink-0"
                    >
                      Inspect <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 mt-3">
                <button
                  type="button"
                  onClick={() =>
                    router.push(`/manager/field-activity/journeys?userId=${selectedAgent.agent_id}`)
                  }
                  className="py-2 px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-[11px] font-semibold flex items-center justify-center gap-1"
                >
                  <Route className="w-3.5 h-3.5 text-[#75ADAF]" />
                  Journeys
                </button>
                <button
                  type="button"
                  onClick={() =>
                    router.push(`/manager/tasks?assigneeId=${selectedAgent.agent_id}`)
                  }
                  className="py-2 px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-[11px] font-semibold flex items-center justify-center gap-1"
                >
                  <Briefcase className="w-3.5 h-3.5 text-[#75ADAF]" />
                  Tasks
                </button>
                <button
                  type="button"
                  onClick={() =>
                    router.push(`/manager/workforce?userId=${selectedAgent.agent_id}`)
                  }
                  className="py-2 px-2.5 rounded-xl bg-[#1D7293] hover:bg-[#1D7293]/90 text-white text-[11px] font-semibold flex items-center justify-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Attendance
                </button>
              </div>

              {/* Their active and recent trips, drawn on this map */}
              <TeamTripsPanel key={selectedAgent.agent_id} agentId={selectedAgent.agent_id} getMap={getMap} onShowingChange={setTeamTripShown} />
            </div>
          )}

          {/* Mode Tabs: Field Fleet | Active Tasks | Org Places */}
          <div className="flex items-center gap-1.5 bg-gray-100 p-1 rounded-xl mb-3">
            <button
              type="button"
              onClick={() => {
                setSheetTab('agents');
                setSheetSnapIndex(MAP_SHEET_EXPANDED_SNAP_INDEX);
              }}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                sheetTab === 'agents'
                  ? 'bg-[#0A1D25] text-white shadow-sm'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              Fleet ({fleetAgents.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSheetTab('tasks');
                setSheetSnapIndex(MAP_SHEET_EXPANDED_SNAP_INDEX);
              }}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                sheetTab === 'tasks'
                  ? 'bg-[#0A1D25] text-white shadow-sm'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              Mapped Tasks ({tasksWithCoords.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSheetTab('places');
                setSheetSnapIndex(MAP_SHEET_EXPANDED_SNAP_INDEX);
              }}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                sheetTab === 'places'
                  ? 'bg-[#0A1D25] text-white shadow-sm'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              Places ({savedLocations.length})
            </button>
          </div>

          {/* TAB 1: FLEET AGENTS */}
          {sheetTab === 'agents' && (
            <div>
              {/* Status filter pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2 mb-2">
                {(
                  [
                    { id: 'all', label: `All (${fleetCounts.all})` },
                    { id: 'en_route', label: `En Route (${fleetCounts.en_route})` },
                    { id: 'online', label: `Online (${fleetCounts.online})` },
                    { id: 'delayed', label: `Delayed (${fleetCounts.delayed})` },
                    { id: 'offline', label: `Offline (${fleetCounts.offline})` },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setStatusFilter(pill.id)}
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-all ${
                      statusFilter === pill.id
                        ? 'bg-[#1D7293] text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              {filteredAgents.length === 0 ? (
                <div className="py-8 text-center text-xs text-gray-400">
                  No field agents match this status filter.
                </div>
              ) : (
                <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
                  {filteredAgents.map((agent) => {
                    const st = normalizeAgentStatus(agent);
                    const hasCoords =
                      typeof agent.latitude === 'number' && typeof agent.longitude === 'number';
                    return (
                      <div
                        key={agent.agent_id}
                        onClick={() => {
                          setSelectedAgentId(agent.agent_id);
                          if (!hasCoords) {
                            toast.info(`${agent.name} has not reported GPS coordinates yet.`);
                          }
                        }}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition-all ${
                          selectedAgentId === agent.agent_id
                            ? 'bg-[#0A1D25]/5 border-[#1D7293]'
                            : 'bg-white border-gray-100 hover:border-gray-200'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative w-9 h-9 rounded-full bg-[#0A1D25] text-white flex items-center justify-center font-bold text-xs flex-shrink-0">
                            {agent.name.slice(0, 2).toUpperCase()}
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${
                                st === 'online'
                                  ? 'bg-emerald-500'
                                  : st === 'en_route'
                                    ? 'bg-sky-500'
                                    : st === 'delayed'
                                      ? 'bg-amber-500'
                                      : 'bg-slate-400'
                              }`}
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#09232D] truncate">
                              {agent.name}
                            </p>
                            <p className="text-[11px] text-gray-500 truncate">
                              {agent.active_task_title
                                ? `Task: ${agent.active_task_title}`
                                : formatRelativeTime(agent.last_seen_at)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                          {hasCoords && (
                            <span className="w-7 h-7 rounded-full bg-[#1D7293]/10 text-[#1D7293] flex items-center justify-center">
                              <Navigation className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: MAPPED TASKS */}
          {sheetTab === 'tasks' && (
            <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
              {tasksWithCoords.length === 0 ? (
                <div className="py-8 text-center text-xs text-gray-400">
                  No tasks with geofence coordinates found.
                </div>
              ) : (
                tasksWithCoords.map((task) => {
                  const coords = resolveTaskDestinationCoords(task);
                  return (
                    <div
                      key={task.id}
                      onClick={() => {
                        setSelectedTaskId(Number(task.id));
                        if (coords) {
                          setCustomDestination({
                            name: task.title,
                            address: task.location ?? undefined,
                            latitude: coords.latitude,
                            longitude: coords.longitude,
                            radiusMeters: task.proximityThreshold ?? 100,
                            kind: 'task',
                          });
                        }
                      }}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition-all ${
                        selectedTaskId === Number(task.id)
                          ? 'bg-[#0A1D25]/5 border-[#1D7293]'
                          : 'bg-white border-gray-100 hover:border-gray-200'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-[#09232D] truncate">{task.title}</p>
                        <p className="text-[11px] text-gray-500 truncate">
                          {task.assigneeName ? `${task.assigneeName} · ` : ''}
                          {task.location || 'Pinned coordinates'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          router.push(`/manager/task/${task.id}`);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#0A1D25] text-white text-[10px] font-bold flex-shrink-0"
                      >
                        Inspect
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 3: SAVED COMPANY LOCATIONS */}
          {sheetTab === 'places' && (
            <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
              {savedLocations.length === 0 ? (
                <div className="py-8 text-center text-xs text-gray-400">
                  No saved company locations yet. Tap &ldquo;Pin Place&rdquo; above to add one.
                </div>
              ) : (
                savedLocations.map((loc) => (
                  <div
                    key={loc.id}
                    onClick={() => setSelectedSavedLocation(loc)}
                    className="p-3 rounded-xl border border-gray-100 bg-white hover:border-gray-200 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <MapPin className="w-4 h-4 text-[#1D7293] flex-shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#09232D] truncate">{loc.name}</p>
                        <p className="text-[11px] text-gray-500 truncate">
                          {loc.address || `${loc.latitude.toFixed(4)}, ${loc.longitude.toFixed(4)}`}
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                      {loc.type || 'site'}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </MapBottomSheetDynamic>

      {/* Save New Organization Location Sheet */}
      <SaveLocationSheet
        visible={Boolean(pendingPinCoords)}
        latitude={pendingPinCoords?.latitude ?? 0}
        longitude={pendingPinCoords?.longitude ?? 0}
        initialAddress={pendingPinCoords?.address}
        searchFirst={pendingPinCoords?.searchFirst}
        isSubmitting={createLocationMutation.isPending}
        onClose={() => setPendingPinCoords(null)}
        onSubmit={handleSaveNewLocation}
      />

      {/* Saved Location Details Sheet */}
      <LocationDetailsSheet
        location={selectedSavedLocation}
        onClose={() => setSelectedSavedLocation(null)}
        onNavigate={(loc) => {
          setCustomDestination({
            name: loc.name,
            address: loc.address ?? undefined,
            latitude: loc.latitude,
            longitude: loc.longitude,
            kind: 'place',
          });
          setSelectedSavedLocation(null);
        }}
      />
    </div>
  );
}

export default function ManagerMapPage() {
  return (
    <ScreenErrorBoundary screenName="Fleet Command Map">
      <Suspense
        fallback={
          <div className="w-full h-dvh bg-[#0A1D25] flex items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#75ADAF] border-t-transparent" />
          </div>
        }
      >
        <MapContent />
      </Suspense>
    </ScreenErrorBoundary>
  );
}
