'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { ScreenErrorBoundary } from '@/components/shared/ScreenErrorBoundary';
import { useAuth, useLogoutMutation, useAuthNavigation, useAgentIdentity } from '@/features/auth';
import { useTaskListItems, useTaskNavigation } from '@/features/tasks';
import { useCrmNavigation, useAgentUploadsOverview } from '@/features/crm';
import { AttendanceCard } from '@/features/attendance';
import { FieldTripCard, useEndTripBeforeLogout } from '@/features/field-trip';
import { FieldActivitySummaryCard } from '@/features/field-activity/components/FieldActivitySummaryCard';
import {
  PendingReviewSoftBanner,
  PileInboxBadge,
} from '@/features/field-activity/components/PileInbox';
import { useUnreadCount } from '@/features/notifications/queries';
import { MeetingWidget } from '@/features/meetings/components/MeetingWidget';
import { useMeetingList } from '@/features/meetings/queries';
import { getRecentDestinations, saveRecentDestination, fetchRecentDestinations, rememberRecentDestination, type RecentDestination } from '@/lib/map/recentDestinations';
import {
  createSearchSessionToken,
  retrievePlace,
  suggestPlaces,
} from '@/lib/map/place-search';
import { placeAttributionLabel, type PlaceSourceRef } from '@/lib/map/place-attribution';
import { getCachedSearchProximity, warmSearchProximity } from '@/lib/map/search-proximity';
import { useGeolocation } from '@/features/tracking';
import { toast } from '@/lib/toast';

const AddLeadModal = dynamic(
  () => import('@/features/crm/components/AddLeadModal').then((m) => m.AddLeadModal),
  { ssr: false },
);
const CreateMeetingModal = dynamic(
  () => import('@/features/meetings/components/CreateMeetingModal').then((m) => m.CreateMeetingModal),
  { ssr: false },
);
const ViewMeetingsModal = dynamic(
  () => import('@/features/meetings/components/ViewMeetingsModal').then((m) => m.ViewMeetingsModal),
  { ssr: false },
);
const DayReviewSheet = dynamic(
  () => import('@/features/field-activity/components/DayReviewSheet').then((m) => m.DayReviewSheet),
  { ssr: false },
);
const PileInboxSheet = dynamic(
  () => import('@/features/field-activity/components/PileInbox').then((m) => m.PileInboxSheet),
  { ssr: false },
);
const NotificationPanel = dynamic(
  () => import('@/features/notifications/components/NotificationPanel').then((m) => m.NotificationPanel),
  { ssr: false },
);
import { useNotificationDrawerState } from '@/features/notifications';

