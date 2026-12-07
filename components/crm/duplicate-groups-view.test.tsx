import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DuplicateGroupsView } from "./duplicate-groups-view";
import type { DuplicateLeadGroup, DuplicateLeadGroupsResult } from "@/lib/api/crm";

const mutateAsync = vi.fn();
let result: DuplicateLeadGroupsResult | undefined;
const queryParams: unknown[] = [];

vi.mock("@/hooks/use-crm", () => ({
  useDuplicateLeadGroups: (params: unknown) => {
    queryParams.push(params);
    return { data: result, isLoading: false, isError: false, isFetching: false };
  },
  useMergeDuplicateLeads: () => ({ mutateAsync, isPending: false }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function lead(id: number, name: string, oldest = false) {
  return {
    id,
    name,
    email: "ada@acme.com",
    phone: null,
    company_name: "Acme Ltd",
    status: "newly_lead",
    status_name: "New Lead",
    created_at: "2026-11-12T09:00:00Z",
    created_by: "Siro",
    is_oldest: oldest,
    matched_on: ["email" as const],
  };
}

const adaGroup: DuplicateLeadGroup = {
  key: "email:ada@acme.com",
  match: { type: "email", value: "ada@acme.com" },
  can_merge: true,
  leads: [lead(3, "Ada Obi", true), lead(7, "Ada O."), lead(9, "A. Obi")],
};

function withGroups(groups: DuplicateLeadGroup[], extra: Partial<DuplicateLeadGroupsResult> = {}): DuplicateLeadGroupsResult {
  return {
    groups,
    total_groups: groups.length,
    total_leads: groups.reduce((sum, group) => sum + group.leads.length, 0),
    page: 1,
    last_page: 1,
    per_page: 10,
    lead_counts: {},
    ...extra,
  };
}

describe("DuplicateGroupsView", () => {
  beforeEach(() => {
    mutateAsync.mockReset();
    queryParams.length = 0;
    result = withGroups([adaGroup]);
  });

  it("groups duplicates by what they share, oldest first", () => {
    render(<DuplicateGroupsView companyId={1} apiBasePath="/admin" leadBasePath="/crm/leads" />);
    expect(screen.getByText("Same email · ada@acme.com")).toBeTruthy();
    expect(screen.getByText("3 leads")).toBeTruthy();
    expect(screen.getAllByText("Oldest")).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Open" })[0].getAttribute("href")).toBe("/crm/leads/3");
  });

  it("confirms, then merges the group into the oldest lead", async () => {
    mutateAsync.mockResolvedValue({ data: { lead: { id: 3 }, merged_count: 2, merged_lead_ids: [7, 9] } });
    render(<DuplicateGroupsView companyId={1} apiBasePath="/admin" leadBasePath="/crm/leads" />);

    fireEvent.click(screen.getByRole("button", { name: /Merge into oldest/ }));
    expect(screen.getByText(/Ada O\. and A\. Obi will be merged into/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Merge 3 leads" }));

    await waitFor(() => expect(screen.getByRole("link", { name: "View" })).toBeTruthy());
    expect(mutateAsync).toHaveBeenCalledWith({ company_id: 1, lead_ids: [3, 7, 9] });
    expect(screen.getByRole("link", { name: "View" }).getAttribute("href")).toBe("/crm/leads/3");
  });

  it("tells agents without access to ask a manager", () => {
    result = withGroups([{ ...adaGroup, can_merge: false }]);
    render(<DuplicateGroupsView companyId={1} apiBasePath="/agent" leadBasePath="/agent/crm/leads" />);
    expect(screen.getByText("Ask a manager to merge")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Merge into oldest/ })).toBeNull();
  });

  it("shows an empty state when there are no duplicates", () => {
    result = withGroups([]);
    render(<DuplicateGroupsView companyId={1} apiBasePath="/admin" leadBasePath="/crm/leads" />);
    expect(screen.getByText("No duplicate leads found")).toBeTruthy();
  });

  it("pages through groups", () => {
    result = withGroups([adaGroup], { total_groups: 14, last_page: 2 });
    render(<DuplicateGroupsView companyId={1} apiBasePath="/admin" leadBasePath="/crm/leads" pipelineId={5} />);
    expect(screen.getByText("Groups 1 to 1 of 14")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next groups" }));
    expect(queryParams.at(-1)).toMatchObject({ company_id: 1, pipeline_id: 5, page: 2, per_page: 10 });
  });
});
