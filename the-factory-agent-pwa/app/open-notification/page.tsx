'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { readSession } from '@/session/sessionStore';
import { homeFor } from '@/session/appMode';
import {
  markNotificationNavigation,
  parseOpenNotificationParam,
  resolveNotificationTargetFromPayload,
  storePendingNotification,
} from '@/lib/notifications/notificationTarget';
import { markNotificationOpened } from '@/lib/notifications/openNotification';
import {
  clearOpenNotificationVisited,
  hasReachedNotificationReturn,
  normalizePathname,
  saveNotificationReturn,
  wasOpenNotificationVisited,
} from '@/features/notifications/notificationReturnStore';

/**
 * Landing route & cold-start Back trampoline for push-notification taps
 * (opened by public/sw.js).
 *
 * Forward visit (initial push tap):
 * - Resolves the destination for the signed-in mode and pushes it on top of
 *   this route so Back has a real Next.js App Router history entry to pop to.
 *
 * Return visit (user pressed Back from the destination):
 * - Replaces this entry with `<home>?notifications=open` when the return marker
 *   is still active, or `<home>` if the user already navigated elsewhere.
 */
export default function OpenNotificationPage() {
  const router = useRouter();
  const handledRef = useRef(false);

  useEffect(() => {
    if (handledRef.current) return;
    handledRef.current = true;

    const search = window.location.search;
    const params = new URLSearchParams(search);
    const payload = parseOpenNotificationParam(params.get('d')) ?? {};
    const session = readSession();

    if (!session?.token) {
      storePendingNotification(payload);
      router.replace('/login');
      return;
    }

    const mode = session.app_mode === 'manager' ? 'manager' : 'agent';
    const home = homeFor(mode);

    // Return visit: user pressed Back after reaching the notification destination.
    const reachedReturn = hasReachedNotificationReturn();
    const alreadyVisited = wasOpenNotificationVisited(search);
    if (reachedReturn || alreadyVisited) {
      clearOpenNotificationVisited(search);
      markNotificationNavigation();
      router.replace(reachedReturn ? `${home}?notifications=open` : home);
      return;
    }

    const target = resolveNotificationTargetFromPayload(payload);
    markNotificationOpened(payload.notification_id);
    markNotificationNavigation();

    // If the notification already lands on Home (e.g. stop-detected card),
    // replace directly so Back doesn't bounce back to Home + drawer.
    if (normalizePathname(target) === home) {
      router.replace(target);
      return;
    }

    saveNotificationReturn(home, target, { openSearch: search || '?d=' });
    router.push(target);
  }, [router]);

  return (
    <div className="flex flex-1 items-center justify-center min-h-screen bg-[#0A1D25]">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#75ADAF] border-t-transparent" />
    </div>
  );
}
