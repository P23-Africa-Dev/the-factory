import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearNotificationReturn,
  clearOpenNotificationVisited,
  consumeNotificationReturn,
  getActiveNotificationReturn,
  hasReachedNotificationReturn,
  saveNotificationReturn,
  trackNotificationReturnPath,
  wasOpenNotificationVisited,
} from './notificationReturnStore';

describe('notificationReturnStore', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('re-opens notifications when returning to origin path after visiting target', () => {
    saveNotificationReturn('/manager', '/manager/task/7');
    // Still on origin before route transitions: should not consume yet
    expect(consumeNotificationReturn('/manager')).toBe(false);
    expect(hasReachedNotificationReturn()).toBe(false);

    // Reached destination
    trackNotificationReturnPath('/manager/task/7');
    expect(hasReachedNotificationReturn()).toBe(true);
    expect(getActiveNotificationReturn('/manager/task/7')?.fromPath).toBe('/manager');
    expect(getActiveNotificationReturn('/manager/crm')).toBeNull();

    // Returned to origin (via router.back or Link href="/manager")
    expect(consumeNotificationReturn('/manager')).toBe(true);
    // Consumed once — does not re-trigger
    expect(consumeNotificationReturn('/manager')).toBe(false);
  });

  it('clears return marker when user navigates to an unrelated page instead of going back', () => {
    saveNotificationReturn('/', '/crm/leads/42');
    trackNotificationReturnPath('/crm/leads/42');

    // User navigates to /map instead of going back to /
    trackNotificationReturnPath('/map');

    expect(consumeNotificationReturn('/')).toBe(false);
    expect(hasReachedNotificationReturn()).toBe(false);
  });

  it('does not set return marker for same-page notifications', () => {
    saveNotificationReturn('/', '/?section=attendance');
    trackNotificationReturnPath('/');
    expect(consumeNotificationReturn('/')).toBe(false);
  });

  it('supports explicit clear on drawer close', () => {
    saveNotificationReturn('/manager', '/manager/workforce');
    trackNotificationReturnPath('/manager/workforce');
    clearNotificationReturn();
    expect(consumeNotificationReturn('/manager')).toBe(false);
  });

  it('ignores /open-notification trampoline route and preserves visited state against stale loops', () => {
    const search = '?d=%7B%22task_id%22%3A42%7D';
    saveNotificationReturn('/', '/task/42', { openSearch: search });

    // Still on /open-notification before push completes: must NOT mark target reached
    trackNotificationReturnPath('/open-notification');
    expect(hasReachedNotificationReturn()).toBe(false);
    expect(wasOpenNotificationVisited(search)).toBe(false);

    // Arrived at target screen
    trackNotificationReturnPath('/task/42');
    expect(hasReachedNotificationReturn()).toBe(true);
    expect(wasOpenNotificationVisited(search)).toBe(true);

    // User presses Back and pops through /open-notification: must NOT clear return flag
    trackNotificationReturnPath('/open-notification');
    expect(hasReachedNotificationReturn()).toBe(true);

    // /open-notification replaces with /?notifications=open → Home consumes the return
    expect(consumeNotificationReturn('/')).toBe(true);

    // If user instead navigated elsewhere, return clears but visited stays set until replaced
    saveNotificationReturn('/', '/task/42', { openSearch: search });
    trackNotificationReturnPath('/task/42');
    trackNotificationReturnPath('/map');
    expect(hasReachedNotificationReturn()).toBe(false);
    expect(wasOpenNotificationVisited(search)).toBe(true);

    clearOpenNotificationVisited(search);
    expect(wasOpenNotificationVisited(search)).toBe(false);
  });
});
