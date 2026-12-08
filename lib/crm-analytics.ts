export type WeekGrowthDirection = "up" | "down" | "flat";

const RING_CIRCUMFERENCE = 238.76;

export function formatWeekGrowthLabel(
  percent: number,
  direction: WeekGrowthDirection,
): string {
  if (direction === "flat") {
    return "No change this week";
  }

  const magnitude = Math.abs(percent);
  return direction === "up"
    ? `${magnitude}% increase this week`
    : `${magnitude}% decrease this week`;
}

export function getRingProgressPercent(percent: number): number {
  return Math.min(100, Math.abs(percent));
}

export function getRingStrokeDasharray(percent: number): string {
  const progress = getRingProgressPercent(percent);
  const filled = (progress / 100) * RING_CIRCUMFERENCE;
  const remaining = RING_CIRCUMFERENCE - filled;
  return `${filled} ${remaining}`;
}

export function formatMonthOverlay(monthNewLeads: number, monthLabel: string): string {
  return `${monthNewLeads.toLocaleString()} New Leads in ${monthLabel}`;
}

// ---- Leads trend chart: week / month navigation --------------------------------

export type TrendPeriod = "week" | "month";

function parseDay(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function formatDay(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Today as YYYY-MM-DD in the viewer's calendar. */
export function todayKey(now: Date = new Date()): string {
  return formatDay(now);
}

/** Move the anchor one week or one month back (-1) or forward (+1). Months land on the 1st. */
export function shiftTrendAnchor(anchor: string, period: TrendPeriod, direction: -1 | 1): string {
  const date = parseDay(anchor);
  if (period === "month") {
    return formatDay(new Date(date.getFullYear(), date.getMonth() + direction, 1));
  }
  date.setDate(date.getDate() + 7 * direction);
  return formatDay(date);
}

/** "2026-10-14" -> "2026-10" for <input type="month">. */
export function toMonthInputValue(anchor: string): string {
  return anchor.slice(0, 7);
}

/** "2026-10" (from <input type="month">) -> "2026-10-01". */
export function fromMonthInputValue(value: string): string {
  return value ? `${value}-01` : "";
}

/**
 * Which point indexes get a label in the top row: every point for a week (7),
 * 7 evenly spaced ones for a month (1st ... last day).
 */
export function trendLabelIndexes(count: number, max = 7): number[] {
  if (count <= max) return Array.from({ length: count }, (_, index) => index);
  return Array.from({ length: max }, (_, i) => Math.round((i * (count - 1)) / (max - 1)));
}

/** Pill text: "24 new leads this week", "8 new leads in the week of 17 Nov", "112 new leads in October". */
export function trendOverlayLabel(trend: {
  period: TrendPeriod;
  total: number;
  start: string;
  is_current: boolean;
}): string {
  const count = trend.total.toLocaleString();
  const noun = trend.total === 1 ? "new lead" : "new leads";
  const start = parseDay(trend.start);
  if (trend.period === "month") {
    if (trend.is_current) return `${count} ${noun} this month`;
    return `${count} ${noun} in ${start.toLocaleDateString("en-GB", { month: "long", year: start.getFullYear() === new Date().getFullYear() ? undefined : "numeric" })}`;
  }
  if (trend.is_current) return `${count} ${noun} this week`;
  return `${count} ${noun} in the week of ${start.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
}

/** Tooltip title: "Tue 18 Nov". */
export function trendPointTitle(date: string): string {
  return parseDay(date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}
