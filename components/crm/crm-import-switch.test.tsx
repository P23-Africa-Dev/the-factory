import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CrmImportExportButton } from "./crm-import-export-button";
import { CrmSettingsPanel } from "@/components/settings/organization/crm-settings-panel";

let preferences: { bulk_import_enabled?: boolean } | undefined = { bulk_import_enabled: true };
let role = "owner";
const mutate = vi.fn();

vi.mock("@/hooks/use-crm", () => ({
  useCrmPreferences: () => ({ data: preferences }),
  useUpdateCrmSettings: () => ({ mutate, isPending: false }),
  useCrmPipelines: () => ({ data: [], isLoading: false }),
  useCrmLabels: () => ({ data: [], isLoading: false }),
}));

vi.mock("@/hooks/use-settings-access", () => ({
  useSettingsAccess: () => ({ companyId: 7, role }),
}));

vi.mock("@/components/crm/import-leads-wizard", () => ({
  ImportLeadsWizard: () => <div>Import wizard</div>,
}));
vi.mock("@/components/crm/export-leads-dialog", () => ({
  ExportLeadsDialog: () => <div>Export dialog</div>,
}));
vi.mock("@/components/crm/lead-fields-manager", () => ({ LeadFieldsManager: () => null }));
vi.mock("@/components/crm/crm-toolbar-modals", () => ({ LabelManagerModal: () => null, PipelineManagerModal: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function openMenu() {
  render(<CrmImportExportButton companyId={7} apiBasePath="/admin" pipelines={[]} labels={[]} />);
  fireEvent.click(screen.getByRole("button", { name: /Import \/ Export/ }));
}

describe("CRM bulk import switch", () => {
  beforeEach(() => {
    mutate.mockReset();
    preferences = { bulk_import_enabled: true };
    role = "owner";
  });

  it("offers Import leads when bulk import is on", () => {
    openMenu();
    fireEvent.click(screen.getByRole("button", { name: "Import leads" }));
    expect(screen.getByText("Import wizard")).toBeTruthy();
  });

  it("hides Import leads but keeps Export when bulk import is off", () => {
    preferences = { bulk_import_enabled: false };
    openMenu();
    expect(screen.queryByRole("button", { name: "Import leads" })).toBeNull();
    expect(screen.getByText("Import is turned off by your organisation")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Export leads" }));
    expect(screen.getByText("Export dialog")).toBeTruthy();
  });

  it("lets owners and admins switch bulk import", () => {
    for (const current of ["owner", "admin"]) {
      role = current;
      mutate.mockReset();
      const { unmount } = render(<CrmSettingsPanel />);
      const toggle = screen.getByRole("switch", { name: "Bulk import" });
      expect(toggle.getAttribute("aria-checked")).toBe("true");
      fireEvent.click(toggle);
      expect(mutate).toHaveBeenCalledWith({ company_id: 7, bulk_import_enabled: false }, expect.anything());
      unmount();
    }
  });

  it("shows the state to supervisors but doesn't let them change it", () => {
    role = "supervisor";
    preferences = { bulk_import_enabled: false };
    render(<CrmSettingsPanel />);
    const toggle = screen.getByRole("switch", { name: "Bulk import" }) as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("Only owners and admins can change this.")).toBeTruthy();
    fireEvent.click(toggle);
    expect(mutate).not.toHaveBeenCalled();
  });
});
