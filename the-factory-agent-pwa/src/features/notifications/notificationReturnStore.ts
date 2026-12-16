'use client';

const STORAGE_KEY = 'f23:notif-return';
const OPEN_NOTIF_VISITED_KEY = 'f23:open-notif-visited';
const MAX_VISITED_ENTRIES = 10;

export interface NotificationReturnEntry {
  fromPath: string;
  targetPath: string;
  reachedTarget: boolean;
  /** Query string of `/open-notification?d=...` when launched cold via push. */
  openSearch?: string | null;
  ts: number;
}

interface VisitedOpenEntry {
  search: string;
  ts: number;
}

const MAX_AGE_MS = 30 * 60 * 1000; // 30 minutes

function readEntry(): NotificationReturnEntry | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NotificationReturnEntry>;
    if (
      typeof parsed.fromPath !== 'string' ||
      typeof parsed.targetPath !== 'string' ||
      typeof parsed.ts !== 'number'
    ) {
      return null;
    }
    if (Date.now() - parsed.ts > MAX_AGE_MS) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return {
      fromPath: parsed.fromPath,
      targetPath: parsed.targetPath,
      reachedTarget: Boolean(parsed.reachedTarget),
      openSearch: typeof parsed.openSearch === 'string' ? parsed.openSearch : null,
      ts: parsed.ts,
    };
  } catch {
    return null;
  }
}

function writeEntry(entry: NotificationReturnEntry): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function readVisitedOpenEntries(): VisitedOpenEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(OPEN_NOTIF_VISITED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed.filter(
      (item): item is VisitedOpenEntry =>
        Boolean(item) &&
        typeof item.search === 'string' &&
        typeof item.ts === 'number' &&
        now - item.ts <= MAX_AGE_MS,
    );
  } catch {
    return [];
  }
}

function writeVisitedOpenEntries(entries: VisitedOpenEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (entries.length === 0) {
      window.sessionStorage.removeItem(OPEN_NOTIF_VISITED_KEY);
    } else {
      window.sessionStorage.setItem(
        OPEN_NOTIF_VISITED_KEY,
        JSON.stringify(entries.slice(-MAX_VISITED_ENTRIES)),
      );
    }
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function markOpenNotificationVisited(search: string): void {
  if (!search) return;
  const existing = readVisitedOpenEntries().filter((e) => e.search !== search);
  existing.push({ search, ts: Date.now() });
  writeVisitedOpenEntries(existing);
}

export function wasOpenNotificationVisited(search: string): boolean {
  if (!search) return false;
  return readVisitedOpenEntries().some((e) => e.search === search);
}

export function clearOpenNotificationVisited(search?: string): void {
  if (typeof window === 'undefined') return;
  if (!search) {
    try {
      window.sessionStorage.removeItem(OPEN_NOTIF_VISITED_KEY);
    } catch {
      // Ignore
    }
    return;
  }
  const remaining = readVisitedOpenEntries().filter((e) => e.search !== search);
  writeVisitedOpenEntries(remaining);
}

export function clearNotificationReturn(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function normalizePathname(urlOrPath: string): string {
  if (typeof window === 'undefined') return urlOrPath.split('?')[0].split('#')[0] || '/';
  try {
    return new URL(urlOrPath, window.location.origin).pathname;
  } catch {
    return urlOrPath.split('?')[0].split('#')[0] || '/';
  }
}

function isSystemTrampolinePath(pathname: string): boolean {
  return (
    pathname === '/open-notification' ||
    pathname === '/login' ||
    pathname.startsWith('/login/') ||
    pathname === '/forgot-password' ||
    pathname.startsWith('/reset-password')
  );
}

export function saveNotificationReturn(
  fromPath: string,
  targetUrl: string,
  options?: { openSearch?: string | null },
): void {
  const normalizedFrom = normalizePathname(fromPath);
  const normalizedTarget = normalizePathname(targetUrl);
  if (normalizedFrom === normalizedTarget) {
    clearNotificationReturn();
    return;
  }
  writeEntry({
    fromPath: normalizedFrom,
    targetPath: normalizedTarget,
    reachedTarget: false,
    openSearch: options?.openSearch ?? null,
    ts: Date.now(),
  });
}

/**
 * Called from root layout on every pathname change.
 * Marks when the user reaches the notification destination, and clears the return
 * flag if the user navigates away to an unrelated screen instead of going back.
 */
export function trackNotificationReturnPath(currentPathname: string): void {
  const entry = readEntry();
  if (!entry) return;

  const current = normalizePathname(currentPathname);
  // Trampoline/auth routes are intermediate — never treat them as destinations
  // and never clear a pending return while popping back through `/open-notification`.
  if (isSystemTrampolinePath(current)) return;

  if (!entry.reachedTarget) {
    if (current === entry.targetPath) {
      writeEntry({ ...entry, reachedTarget: true });
      if (entry.openSearch) markOpenNotificationVisited(entry.openSearch);
    } else if (current !== entry.fromPath) {
      // Redirected to an intermediate/resolved route (e.g. proxy or canonical screen)
      writeEntry({ ...entry, targetPath: current, reachedTarget: true });
      if (entry.openSearch) markOpenNotificationVisited(entry.openSearch);
    }
    return;
  }

  // Already reached target: if user navigates somewhere other than target or origin, clear it.
  if (current !== entry.targetPath && current !== entry.fromPath) {
    clearNotificationReturn();
  }
}

/** True when a notification return is armed after reaching the destination screen. */
export function hasReachedNotificationReturn(): boolean {
  const entry = readEntry();
  return Boolean(entry && entry.reachedTarget);
}

/**
 * Returns the active notification return entry when the user is currently on
 * the notification's destination screen (used by native Back fallback).
 */
export function getActiveNotificationReturn(currentPathname: string): NotificationReturnEntry | null {
  const entry = readEntry();
  if (!entry || !entry.reachedTarget) return null;
  if (normalizePathname(currentPathname) !== entry.targetPath) return null;
  return entry;
}

/**
 * Checks whether returning to `currentPathname` should re-open the notification drawer,
 * consuming the stored flag if it matches.
 */
export function consumeNotificationReturn(currentPathname: string): boolean {
  const entry = readEntry();
  if (!entry || !entry.reachedTarget) return false;
  if (normalizePathname(currentPathname) !== entry.fromPath) return false;
  clearNotificationReturn();
  return true;
}
