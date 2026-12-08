import { describe, expect, it } from "vitest";

import {
  fromMonthInputValue,
  shiftTrendAnchor,
  toMonthInputValue,
  todayKey,
  trendLabelIndexes,
  trendOverlayLabel,
  trendPointTitle,
} from "@/lib/crm-analytics";

describe("leads trend helpers", () => {
  it("moves a week back and forward by 7 days, across months and years", () => {
    expect(shiftTrendAnchor("2026-12-02", "week", -1)).toBe("2026-11-25");
    expect(shiftTrendAnchor("2026-12-30", "week", 1)).toBe("2027-01-06");
  });

  it("moves a month back and forward, landing on the 1st", () => {
    expect(shiftTrendAnchor("2026-12-31", "month", -1)).toBe("2026-11-01");
    expect(shiftTrendAnchor("2026-01-15", "month", -1)).toBe("2025-12-01");
    expect(shiftTrendAnchor("2026-11-30", "month", 1)).toBe("2026-12-01");
  });

  it("converts to and from the month picker value", () => {
    expect(toMonthInputValue("2026-10-14")).toBe("2026-10");
    expect(fromMonthInputValue("2026-10")).toBe("2026-10-01");
    expect(fromMonthInputValue("")).toBe("");
  });

  it("formats today in the viewer's calendar", () => {
    expect(todayKey(new Date(2026, 11, 2, 23, 30))).toBe("2026-12-02");
  });

  it("labels every day of a week but 7 evenly spaced days of a month", () => {
    expect(trendLabelIndexes(7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(trendLabelIndexes(31)).toEqual([0, 5, 10, 15, 20, 25, 30]);
    expect(trendLabelIndexes(30)).toEqual([0, 5, 10, 15, 19, 24, 29]);
  });

  it("words the pill for current and past weeks and months", () => {
    expect(trendOverlayLabel({ period: "week", total: 24, start: "2026-11-30", is_current: true })).toBe("24 new leads this week");
    expect(trendOverlayLabel({ period: "week", total: 1, start: "2026-11-16", is_current: false })).toBe("1 new lead in the week of 16 Nov");
    expect(trendOverlayLabel({ period: "month", total: 37, start: "2026-12-01", is_current: true })).toBe("37 new leads this month");
    expect(trendOverlayLabel({ period: "month", total: 1120, start: "2020-10-01", is_current: false })).toBe("1,120 new leads in October 2020");
  });

  it("titles tooltip points", () => {
    expect(trendPointTitle("2026-11-17")).toBe("Tue 17 Nov");
  });
});
