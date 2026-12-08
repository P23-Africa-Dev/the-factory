"use client";

import { useState } from "react";
import { Loader2, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { SettingsSectionCard } from "@/components/settings/settings-section-card";
import { useSettingsAccess } from "@/hooks/use-settings-access";
import { LeadFieldsManager } from "@/components/crm/lead-fields-manager";
import { LabelManagerModal, PipelineManagerModal } from "@/components/crm/crm-toolbar-modals";
import { useCrmLabels, useCrmPipelines, useCrmPreferences, useUpdateCrmSettings } from "@/hooks/use-crm";

export function CrmSettingsPanel() {
  const { companyId, role } = useSettingsAccess();
  // Only owners and admins may switch bulk import; supervisors see the state.
  const canToggleImport = role === "owner" || role === "admin";
  const [showPipelines, setShowPipelines] = useState(false);
  const [showLabels, setShowLabels] = useState(false);
  const [selectedPipelineId, setSelectedPipelineId] = useState<number | null>(null);

  const { data: pipelines = [], isLoading: loadingPipelines } = useCrmPipelines(
    companyId ?? undefined,
    "/admin",
  );
  const { data: labels = [], isLoading: loadingLabels } = useCrmLabels(
    companyId ?? undefined,
    "/admin",
  );
  const { data: preferences } = useCrmPreferences(companyId ?? undefined, "/admin");
  const updateSettings = useUpdateCrmSettings("/admin");
  const importEnabled = preferences?.bulk_import_enabled !== false;

  const toggleImport = () => {
    if (!companyId || !canToggleImport) return;
    const next = !importEnabled;
    updateSettings.mutate(
      { company_id: companyId, bulk_import_enabled: next },
      {
        onSuccess: () => toast.success(next ? "Bulk import turned on" : "Bulk import turned off"),
        onError: (error: unknown) =>
          toast.error(error instanceof Error ? error.message : "Couldn't update bulk import."),
      },
    );
  };

  if (!companyId) return null;

  return (
    <>
      <SettingsSectionCard
        title="CRM"
        description="Configure pipelines, stages, lead labels, and custom lead fields"
        scope="organization"
      >
        {loadingPipelines || loadingLabels ? (
          <div className="flex justify-center py-10">
            <Loader2 className="animate-spin text-gray-400" size={24} />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border border-gray-100">
                <p className="text-[13px] font-bold text-dash-dark">Pipelines</p>
                <p className="text-[12px] text-gray-500 mt-1">
                  {pipelines.length} pipeline{pipelines.length === 1 ? "" : "s"} configured
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPipelineId(pipelines[0]?.id ?? null);
                    setShowPipelines(true);
                  }}
                  className="mt-3 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 text-[12px] font-semibold text-gray-700"
                >
                  <Settings2 size={14} />
                  Manage pipelines
                </button>
              </div>
              <div className="p-4 rounded-xl border border-gray-100">
                <p className="text-[13px] font-bold text-dash-dark">Stage labels</p>
                <p className="text-[12px] text-gray-500 mt-1">
                  {labels.length} label{labels.length === 1 ? "" : "s"} configured
                </p>
                <button
                  type="button"
                  onClick={() => setShowLabels(true)}
                  className="mt-3 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 text-[12px] font-semibold text-gray-700"
                >
                  <Settings2 size={14} />
                  Manage labels
                </button>
              </div>
            </div>
            <div className="flex items-center gap-4 rounded-xl border border-gray-100 p-4">
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-bold text-dash-dark">Bulk import</p>
                <p className="mt-1 text-[12px] text-gray-500">
                  Let everyone in your organisation import leads from a file. Export is not affected.
                </p>
                {!canToggleImport ? (
                  <p className="mt-1 text-[11px] text-gray-400">Only owners and admins can change this.</p>
                ) : null}
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={importEnabled}
                aria-label="Bulk import"
                disabled={!canToggleImport || updateSettings.isPending || !preferences}
                onClick={toggleImport}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                  importEnabled ? "bg-dash-dark" : "bg-gray-300"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${
                    importEnabled ? "left-[22px]" : "left-0.5"
                  }`}
                />
              </button>
            </div>
            <div className="rounded-xl border border-gray-100 p-4">
              <p className="text-[13px] font-bold text-dash-dark">Lead fields</p>
              <p className="mt-1 text-[12px] text-gray-500">
                Custom columns shared across lead create, import, and the leads list. Agent proposals stay pending until approved.
              </p>
              <div className="mt-4">
                <LeadFieldsManager companyId={companyId} />
              </div>
            </div>
          </div>
        )}
      </SettingsSectionCard>

      {showPipelines && (
        <PipelineManagerModal
          companyId={companyId}
          apiBasePath="/admin"
          pipelines={pipelines}
          selectedPipelineId={selectedPipelineId}
          onSelectPipeline={setSelectedPipelineId}
          onClose={() => setShowPipelines(false)}
        />
      )}
      {showLabels && (
        <LabelManagerModal
          companyId={companyId}
          apiBasePath="/admin"
          labels={labels}
          onClose={() => setShowLabels(false)}
        />
      )}
    </>
  );
}
