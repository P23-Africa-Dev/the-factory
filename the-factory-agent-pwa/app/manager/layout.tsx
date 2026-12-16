'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';

import { useAuth } from '@/features/auth';
import { ApkUpdateBanner } from '@/components/shared/ApkUpdateBanner';
import { FieldTripProvider, FieldTripStatusPill } from '@/features/field-trip';
import { FieldTripStopPrompt } from '@/features/field-trip/report/FieldTripStopPrompt';
import { ActiveTrackingProvider } from '@/features/tracking/ActiveTrackingProvider';
import { usePushSubscription } from '@/manager/features/notifications/hooks/usePushSubscription';
import { useDeviceNotificationBridge } from '@/manager/features/notifications/hooks/useDeviceNotificationBridge';
import { NotificationDrawerProvider } from '@/manager/features/notifications';
import { NotificationPanel } from '@/manager/features/notifications/components/NotificationPanel';
import { useTrackingWebSocket } from '@/hooks/useTrackingWebSocket';
import { syncEngine } from '@/lib/sync/syncEngine';
import { scheduleWarmAgentRoutes } from '@/lib/pwa/routeWarming';
import { useRouteRestoration } from '@/lib/pwa/routeRestoration';
import { BottomNavBar } from '@/manager/components/shared/BottomNavBar';
import {
  BottomNavVisibilityProvider,
  useBottomNavVisibility,
} from '@/components/shared/BottomNavVisibility';
import { OfflineSyncBanner } from '@/components/shared/OfflineSyncBanner';
import { ModeGate } from '@/session/ModeGate';
import { BillingBanner } from '@/features/billing/BillingBanner';

function ManagerShellContent({
  children,
  isRestoring,
}: {
  children: React.ReactNode;
  isRestoring: boolean;
}) {
  const { isHidden } = useBottomNavVisibility();

  return (
    <>
      <div className={`flex flex-col flex-1 ${isHidden ? '' : 'pb-[100px]'}`}>
        {/* Owner and admin only; renders nothing for supervisors. */}
        {!isHidden && <BillingBanner />}
        {isRestoring ? (
          <div className="flex flex-1 items-center justify-center min-h-[50vh]">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#75ADAF] border-t-transparent" />
          </div>
        ) : (
          children
        )}
      </div>
      {!isHidden && <BottomNavBar />}
      {!isHidden && <OfflineSyncBanner />}
    </>
  );
}

function ManagerShell({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  usePushSubscription(user?.id);
  useDeviceNotificationBridge();
  useTrackingWebSocket();
  const { isRestoring } = useRouteRestoration('manager');

  useEffect(() => {
    const SYNC_DEBOUNCE_MS = 8_000;
    const INITIAL_SYNC_DELAY_MS = 4_000;
    let timer: number | undefined;

    const scheduleDebouncedSync = (delayMs: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void syncEngine.syncAll();
      }, delayMs);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        scheduleDebouncedSync(SYNC_DEBOUNCE_MS);
      }
    };

    const handleOnline = () => {
      scheduleDebouncedSync(SYNC_DEBOUNCE_MS);
    };

    const handleServiceWorkerMessage = (event: MessageEvent) => {
      if (event?.data?.type === 'SYNC_REQUESTED') {
        scheduleDebouncedSync(SYNC_DEBOUNCE_MS);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    navigator.serviceWorker?.addEventListener('message', handleServiceWorkerMessage);

    if (navigator.onLine) {
      scheduleDebouncedSync(INITIAL_SYNC_DELAY_MS);
      void syncEngine.scheduleSync();
      scheduleWarmAgentRoutes(['/manager', '/manager/map', '/manager/crm', '/manager/assistant']);
    }

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      navigator.serviceWorker?.removeEventListener('message', handleServiceWorkerMessage);
    };
  }, []);

  return (
    <BottomNavVisibilityProvider>
      <NotificationDrawerProvider Panel={NotificationPanel}>
        <div className="flex flex-col flex-1 min-h-screen bg-[#0A1D25] text-white">
          <ManagerShellContent isRestoring={isRestoring}>{children}</ManagerShellContent>
        </div>
      </NotificationDrawerProvider>
    </BottomNavVisibilityProvider>
  );
}

export default function ManagerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isSignedIn, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !isSignedIn) {
      router.replace('/login');
    }
  }, [isSignedIn, isLoading, router]);

  if (isLoading || !isSignedIn) {
    return (
      <div className="flex flex-1 items-center justify-center min-h-screen bg-[#0A1D25]">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#75ADAF] border-t-transparent" />
      </div>
    );
  }

  return (
    <ModeGate mode="manager">
      {/* Managers track their own tasks with the same tracker as agents. */}
      <ActiveTrackingProvider>
        {/* Managers take field trips too; same feature as agents. */}
        <FieldTripProvider>
          <FieldTripStatusPill homePath="/manager" />
          <FieldTripStopPrompt />
          <ApkUpdateBanner />
          <ManagerShell>{children}</ManagerShell>
        </FieldTripProvider>
      </ActiveTrackingProvider>
    </ModeGate>
  );
}
