import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  consumeNotificationReturn,
  hasReachedNotificationReturn,
  trackNotificationReturnPath,
  wasOpenNotificationVisited,
} from '@/features/notifications/notificationReturnStore';
import {
  hasPendingNotification,
  hasRecentNotificationNavigation,
  registerNotificationNavigator,
} from './notificationTarget';
import { openNotificationPayload } from './openNotification';
import OpenNotificationPage from '../../../app/open-notification/page';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  session: { token: 'tok', app_mode: 'agent' as 'agent' | 'manager' } as {
    token?: string;
    app_mode?: 'agent' | 'manager';
  } | null,
  markRead: vi.fn(async () => ({})),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mocks.push,
    replace: mocks.replace,
  }),
}));

vi.mock('@/session/sessionStore', () => ({
  readSession: () => mocks.session,
}));

vi.mock('@/features/notifications/api', () => ({
  notificationsApi: {
    markRead: mocks.markRead,
  },
}));

vi.mock('@/lib/queryClient', () => ({
  queryClient: { invalidateQueries: vi.fn(async () => undefined) },
}));

vi.mock('@/lib/storage/stores', () => ({
  getActiveCompanyId: () => 1,
}));

beforeEach(() => {
  window.sessionStorage.clear();
  mocks.push.mockReset();
  mocks.replace.mockReset();
  mocks.markRead.mockClear();
  mocks.session = { token: 'tok', app_mode: 'agent' };
  registerNotificationNavigator(null);
});

afterEach(() => {
  cleanup();
  registerNotificationNavigator(null);
});

describe('warm push notification return flow', () => {
  it('saves the current non-drawer page as origin so Back reopens the shell drawer there', () => {
    window.history.replaceState({}, '', '/map');
    const nav = vi.fn();
    registerNotificationNavigator(nav);

    const target = openNotificationPayload({
      notification_id: 99,
      type: 'task.created',
      task_id: 42,
    });

    expect(target).toBe('/task/42');
    expect(nav).toHaveBeenCalledExactlyOnceWith('/task/42');

    // User reaches /task/42
    trackNotificationReturnPath('/task/42');
    expect(hasReachedNotificationReturn()).toBe(true);

    // User hits Back and returns to /map -> shell drawer consumes return and opens
    expect(consumeNotificationReturn('/map')).toBe(true);
    expect(consumeNotificationReturn('/map')).toBe(false);
  });
});

describe('OpenNotificationPage cold-start trampoline', () => {
  it('pushes target on initial tap and replaces with /?notifications=open on Back', () => {
    const d = encodeURIComponent(JSON.stringify({ notification_id: 7, type: 'task.created', task_id: 12 }));
    window.history.replaceState({}, '', `/open-notification?d=${d}`);

    // Initial cold tap
    const { unmount } = render(React.createElement(OpenNotificationPage));
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/task/12');
    expect(mocks.replace).not.toHaveBeenCalled();
    unmount();

    // User arrives at /task/12
    trackNotificationReturnPath('/task/12');
    expect(hasReachedNotificationReturn()).toBe(true);
    expect(wasOpenNotificationVisited(`?d=${d}`)).toBe(true);

    // User clicks Back -> Next.js pops to /open-notification?d=...
    trackNotificationReturnPath('/open-notification');
    mocks.push.mockReset();
    mocks.replace.mockReset();

    render(React.createElement(OpenNotificationPage));
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/?notifications=open');
    expect(mocks.push).not.toHaveBeenCalled();
    expect(hasRecentNotificationNavigation()).toBe(true);
    expect(wasOpenNotificationVisited(`?d=${d}`)).toBe(false);
    expect(consumeNotificationReturn('/')).toBe(true);
  });

  it('uses /manager?notifications=open when signed in as manager', () => {
    mocks.session = { token: 'tok', app_mode: 'manager' };
    const d = encodeURIComponent(JSON.stringify({ notification_id: 8, type: 'meeting.created', meeting_id: 5 }));
    window.history.replaceState({}, '', `/open-notification?d=${d}`);

    const { unmount } = render(React.createElement(OpenNotificationPage));
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/manager/meetings/5');
    unmount();

    trackNotificationReturnPath('/manager/meetings/5');
    trackNotificationReturnPath('/open-notification');

    render(React.createElement(OpenNotificationPage));
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/manager?notifications=open');
    expect(consumeNotificationReturn('/manager')).toBe(true);
  });

  it('replaces with home without drawer if user navigated elsewhere before hitting stale /open-notification', () => {
    const d = encodeURIComponent(JSON.stringify({ notification_id: 9, type: 'task.created', task_id: 21 }));
    window.history.replaceState({}, '', `/open-notification?d=${d}`);

    const { unmount } = render(React.createElement(OpenNotificationPage));
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/task/21');
    unmount();

    // Reached target, then switched to an unrelated tab (/map)
    trackNotificationReturnPath('/task/21');
    trackNotificationReturnPath('/map');
    expect(hasReachedNotificationReturn()).toBe(false);

    // Popping all the way back to /open-notification must not re-open /task/21 or drawer
    mocks.push.mockReset();
    mocks.replace.mockReset();
    render(React.createElement(OpenNotificationPage));
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/');
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('replaces directly without arming a Back loop when notification targets Home', () => {
    const d = encodeURIComponent(
      JSON.stringify({ notification_id: 10, type: 'field_trip.stop_detected', reference_id: 55 }),
    );
    window.history.replaceState({}, '', `/open-notification?d=${d}`);

    render(React.createElement(OpenNotificationPage));
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/?stop=55');
    expect(mocks.push).not.toHaveBeenCalled();
    expect(hasReachedNotificationReturn()).toBe(false);
  });

  it('stores pending notification and redirects to /login when signed out', () => {
    mocks.session = null;
    const d = encodeURIComponent(JSON.stringify({ notification_id: 11, type: 'task.created', task_id: 33 }));
    window.history.replaceState({}, '', `/open-notification?d=${d}`);

    render(React.createElement(OpenNotificationPage));
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/login');
    expect(hasPendingNotification()).toBe(true);
  });
});
