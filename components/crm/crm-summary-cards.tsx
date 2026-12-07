"use client";

import {
  formatMonthOverlay,
  formatWeekGrowthLabel,
  fromMonthInputValue,
  getRingProgressPercent,
  getRingStrokeDasharray,
  shiftTrendAnchor,
  todayKey,
  toMonthInputValue,
  trendLabelIndexes,
  trendOverlayLabel,
  trendPointTitle,
  type TrendPeriod,
  type WeekGrowthDirection,
} from "@/lib/crm-analytics";
import type { ApiRoleBasePath, CrmDailyTrendPoint, CrmLeadsTrendParams } from "@/lib/api/crm";
import { useCrmLeadsTrend } from "@/hooks/use-crm";
import { CalendarDays, ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type TotalLeadsCardProps = {
  totalLeads?: number;
  weekGrowthPercent?: number;
  weekGrowthDirection?: WeekGrowthDirection;
  isLoading?: boolean;
};

export function TotalLeadsCard({
  totalLeads = 0,
  weekGrowthPercent = 0,
  weekGrowthDirection = "flat",
  isLoading = false,
}: TotalLeadsCardProps) {
  const ringPercent = getRingProgressPercent(weekGrowthPercent);
  const growthLabel = formatWeekGrowthLabel(weekGrowthPercent, weekGrowthDirection);

  return (
    <div className="se-stat-card bg-white rounded-[20px] p-6 shadow-[0px_4px_4px_0px_#0000004D,0px_8px_12px_6px_#00000026] border border-gray-100 flex flex-col justify-between min-w-0 sm:min-w-85">
      <div className="flex justify-between items-start">
        <h3 className="text-[#34373C] text-sm font-medium">Total Leads in Pipeline</h3>
        {/* <button className="text-gray-400 hover:text-gray-600">
          <MoreHorizontal size={18} />
        </button> */}
      </div>

      <div className="flex items-center gap-6 mt-4 justify-between">
        <div>
          <div className="flex gap-1.5 items-end">
            <span className="text-[50px] font-medium text-[#0B1215] leading-none tracking-tight">
              {isLoading ? "—" : totalLeads.toLocaleString()}
            </span>
            <span className="text-[#34373C] text-[15px] font-semibold mb-1">Leads</span>
          </div>
          <p className="text-[#34373C] text-[14px] mt-1.5">
            {isLoading ? "Loading trend…" : growthLabel}
          </p>
        </div>

        <div className="relative w-25 h-25 shrink-0">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="38" stroke="#F3F4F6" strokeWidth="9" fill="transparent" />
            <circle
              cx="50"
              cy="50"
              r="38"
              stroke="#2ae9c9"
              strokeWidth="9"
              fill="transparent"
              strokeDasharray={isLoading ? "0 238.76" : getRingStrokeDasharray(weekGrowthPercent)}
              strokeLinecap="round"
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-[15px] font-bold text-[#0B1215]">
              {isLoading ? "—" : `${ringPercent}%`}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

type LeadsChartProps = {
  /** With a company the card loads its own data and can switch week/month and look back. */
  companyId?: number | string;
  apiBasePath?: ApiRoleBasePath;
  /** Board filters (pipeline, stage, search...). The chart sets its own dates. */
  filters?: Omit<CrmLeadsTrendParams, "company_id" | "period" | "date">;
  /** Static data, used when no company is given (and while the first load runs). */
  dailyTrend?: CrmDailyTrendPoint[];
  monthNewLeads?: number;
  monthLabel?: string;
  highlightDay?: string | null;
  isLoading?: boolean;
};

const EMPTY_TREND: CrmDailyTrendPoint[] = [
  { day: "Mon", value: 0, date: "" },
  { day: "Tues", value: 0, date: "" },
  { day: "Weds", value: 0, date: "" },
  { day: "Thurs", value: 0, date: "" },
  { day: "Fri", value: 0, date: "" },
  { day: "Sat", value: 0, date: "" },
  { day: "Sun", value: 0, date: "" },
];

type ChartPoint = { key: string; label: string; value: number; date: string };

export function LeadsChart({
  companyId,
  apiBasePath = "/admin",
  filters,
  dailyTrend,
  monthNewLeads = 0,
  monthLabel = "",
  highlightDay,
  isLoading = false,
}: LeadsChartProps) {
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const dynamic = companyId != null;
  const [period, setPeriod] = useState<TrendPeriod>("week");
  const [anchor, setAnchor] = useState<string>(() => todayKey());

  const { data: trend, isLoading: trendLoading } = useCrmLeadsTrend(
    { ...(filters ?? {}), company_id: companyId, period, date: anchor },
    apiBasePath,
    dynamic,
  );

  const loading = dynamic ? trendLoading && !trend : isLoading;

  const points: ChartPoint[] = useMemo(() => {
    if (dynamic && trend) {
      return trend.points.map((point) => ({ key: point.date, label: point.label, value: point.value, date: point.date }));
    }
    const fallback = dailyTrend?.length ? dailyTrend : EMPTY_TREND;
    return fallback.map((point) => ({ key: point.day, label: point.day, value: point.value, date: point.date }));
  }, [dynamic, trend, dailyTrend]);

  const labelIndexes = trendLabelIndexes(points.length);
  const highlightKey = dynamic ? trend?.highlight_date ?? null : highlightDay ?? null;

  const overlayLabel = loading
    ? "Loading…"
    : dynamic && trend
      ? trendOverlayLabel(trend)
      : monthLabel
        ? formatMonthOverlay(monthNewLeads, monthLabel)
        : "";

  const changePeriod = (next: TrendPeriod) => {
    if (next === period) return;
    setPeriod(next);
    // Keep looking at the same time: the month that contains the week, and vice versa.
    setAnchor((current) => (next === "month" ? `${current.slice(0, 7)}-01` : current));
  };

  if (!isClient) return <div className="h-full w-full min-h-45" />;

  const navButton =
    "rounded-md p-1 text-gray-300 hover:text-white disabled:opacity-30 disabled:hover:text-gray-300";

  return (
    <div className="se-chart rounded-3xl p-6 border-gray-100 flex-1 min-w-0 sm:min-w-75">
      {dynamic ? (
        <div className="mb-2 flex flex-wrap items-center gap-2 px-2 text-[11px]">
          <div role="group" aria-label="Trend period" className="inline-flex overflow-hidden rounded-lg border border-white/20">
            {(["week", "month"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={period === option}
                onClick={() => changePeriod(option)}
                className={`px-2.5 py-0.5 font-medium capitalize ${
                  period === option ? "bg-[#2ae9c9] text-[#062a30]" : "text-gray-300 hover:text-white"
                }`}
              >
                {option}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              aria-label={period === "week" ? "Previous week" : "Previous month"}
              disabled={Boolean(trend?.earliest_date && trend.start <= trend.earliest_date)}
              onClick={() => setAnchor((current) => shiftTrendAnchor(current, period, -1))}
              className={navButton}
            >
              <ChevronLeft size={14} />
            </button>
            <span className="min-w-28 text-center font-semibold text-gray-200">{trend?.label ?? "…"}</span>
            <button
              type="button"
              aria-label={period === "week" ? "Next week" : "Next month"}
              disabled={!trend?.has_next}
              onClick={() => setAnchor((current) => shiftTrendAnchor(current, period, 1))}
              className={navButton}
            >
              <ChevronRight size={14} />
            </button>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/20 px-2 py-0.5 text-gray-300 hover:text-white">
            <CalendarDays size={12} aria-hidden />
            <span className="sr-only">{period === "week" ? "Pick a date" : "Pick a month"}</span>
            {period === "week" ? (
              <input
                type="date"
                aria-label="Pick a date"
                value={anchor}
                max={todayKey()}
                onChange={(event) => event.target.value && setAnchor(event.target.value)}
                className="w-30 bg-transparent text-[11px] outline-none [color-scheme:dark]"
              />
            ) : (
              <input
                type="month"
                aria-label="Pick a month"
                value={toMonthInputValue(anchor)}
                max={todayKey().slice(0, 7)}
                onChange={(event) => event.target.value && setAnchor(fromMonthInputValue(event.target.value))}
                className="w-34 bg-transparent text-[11px] outline-none [color-scheme:dark]"
              />
            )}
          </label>

          {trend && !trend.is_current ? (
            <button
              type="button"
              onClick={() => setAnchor(todayKey())}
              className="ml-auto font-semibold text-[#2ae9c9] hover:underline"
            >
              {period === "week" ? "This week" : "This month"}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center justify-between mb-1 px-2">
        {labelIndexes.map((index) => (
          <span key={`${points[index]?.key}-${index}`} className="text-[11px] text-gray-400 font-medium">
            {points[index]?.label}
          </span>
        ))}
      </div>

      <div className="h-32.5 w-full relative">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={points} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
            <defs>
              <linearGradient id="crmGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2ae9c9" stopOpacity={0.2} />
                <stop offset="100%" stopColor="#2ae9c9" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <XAxis dataKey="key" hide />
            <YAxis hide domain={[0, (dataMax: number) => Math.max(4, Math.ceil(dataMax * 1.25))]} />
            <Tooltip
              contentStyle={{
                fontSize: 11,
                borderRadius: 8,
                border: "none",
                boxShadow: "0 2px 8px rgba(0,0,0,0.1)",
                padding: "6px 10px",
              }}
              // The card sets white text; without these the date title is white on white.
              labelStyle={{ color: "#0B1215", fontWeight: 600, marginBottom: 2 }}
              itemStyle={{ color: "#0F766E", padding: 0 }}
              separator=": "
              labelFormatter={(_, payload) => {
                const date = payload?.[0]?.payload?.date as string | undefined;
                return date ? trendPointTitle(date) : "";
              }}
              formatter={(value) => [`${value}`, Number(value) === 1 ? "Lead" : "Leads"]}
            />
            {highlightKey ? (
              <ReferenceLine x={highlightKey} stroke="#94A3B8" strokeDasharray="4 4" strokeWidth={1} />
            ) : null}
            <Area
              type="monotone"
              dataKey="value"
              stroke="#2ae9c9"
              strokeWidth={2.5}
              fillOpacity={1}
              fill="url(#crmGradient)"
              dot={false}
              activeDot={{ r: 5, fill: "#2ae9c9", strokeWidth: 2, stroke: "white" }}
            />
          </AreaChart>
        </ResponsiveContainer>

        {overlayLabel ? (
          <div className="absolute top-2 right-[28%] flex flex-col items-center pointer-events-none">
            <span className="text-[9px] text-gray-400 bg-white/90 px-1.5 py-0.5 rounded whitespace-nowrap">
              {overlayLabel}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
