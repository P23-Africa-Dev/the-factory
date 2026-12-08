import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LeadsChart } from "./crm-summary-cards";
import type { CrmLeadsTrend } from "@/lib/api/crm";

const calls: Array<Record<string, unknown>> = [];
let trend: CrmLeadsTrend | undefined;

vi.mock("@/hooks/use-crm", () => ({
  useCrmLeadsTrend: (params: Record<string, unknown>) => {
    calls.push(params);
    return { data: trend, isLoading: false };
  },
}));

function weekTrend(overrides: Partial<CrmLeadsTrend> = {}): CrmLeadsTrend {
  const labels = ["Mon", "Tues", "Weds", "Thurs", "Fri", "Sat", "Sun"];
  return {
    period: "week",
    start: "2026-11-30",
    end: "2026-12-06",
    label: "30 Nov to 6 Dec 2026",
    points: labels.map((label, index) => ({ date: `2026-12-0${index}`, label, value: index === 1 ? 3 : 0, is_future: index > 2 })),
    total: 3,
    highlight_date: "2026-12-01",
    is_current: true,
    has_next: false,
    earliest_date: "2026-01-05",
    ...overrides,
  };
}

const lastCall = () => calls[calls.length - 1];

describe("LeadsChart with week / month navigation", () => {
  beforeEach(() => {
    calls.length = 0;
    trend = weekTrend();
  });

  it("keeps the weekday row and shows the period and pill", () => {
    render(<LeadsChart companyId={7} apiBasePath="/admin" filters={{ pipeline_id: 3 }} />);
    for (const label of ["Mon", "Tues", "Weds", "Thurs", "Fri", "Sat", "Sun"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getByText("30 Nov to 6 Dec 2026")).toBeTruthy();
    expect(screen.getByText("3 new leads this week")).toBeTruthy();
    expect(lastCall()).toMatchObject({ company_id: 7, pipeline_id: 3, period: "week" });
    // No "This week" shortcut, and no next period, on the current week.
    expect(screen.queryByRole("button", { name: "This week" })).toBeNull();
    expect((screen.getByRole("button", { name: "Next week" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("steps back a week and offers a way back to this week", () => {
    render(<LeadsChart companyId={7} />);
    const before = String(lastCall().date);
    fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
    const after = String(lastCall().date);
    const days = (Date.parse(before) - Date.parse(after)) / 86_400_000;
    expect(days).toBe(7);

    trend = weekTrend({ is_current: false, has_next: true, label: "23 to 29 Nov 2026", start: "2026-11-23" });
    fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
    expect(screen.getByText("23 to 29 Nov 2026")).toBeTruthy();
    expect(screen.getByText("3 new leads in the week of 23 Nov")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "This week" }));
    expect(lastCall().date).toBe(before);
  });

  it("switches to month view with evenly spaced day labels", () => {
    render(<LeadsChart companyId={7} />);
    trend = {
      ...weekTrend(),
      period: "month",
      start: "2026-10-01",
      end: "2026-10-31",
      label: "October 2026",
      points: Array.from({ length: 31 }, (_, index) => ({
        date: `2026-10-${String(index + 1).padStart(2, "0")}`,
        label: String(index + 1),
        value: index % 3,
        is_future: false,
      })),
      total: 30,
      is_current: false,
      has_next: true,
    };
    fireEvent.click(screen.getByRole("button", { name: "month" }));
    expect(lastCall().period).toBe("month");
    expect(String(lastCall().date)).toMatch(/-01$/);
    for (const label of ["1", "6", "11", "16", "21", "26", "31"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getByText("30 new leads in October")).toBeTruthy();
    expect(screen.getByRole("button", { name: "This month" })).toBeTruthy();
  });

  it("jumps to a picked date", () => {
    render(<LeadsChart companyId={7} />);
    fireEvent.change(screen.getByLabelText("Pick a date"), { target: { value: "2026-08-12" } });
    expect(lastCall().date).toBe("2026-08-12");
  });

  it("still renders the static week when no company is given", () => {
    render(<LeadsChart monthNewLeads={37} monthLabel="December" />);
    expect(screen.queryByRole("group", { name: "Trend period" })).toBeNull();
    expect(screen.getByText("37 New Leads in December")).toBeTruthy();
  });
});