export default function AgentDashboardPage() {
  const router = useRouter();
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [isSearching, setIsSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const { isOpen: isNotificationOpen, openDrawer: openNotifications, closeDrawer: closeNotifications } = useNotificationDrawerState();
  const [locationQuery, setLocationQuery] = useState('');
  const [locationResults, setLocationResults] = useState<
    Array<{
      suggestionId: string;
      provider: string;
      name: string;
      address: string;
      sessionToken: string;
      sources?: PlaceSourceRef[];
      attributionVisible?: boolean;
      latitude?: number | null;
      longitude?: number | null;
    }>
  >([]);
  const [isSearchingPlaces, setIsSearchingPlaces] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [isAddLeadOpen, setIsAddLeadOpen] = useState(false);
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);
  const [isMeetingModalOpen, setIsMeetingModalOpen] = useState(false);
  const [meetingModalDate, setMeetingModalDate] = useState<Date | undefined>(undefined);
  const [isViewMeetingsOpen, setIsViewMeetingsOpen] = useState(false);
  const [recentLocations, setRecentLocations] = useState<RecentDestination[]>([]);
  const [attendanceHighlighted, setAttendanceHighlighted] = useState(false);
  const attendanceSectionRef = useRef<HTMLDivElement>(null);

  const focusAttendanceSection = useCallback(() => {
    setAttendanceHighlighted(true);
    attendanceSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => setAttendanceHighlighted(false), 2200);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (new URLSearchParams(window.location.search).get('section') === 'attendance') {
      const timer = window.setTimeout(focusAttendanceSection, 150);
      return () => window.clearTimeout(timer);
    }
  }, [focusAttendanceSection]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onNotificationNavigate = (event: Event) => {
      const detail = (event as CustomEvent<{ target?: string }>).detail;
      if (detail?.target?.includes('section=attendance')) {
        focusAttendanceSection();
      }
    };
    window.addEventListener('f23:notification-navigate', onNotificationNavigate);
    return () => window.removeEventListener('f23:notification-navigate', onNotificationNavigate);
  }, [focusAttendanceSection]);

  // Swipable panel states
  const COLLAPSED_Y = 100;
  const [panelState, setPanelState] = useState<'expanded' | 'collapsed'>('collapsed');
  const [translateY, setTranslateY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartY = useRef(0);
  const dragDistance = useRef(0);
  const currentTranslateY = useRef(0);
  const calendarScrollRef = useRef<HTMLDivElement>(null);

  // No location prompt on the dashboard: location is requested when it is
  // actually needed (Start Field Trip pre-flight, task tracking, the map).

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    setIsDragging(true);
    dragStartY.current = e.clientY;
    dragDistance.current = 0;
    currentTranslateY.current = panelState === 'collapsed' ? COLLAPSED_Y : 0;
    setTranslateY(currentTranslateY.current);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    const deltaY = e.clientY - dragStartY.current;
    dragDistance.current = Math.abs(deltaY);
    let nextY = currentTranslateY.current + deltaY;
    if (nextY < 0) {
      nextY = nextY * 0.2;
    } else if (nextY > COLLAPSED_Y) {
      nextY = COLLAPSED_Y + (nextY - COLLAPSED_Y) * 0.2;
    }
    setTranslateY(nextY);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDragging) return;
    setIsDragging(false);
    e.currentTarget.releasePointerCapture(e.pointerId);

    if (dragDistance.current < 5) {
      setPanelState((prev) => (prev === 'expanded' ? 'collapsed' : 'expanded'));
      return;
    }

    const deltaY = e.clientY - dragStartY.current;
    const threshold = COLLAPSED_Y / 2;

    if (panelState === 'expanded') {
      if (deltaY > 30 || translateY > threshold) {
        setPanelState('collapsed');
      } else {
        setPanelState('expanded');
      }
    } else {
      if (deltaY < -30 || translateY < threshold) {
        setPanelState('expanded');
      } else {
        setPanelState('collapsed');
      }
    }
  };

  const openMeetingModal = useCallback((date?: Date) => {
    setMeetingModalDate(date ?? selectedDate);
    setIsMeetingModalOpen(true);
  }, [selectedDate]);

  const { logout } = useAuth();
  const { mutate: logoutMutate, isPending: isLoggingOut } = useLogoutMutation();
  const { goToProfile } = useAuthNavigation();
  const { firstName, avatarSrc, userRole, profile } = useAgentIdentity();

  const { data: tasks = [], isLoading: isLoadingTasks } = useTaskListItems();
  const { data: meetingsData } = useMeetingList({ per_page: 100 });
  const { goToTasksList, goToMapScreen } = useTaskNavigation();
  const { goToAllLeads } = useCrmNavigation();
  const { data: leadsOverview, isLoading: isLoadingLeadsOverview } = useAgentUploadsOverview();
  const totalUploadedLeads = leadsOverview?.total_uploaded_leads ?? 0;
  const { count: unreadCount = 0 } = useUnreadCount();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load persisted recent destinations on mount
    setRecentLocations(getRecentDestinations());
    void fetchRecentDestinations().then(setRecentLocations);
  }, []);

  const handleSelectLocation = useCallback(
    (item: { name: string; address: string; latitude: number; longitude: number }) => {
      saveRecentDestination(item);
      void rememberRecentDestination(item);
      setRecentLocations(getRecentDestinations());
      goToMapScreen({
        name: item.name,
        address: item.address,
        latitude: item.latitude,
        longitude: item.longitude,
      });
    },
    [goToMapScreen],
  );

  const pendingTasks = useMemo(() => tasks.filter((t) => t.status === 'pending'), [tasks]);

  const isSameDay = useCallback((dateStr: string | null, target: Date): boolean => {
    if (!dateStr) return false;
    const d = new Date(dateStr);
    return (
      d.getFullYear() === target.getFullYear() &&
      d.getMonth() === target.getMonth() &&
      d.getDate() === target.getDate()
    );
  }, []);

  const selectedDayMeetings = useMemo(() => {
    if (!meetingsData?.pages) return [];
    const all = meetingsData.pages.flatMap((p) => p.items);
    return all.filter((m) => isSameDay(m.startAt, selectedDate) && m.status !== 'cancelled');
  }, [meetingsData, selectedDate, isSameDay]);

  // Offline status tracking
  useEffect(() => {
    setTimeout(() => setIsOffline(!navigator.onLine), 0);
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const placeSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const placeSearchSessionRef = useRef(createSearchSessionToken());
  const placeSearchAbortRef = useRef<AbortController | null>(null);
  const placeSearchRequestIdRef = useRef(0);

  const searchPlaces = useCallback(async (query: string) => {
    if (!query.trim()) {
      placeSearchAbortRef.current?.abort();
      setLocationResults([]);
      setIsSearchingPlaces(false);
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast.error("You're offline. Place search needs a connection.");
      setIsSearchingPlaces(false);
      return;
    }

    placeSearchAbortRef.current?.abort();
    const abort = new AbortController();
    placeSearchAbortRef.current = abort;
    const requestId = ++placeSearchRequestIdRef.current;

    setIsSearchingPlaces(true);
    try {
      const cached = getCachedSearchProximity();
      const proximity: [number, number] | undefined = cached ?? undefined;
      if (!proximity) warmSearchProximity();

      const suggestions = await suggestPlaces(query, {
        sessionToken: placeSearchSessionRef.current,
        proximity,
        limit: 12,
        signal: abort.signal,
      });

      if (requestId !== placeSearchRequestIdRef.current) return;

      if (suggestions.length > 0) {
        setLocationResults(
          suggestions.map((suggestion) => ({
            suggestionId: suggestion.id,
            provider: suggestion.provider,
            name: suggestion.name,
            address: suggestion.placeFormatted || suggestion.name,
            sessionToken: suggestion.sessionToken,
            sources: suggestion.sources,
            attributionVisible: suggestion.attributionVisible,
            latitude: suggestion.latitude,
            longitude: suggestion.longitude,
          })),
        );
      } else {
        setLocationResults([]);
        if (query.trim().length >= 2) {
          toast.error('No places found. Try a fuller address.');
        }
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (requestId !== placeSearchRequestIdRef.current) return;
      toast.error('Place search failed. Please try again.');
    } finally {
      if (requestId === placeSearchRequestIdRef.current) {
        setIsSearchingPlaces(false);
      }
    }
  }, []);

  const handleLocationQueryChange = (text: string) => {
    setLocationQuery(text);
    if (placeSearchTimerRef.current) clearTimeout(placeSearchTimerRef.current);
    if (!text.trim()) {
      placeSearchAbortRef.current?.abort();
      setLocationResults([]);
      setIsSearchingPlaces(false);
      placeSearchSessionRef.current = createSearchSessionToken();
      return;
    }
    placeSearchTimerRef.current = setTimeout(() => {
      void searchPlaces(text);
    }, 300);
  };

  const handleSelectPlaceSuggestion = async (item: (typeof locationResults)[number]) => {
    const place = await retrievePlace({
      id: item.suggestionId,
      provider: item.provider,
      name: item.name,
      placeFormatted: item.address,
      category: null,
      sessionToken: item.sessionToken,
      latitude: item.latitude,
      longitude: item.longitude,
    });

    if (!place) {
      toast.error("Couldn't load that place. Pick another suggestion.");
      return;
    }

    handleSelectLocation({
      name: place.name,
      address: place.address || place.name,
      latitude: place.lat,
      longitude: place.lng,
    });
  };

  // 30-day calendar strip mapping (-14 days to +15 days)
  const calendarDays = useMemo(() => {
    const days = [];
    const today = new Date();
    const daysOfWeek = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
    for (let i = -14; i <= 15; i++) {
      const dateObj = new Date();
      dateObj.setDate(today.getDate() + i);
      const dayName = daysOfWeek[dateObj.getDay()];
      days.push({ day: dayName, date: dateObj.getDate(), fullDate: dateObj });
    }
    return days;
  }, []);

  const CARD_WIDTH = 42;
  const CARD_GAP = 8; // gap-2
  const CARD_OUTER_WIDTH = CARD_WIDTH + CARD_GAP;

  const todayIndex = useMemo(() => {
    return calendarDays.findIndex(
      (item) => item.fullDate.toDateString() === new Date().toDateString()
    );
  }, [calendarDays]);

  useEffect(() => {
    if (todayIndex !== -1 && calendarScrollRef.current) {
      const containerWidth = calendarScrollRef.current.clientWidth || 350;
      const offset = todayIndex * CARD_OUTER_WIDTH - containerWidth / 2 + CARD_WIDTH / 2;
      setTimeout(() => {
        if (calendarScrollRef.current) {
          calendarScrollRef.current.scrollLeft = Math.max(0, offset);
        }
      }, 150);
    }
  }, [todayIndex]);

  const { onTrip, prepareLogout } = useEndTripBeforeLogout();
  const [isEndingTripForLogout, setIsEndingTripForLogout] = useState(false);

  const handleConfirmLogout = async () => {
    if (onTrip) {
      // Save the running field trip before this phone's session is wiped.
      setIsEndingTripForLogout(true);
      const ok = await prepareLogout({ confirm: false });
      setIsEndingTripForLogout(false);
      if (!ok) {
        setIsLogoutModalOpen(false);
        return;
      }
    }
    logoutMutate(undefined, {
      onSettled: () => {
        logout();
      },
    });
  };

  const formattedSelectedDate = useMemo(() => {
    const day = selectedDate.getDate().toString().padStart(2, '0');
    const month = (selectedDate.getMonth() + 1).toString().padStart(2, '0');
    const year = selectedDate.getFullYear();
    return `${day}/${month}/${year}`;
  }, [selectedDate]);

  return (
    <ScreenErrorBoundary screenName="AgentHome">
      <div className="relative min-h-screen bg-[#0A1D25] text-white flex flex-col font-sans select-none overflow-x-hidden">
        {/* Ambient background texture and stripes */}
        <div className="absolute inset-0 z-0 pointer-events-none">
          <div className="absolute inset-0 bg-gradient-to-br from-[#0A1D25] to-[#051014]" />
          <div
            className="absolute inset-0 opacity-[0.12] bg-cover bg-center"
            style={{ backgroundImage: "url('/assets/app-background.png')" }}
          />
        </div>

        {/* Scroll Content container */}
        <div className="relative z-10 flex flex-col flex-1 px-5 pt-[calc(env(safe-area-inset-top,0px)+24px)] pb-[290px]">
          {/* Header */}
          <div className="relative flex items-center justify-between mb-4 h-16">
            {isSearching ? (
              <div className="flex-1 flex items-center gap-3">
                <div className="flex-1 flex items-center bg-white/[0.08] rounded-full px-4 h-12">
                  <input
                    type="text"
                    placeholder="Search tasks......"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    autoFocus
                    className="flex-1 bg-transparent text-white placeholder-white/40 text-sm focus:outline-none border-none p-0"
                  />
                </div>
                <button
                  onClick={() => {
                    setIsSearching(false);
                    setSearchQuery('');
                  }}
                  className="text-sm font-semibold text-[#7BB6B8] focus:outline-none"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <>
                {/* Profile Row */}
                <div
                  onClick={() => setIsProfileMenuOpen((v) => !v)}
                  className="flex items-center gap-4 cursor-pointer"
                >
                  <img
                    src={avatarSrc}
                    alt="avatar"
                    className="w-[60px] h-[60px] rounded-full bg-[#0B3343] border border-white/10 object-cover"
                  />
                  <div className="flex flex-col justify-center leading-tight">
                    <span className="text-white font-light text-[16px]">Hello,</span>
                    <span className="text-white font-medium text-[32px] mt-[-2px] tracking-tight">{firstName}!</span>
                    {userRole && (
                      <span className="text-[10px] font-normal text-[#75ADAF] uppercase mt-[2px]">
                        {userRole}
                      </span>
                    )}
                  </div>
                </div>

                {/* Header Actions */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      setIsSearching(true);
                    }}
                    className="w-12 h-12 flex items-center justify-center bg-transparent focus:outline-none"
                  >
                    <img src="/assets/search-icon.png" alt="Search" className="w-12 h-12 object-contain" />
                  </button>
                  <button
                    onClick={openNotifications}
                    className="relative w-12 h-12 flex items-center justify-center bg-transparent focus:outline-none"
                  >
                    <img src="/assets/notification-icon.png" alt="Notification" className="w-12 h-12 object-contain" />
                    {unreadCount > 0 && (
                      <div className="absolute top-1 right-1 min-w-4 h-4 bg-[#FD6046] text-white font-bold text-[9px] rounded-full flex items-center justify-center px-1">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </div>
                    )}
                  </button>
                </div>
              </>
            )}

            {/* Profile Dropdown Menu */}
            {isProfileMenuOpen && (
              <>
                <div onClick={() => setIsProfileMenuOpen(false)} className="fixed inset-0 z-40" />
                <div className="absolute left-0 top-16 w-48 bg-[#0F2D3D] border border-white/10 rounded-2xl shadow-2xl z-50 py-1 flex flex-col font-sans">
                  <button
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      goToProfile();
                    }}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.04] text-white text-sm text-left focus:outline-none"
                  >
                    <span>👤</span>
                    <span>My Profile</span>
                  </button>
                  <div className="h-px bg-white/5 mx-3" />
                  <button
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      router.push('/field-activity/journeys');
                    }}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.04] text-white text-sm text-left focus:outline-none"
                  >
                    <span>🧭</span>
                    <span>Journey history</span>
                  </button>
                  <div className="h-px bg-white/5 mx-3" />
                  <button
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      setIsLogoutModalOpen(true);
                    }}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.04] text-[#FD6046] text-sm text-left focus:outline-none font-semibold"
                  >
                    <span>🚪</span>
                    <span>Log Out</span>
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Calendar strip */}
          <div
            ref={calendarScrollRef}
            className="w-full flex gap-2 overflow-x-auto no-scrollbar scroll-smooth pb-2 px-1 mb-3 select-none justify-start"
          >
            {calendarDays.map((item, index) => {
              const isActive = selectedDate.toDateString() === item.fullDate.toDateString();
              const hasTasks = tasks.some((t) => isSameDay(t.dueDate, item.fullDate));
              return (
                <button
                  key={index}
                  onClick={() => {
                    setSelectedDate(item.fullDate);
                    setIsViewMeetingsOpen(true);
                  }}
                  className={`flex-shrink-0 flex flex-col items-center justify-center w-[42px] h-[65px] rounded-[16px] transition-all active:scale-95 ${isActive ? 'bg-[#7BB6B8]' : 'bg-transparent'
                    }`}
                >
                  <span className={`text-[10px] font-semibold uppercase tracking-wider ${isActive ? 'text-[#B4DBFF]' : 'text-[#8F9098]'}`}>
                    {item.day}
                  </span>
                  <span className={`text-[16px] leading-[22px] font-normal mt-1 ${isActive ? 'text-white' : 'text-[#494A50]'}`}>
                    {item.date}
                  </span>
                  {hasTasks && (
                    <div className={`w-[5px] h-[5px] rounded-full mt-1 ${isActive ? 'bg-white' : 'bg-[#FD6046]'}`} />
                  )}
                </button>
              );
            })}
          </div>

          {/* Action Row Buttons */}
          <div className="flex gap-2 mb-5 px-1">
            <button
              onClick={goToTasksList}
              className="flex-[1] h-[44px] bg-[#0B3343] border-[0.5px] border-white/15 rounded-full flex items-center justify-center gap-1.5 px-2 focus:outline-none transition-all active:scale-95 text-white relative"
            >
              <img src="/assets/task-daily-01.png" alt="Operations" className="w-[15px] h-[15px] flex-shrink-0" />
              <span className="font-normal text-[10px] tracking-wide capitalize truncate">Operations</span>
              {pendingTasks.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] bg-[#FD6046] text-white font-bold text-[9px] rounded-full flex items-center justify-center px-1 flex-shrink-0">
                  {pendingTasks.length}
                </span>
              )}
            </button>

            {/*
              <div
                role="button"
                tabIndex={0}
                onClick={() => openMeetingModal(selectedDate)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') openMeetingModal(selectedDate);
                }}
                className="flex-[1.6] h-[44px] bg-[#113948] rounded-[20px] flex items-center p-1 gap-1 min-w-0 cursor-pointer active:scale-[0.98] transition-transform"
              >
                <img src="/assets/calendar-icon.png" alt="Calendar" className="w-8 h-8 flex-shrink-0" />
                <div className="flex-1 bg-[#09232D] h-[36px] rounded-[20px] flex items-center justify-center px-1 min-w-0">
                  <span className="text-[10px] text-white tracking-wide truncate font-normal text-center">{formattedSelectedDate}</span>
                </div>
              </div>
              */}
              <div className="relative flex-[1.6] z-10">
                <button
                  type="button"
                  onClick={() => router.push('/assistant?flow=plan-day')}
                  className="w-full h-[44px] bg-[#FD6046] rounded-[20px] flex items-center justify-center text-white text-[10px] font-semibold tracking-wide cursor-pointer active:scale-95 transition-transform shadow-[0_16px_36px_rgba(253,96,70,0.6)]"
                >
                  Plan my day
                </button>
              </div>

            <button
              onClick={() => setIsAddLeadOpen(true)}
              className="flex-[1] h-[44px] bg-[#0B3343] border-[0.5px] border-white/15 rounded-full flex items-center justify-center gap-1.5 px-2 focus:outline-none transition-all active:scale-95 text-white"
            >
              <img src="/assets/bookmark-add-02.png" alt="Add Lead" className="w-[15px] h-[15px] flex-shrink-0" />
              <span className="font-normal text-[10px] tracking-wide capitalize truncate">Add Lead</span>
            </button>
          </div>

          {/* Start / End Field Trip — on-demand route + stop tracking (not tied to clock-in). */}
          <FieldTripCard journeyBasePath="/field-activity/journeys" />

          {/* Dashboard cards: Leads + Attendance */}
          <div className="flex gap-3.5 mb-5 items-stretch">
            {/* Leads card */}
            <div className="flex-1 min-w-0 h-[154px] bg-[#FFFDFE] rounded-[20px] flex flex-row items-center overflow-hidden shadow-md text-black relative select-none">
              <img
                src={avatarSrc}
                alt="Leads"
                className="w-[115px] h-[115px] mr-0.5 object-cover rounded-full flex-shrink-0"
              />
              <div className="flex-1 min-w-0 flex flex-col justify-center pr-2">
                {isLoadingLeadsOverview ? (
                  <div className="h-5 w-5 animate-spin rounded-full border-2 border-gray-400 border-t-transparent" />
                ) : (
                  <>
                    <div className="flex items-baseline gap-1">
                      <span className="font-bold text-[40px] leading-[43px] text-[#34373C] tracking-tight">
                        {totalUploadedLeads.toLocaleString()}
                      </span>
                      <span className="text-[10px] text-[#616263] font-light capitalize">Leads</span>
                    </div>
                    <p className="text-[10px] text-[#616263] font-normal -mt-1">Uploaded by you</p>
                    <button
                      onClick={goToAllLeads}
                      className="flex items-center justify-between w-[90px] mt-3 focus:outline-none cursor-pointer"
                    >
                      <span className="text-[10px] text-[#616263] font-medium capitalize">View Leads</span>
                      <span className="text-[14px] text-[#616263] font-medium leading-none">›</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Attendance card */}
            <div
              ref={attendanceSectionRef}
              id="attendance-section"
              className={`flex-shrink-0 flex rounded-[20px] transition-all duration-300 ${
                attendanceHighlighted ? 'ring-2 ring-[#44AFCD] ring-offset-2 ring-offset-[#0A1D25]' : ''
              }`}
            >
              <AttendanceCard />
            </div>
          </div>

          {/* Field activity blocks are full-width; the -mx-4 cancels their own
              mx-4 so they align with the dashboard cards above. */}
          <div className="-mx-4 mb-5 empty:hidden">
            <PendingReviewSoftBanner />
            <PileInboxBadge />
            <FieldActivitySummaryCard />
          </div>

          {/* Meetings Calendar Widget */}
          <div className="mb-5">
            <MeetingWidget onCreateMeeting={() => openMeetingModal(selectedDate)} />
          </div>

          {/* View Route row */}
          <div className="flex justify-center mb-6">
            <button
              onClick={() => goToMapScreen()}
              className="w-[125px] h-[38px] rounded-full border-[0.5px] border-white/15 bg-[#0B3343] hover:bg-[#0D3B4E] flex items-center justify-center gap-2.5 active:scale-95 transition-all text-[10px] font-normal tracking-[0.5px] text-white capitalize focus:outline-none cursor-pointer"
            >
              <img src="/assets/route-01.png" alt="Route" className="w-[14px] h-[14px]" />
              <span>View Route</span>
            </button>
          </div>

          {/* Fixed Find Location panel */}
          <div className="fixed bottom-0 left-0 right-0 select-none z-20">
            <div
              className="relative mx-auto w-full max-w-md h-[275px] px-5 pb-4 flex flex-col gap-2.5 text-black rounded-t-[28px] overflow-hidden shadow-2xl bg-white"
              style={{
                transform: `translateY(${isDragging ? translateY : (panelState === 'collapsed' ? COLLAPSED_Y : 0)}px)`,
                transition: isDragging ? 'none' : 'transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            >
              {/* Drag handle pill */}
              <div
                className="w-full pt-3 pb-1 flex flex-col items-center cursor-row-resize touch-none select-none flex-shrink-0"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
              >
                <div className="w-12 h-1 bg-gray-300 rounded-full opacity-60 hover:opacity-100 transition-opacity" />
              </div>

              {/* Content wrapper */}
              <div className="relative z-10 flex flex-col gap-3.5 h-full">
                {/* Search row container (transparent outer wrap) */}
                <div className="flex items-center bg-white/40 h-[59px] rounded-[30px] p-[4px_7px] gap-[5px] mt-1">
                  <img
                    src="/assets/magnifying-icon.png"
                    alt="Search icon"
                    className="w-[38px] h-[38px] flex-shrink-0 object-contain"
                  />
                  <div className="flex-1 bg-[#D6D7D7] h-[48px] rounded-[24px] flex items-center px-5">
                    <input
                      type="text"
                      placeholder="Where to?"
                      value={locationQuery}
                      onChange={(e) => handleLocationQueryChange(e.target.value)}
                      className="w-full bg-transparent border-none text-[#113948] font-semibold text-sm focus:outline-none placeholder-[#113948]/60 p-0"
                    />
                  </div>
                </div>

                {/* Geocode Search results */}
                <div className="flex-1 overflow-y-auto min-h-0 pr-1 select-none">
                  {isOffline && recentLocations.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-4 gap-2 text-center select-none">
                      <img src="/assets/location-offline-03.png" alt="Offline" className="w-6 h-6 object-contain opacity-50" />
                      <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">No Recent Location</span>
                    </div>
                  ) : locationQuery.trim() === '' ? (
                    recentLocations.length === 0 ? (
                      <div className="flex items-center justify-center py-6 select-none">
                        <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                          Search for a destination
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3.5">
                        {recentLocations.map((item, index) => (
                          <div
                            key={index}
                            onClick={() =>
                              handleSelectLocation({
                                name: item.name,
                                address: item.address ?? '',
                                latitude: item.latitude,
                                longitude: item.longitude,
                              })
                            }
                            className="flex items-center cursor-pointer active:opacity-75 transition-opacity"
                          >
                            <img
                              src="/assets/location-icon.png"
                              alt="Location"
                              className="w-[38px] h-[38px] mr-3 object-contain flex-shrink-0"
                            />
                            <div className="flex-1 min-w-0 leading-tight">
                              <p className="text-sm font-semibold text-[#09232D] truncate">{item.name}</p>
                              <p className="text-[10px] font-light text-[#09232D]/60 truncate mt-1">{item.address}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )
                  ) : isSearchingPlaces ? (
                    <div className="flex items-center justify-center py-6 select-none">
                      <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                        Searching…
                      </span>
                    </div>
                  ) : locationResults.length === 0 ? (
                    <div className="flex items-center justify-center py-6 select-none">
                      <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                        No results found
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3.5">
                      {locationResults.map((item) => (
                        <div
                          key={`${item.provider}-${item.suggestionId}`}
                          onClick={() => {
                            void handleSelectPlaceSuggestion(item);
                          }}
                          className="flex items-center cursor-pointer active:opacity-75 transition-opacity"
                        >
                          <img
                            src="/assets/location-icon.png"
                            alt="Location"
                            className="w-[38px] h-[38px] mr-3 object-contain flex-shrink-0"
                          />
                          <div className="flex-1 min-w-0 leading-tight">
                            <p className="text-sm font-semibold text-[#09232D] truncate">
                              {item.name}
                              {(() => {
                                const label = placeAttributionLabel(
                                  item.sources,
                                  item.provider,
                                  item.attributionVisible,
                                );
                                return label ? (
                                  <span className="ml-1.5 text-[9px] font-medium text-[#09232D]/50">
                                    {label}
                                  </span>
                                ) : null;
                              })()}
                            </p>
                            <p className="text-[10px] font-light text-[#09232D]/60 truncate mt-1">{item.address}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {isNotificationOpen ? (
        <NotificationPanel open onClose={closeNotifications} />
      ) : null}

      {isAddLeadOpen ? (
        <AddLeadModal visible onClose={() => setIsAddLeadOpen(false)} />
      ) : null}

      {isMeetingModalOpen ? (
        <CreateMeetingModal
          open
          onClose={() => setIsMeetingModalOpen(false)}
          defaultDate={meetingModalDate}
        />
      ) : null}

      {isViewMeetingsOpen ? (
        <ViewMeetingsModal
          open
          onClose={() => setIsViewMeetingsOpen(false)}
          date={selectedDate}
          meetings={selectedDayMeetings}
          onScheduleNew={() => openMeetingModal(selectedDate)}
        />
      ) : null}

      {/* Logout modal */}
      {isLogoutModalOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="agent-logout-title"
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
        >
          <div className="relative bg-[#0B1E26] border border-white/10 rounded-2xl w-full max-w-xs p-6 shadow-2xl z-10 flex flex-col gap-4 font-sans text-center">
            <h3 id="agent-logout-title" className="font-bold text-lg text-white">Log Out</h3>
            <p className="text-xs text-white/50 leading-relaxed">
              Are you sure you want to log out of your account?
            </p>
            {onTrip ? (
              <p className="text-xs text-[#FBBF24] leading-relaxed">
                You are on a field trip. Logging out ends the trip and saves your route.
              </p>
            ) : null}
            <div className="flex gap-3 mt-2">
              <button
                onClick={() => setIsLogoutModalOpen(false)}
                disabled={isLoggingOut}
                className="flex-1 h-11 border border-white/15 rounded-full text-xs font-semibold text-white hover:bg-white/5 active:scale-95 transition-all"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleConfirmLogout()}
                disabled={isLoggingOut || isEndingTripForLogout}
                className="flex-1 h-11 bg-[#FD6046] hover:bg-[#E0533C] rounded-full text-xs font-semibold text-white active:scale-95 transition-all flex items-center justify-center"
              >
                {isLoggingOut || isEndingTripForLogout ? (
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                ) : (
                  'Log Out'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      <DayReviewSheet />
      <PileInboxSheet />
    </ScreenErrorBoundary>
  );
}
