/**
 * Grace period dates, shared by the banner, the billing tab and the lock
 * screens so they always say the same thing.
 *
 * `grace_ends_at` is the moment the workspace locks: the start of the lock
 * day. The last day the team still has access is the day before it.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export type GraceDates = {
  /** Last full day of access, e.g. Thursday, Dec 11. */
  lastDay: Date;
  /** Day the workspace locks, e.g. Friday, Dec 12. */
  lockDay: Date;
  /** Days left including today. 1 means today is the last day. */
  daysLeft: number;
};

export function graceDates(graceEndsAt: string | null | undefined, now: Date = new Date()): GraceDates | null {
  if (!graceEndsAt) return null;
  const end = new Date(graceEndsAt);
  if (Number.isNaN(end.getTime())) return null;

  const lastDay = startOfLocalDay(new Date(end.getTime() - 1));
  const lockDay = new Date(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate() + 1);
  // Math.round absorbs the hour a daylight saving change adds or removes.
  const daysLeft = Math.round((lastDay.getTime() - startOfLocalDay(now).getTime()) / DAY_MS) + 1;

  return { lastDay, lockDay, daysLeft };
}

/** "Thursday, Dec 11" */
export function formatDay(date: Date): string {
  return date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

/** "Dec 5" or "Dec 5, 2027" when not this year. */
export function formatShortDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

export function daysLeftLabel(daysLeft: number): string {
  return daysLeft === 1 ? "1 day left" : `${daysLeft} days left`;
}
