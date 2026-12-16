'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { isNativeAndroid } from '@/features/tracking/native/capacitorPlatform';
import { markNotificationNavigation } from '@/lib/notifications/notificationTarget';
import { readSession } from '@/session/sessionStore';
import { homeFor } from '@/session/appMode';
import { getActiveNotificationReturn } from './notificationReturnStore';
import { useNotificationDrawerState } from './useNotificationDrawerState';

export interface NotificationDrawerContextValue {
  isOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
}

const NotificationDrawerContext = createContext<NotificationDrawerContextValue | null>(null);

interface NotificationDrawerProviderProps {
  children: React.ReactNode;
  Panel: React.ComponentType<{ open: boolean; onClose: () => void }>;
}

/**
 * Shell-level notification drawer provider (mounted once in AgentShell and ManagerShell).
 *
 * Keeping NotificationPanel at the shell level allows returning from any push or in-app
 * notification to re-open the drawer over whatever screen the user was previously on,
 * without duplicating drawer state across individual pages.
 */
export function NotificationDrawerProvider({
  children,
  Panel,
}: NotificationDrawerProviderProps): React.ReactElement {
  const drawer = useNotificationDrawerState();
  const pathname = usePathname();
  const router = useRouter();

  const isOpenRef = useRef(drawer.isOpen);
  const closeDrawerRef = useRef(drawer.closeDrawer);
  const pathnameRef = useRef(pathname);

  useEffect(() => {
    isOpenRef.current = drawer.isOpen;
    closeDrawerRef.current = drawer.closeDrawer;
    pathnameRef.current = pathname;
  }, [drawer.isOpen, drawer.closeDrawer, pathname]);

  // Native Android APK hardware Back handling:
  // 1. Close the notification drawer first if open.
  // 2. If returning from a notification with no WebView history behind us,
  //    route to the saved origin with the drawer open.
  // 3. Otherwise step back in WebView history, or exit from the mode's home screen.
  useEffect(() => {
    if (!isNativeAndroid()) return;
    let active = true;
    let removeListener: (() => Promise<void>) | null = null;

    void import('@capacitor/app')
      .then(async ({ App }) => {
        if (!active) return;
        const handle = await App.addListener('backButton', ({ canGoBack }) => {
          if (isOpenRef.current) {
            closeDrawerRef.current();
            return;
          }

          if (canGoBack) {
            window.history.back();
            return;
          }

          const currentPath = pathnameRef.current;
          const activeReturn = getActiveNotificationReturn(currentPath);
          if (activeReturn) {
            markNotificationNavigation();
            router.replace(`${activeReturn.fromPath}?notifications=open`);
            return;
          }

          const mode = readSession()?.app_mode === 'manager' ? 'manager' : 'agent';
          const home = homeFor(mode);
          if (currentPath !== home) {
            router.replace(home);
            return;
          }

          void App.exitApp();
        });
        if (!active) {
          void handle.remove();
          return;
        }
        removeListener = () => handle.remove();
      })
      .catch(() => {
        // Non-fatal on web or when plugin is unavailable
      });

    return () => {
      active = false;
      if (removeListener) void removeListener();
    };
  }, [router]);

  return (
    <NotificationDrawerContext.Provider value={drawer}>
      {children}
      <Panel open={drawer.isOpen} onClose={drawer.closeDrawer} />
    </NotificationDrawerContext.Provider>
  );
}

/**
 * Access the shell-level notification drawer controls from any page inside
 * AgentLayout or ManagerLayout.
 */
export function useNotificationDrawer(): NotificationDrawerContextValue {
  const ctx = useContext(NotificationDrawerContext);
  if (!ctx) {
    return {
      isOpen: false,
      openDrawer: () => undefined,
      closeDrawer: () => undefined,
    };
  }
  return ctx;
}

/**
 * Intercepts an explicit back `<Link>` or `router.push(fallback)` click when the
 * current screen was opened from a push or in-app notification, calling `router.back()`
 * so the notification drawer re-opens on the origin screen.
 */
export function useNotificationBackHandler(): (event?: { preventDefault?: () => void }) => boolean {
  const pathname = usePathname();
  const router = useRouter();

  return useCallback(
    (event?: { preventDefault?: () => void }): boolean => {
      if (!getActiveNotificationReturn(pathname)) return false;
      event?.preventDefault?.();
      router.back();
      return true;
    },
    [pathname, router],
  );
}
