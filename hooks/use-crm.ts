"use client";

import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { getAuthTokenFromDocument } from "@/lib/auth/session";
import { hasActiveApiSession } from "@/lib/auth/support-session";
import {
    addLeadActivity,
    addLeadNote,
    createCrmLabel,
    deleteCrmLabel,
    createCrmPipeline,
    deleteCrmPipeline,
    createLead,
    bulkDeleteLeads,
    deleteLead,
    downloadCrmLeadsExport,
    getAgentUploadsOverview,
    getCrmLeadsAnalytics,
    getCrmPreferences,
    getLead,
    getLeadPipeline,
    importCrmLeads,
    getCrmLeadsTrend,
    updateCrmSettings,
    getDuplicateLeadGroups,
    mergeDuplicateLeads,
    getLeadCompanyGroups,
    mergeLeadsByCompany,
    listCrmLabels,
    listLeadFields,
    createLeadField,
    updateLeadField,
    reviewLeadField,
    deleteLeadField,
    reorderLeadFields,
    listCrmAssignees,
    listCrmPipelines,
    listLeads,
    previewImportCrmLeads,
    previewLeadMerge,
    applyLeadMerge,
    suggestLeadDuplicates,
    reorderCrmLabels,
    setCompanyDefaultCrmPipeline,
    setPreferredCrmPipeline,
    type CrmLabel,
    type CrmPipeline,
    type LeadFieldDefinition,
    type CreateLeadFieldPayload,
    type UpdateLeadFieldPayload,
    type CrmPreferences,
    type CrmAssignee,
    type ExportLeadsParams,
    type ImportLeadsPayload,
    updateLead,
    updateCrmLabel,
    updateCrmPipeline,
    type AddLeadActivityPayload,
    type AddLeadNotePayload,
    type AgentUploadOverview,
    type ApiLeadStatus,
    type ApiRoleBasePath,
    type CrmLeadsAnalytics,
    type CrmLeadsAnalyticsParams,
    type CrmLeadsTrend,
    type CrmLeadsTrendParams,
    type CreateLeadPayload,
    type LeadDuplicateField,
    type LeadDuplicateMatch,
    type LeadActivity,
    type LeadApiItem,
    type LeadNote,
    type ListLeadsParams,
    type PaginationData,
    type PipelineSnapshot,
    type UpdateLeadPayload,
} from "@/lib/api/crm";
import { SAVED_LOCATION_KEYS } from "@/hooks/use-saved-locations";
import { mergeLeadPages } from "@/lib/crm/lead-visibility";

export const CRM_KEYS = {
    all: ["crm"] as const,
    list: (params: ListLeadsParams, basePath: ApiRoleBasePath) =>
        ["crm", "leads", basePath, params] as const,
    detail: (
        leadId: number | string,
        companyId: number | string | undefined,
        basePath: ApiRoleBasePath
    ) => ["crm", "lead", basePath, leadId, companyId] as const,
    pipeline: (companyId: number | string | undefined, basePath: ApiRoleBasePath) =>
        ["crm", "pipeline", basePath, companyId] as const,
    pipelines: (companyId: number | string | undefined, basePath: ApiRoleBasePath) =>
        ["crm", "pipelines", basePath, companyId] as const,
    labels: (companyId: number | string | undefined, basePath: ApiRoleBasePath) =>
        ["crm", "labels", basePath, companyId] as const,
    leadFields: (companyId: number | string | undefined, basePath: ApiRoleBasePath) =>
        ["crm", "lead-fields", basePath, companyId] as const,
    agentUploadsOverview: (companyId: number | string | undefined, basePath: ApiRoleBasePath) =>
        ["crm", "agent-uploads-overview", basePath, companyId] as const,
    leadsAnalytics: (params: CrmLeadsAnalyticsParams, basePath: ApiRoleBasePath) =>
        ["crm", "leads-analytics", basePath, params] as const,
    preferences: (companyId: number | string | undefined, basePath: ApiRoleBasePath) =>
        ["crm", "preferences", basePath, companyId] as const,
    assignees: (companyId: number | string | undefined, basePath: ApiRoleBasePath) =>
        ["crm", "assignees", basePath, companyId] as const,
};

export type LeadsResult = {
    leads: LeadApiItem[];
    pagination: PaginationData;
};

export function useCrmAssignees(
    companyId?: number | string,
    basePath: ApiRoleBasePath = "/admin",
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useQuery({
        queryKey: CRM_KEYS.assignees(companyId, basePath),
        queryFn: async (): Promise<CrmAssignee[]> =>
            (await listCrmAssignees(companyId!, token, basePath)).data.items,
        enabled: hasActiveApiSession(token) && companyId != null && (basePath === "/admin" || basePath === "/agent"),
        staleTime: 1000 * 60 * 5,
    });
}

export function useLeads(
    params: ListLeadsParams = {},
    basePath: ApiRoleBasePath = "/admin"
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useQuery({
        queryKey: CRM_KEYS.list(params, basePath),
        queryFn: async (): Promise<LeadsResult> => {
            const res = await listLeads(params, token, basePath);
            return {
                leads: res.data.items,
                pagination: res.data.pagination,
            };
        },
        enabled: hasActiveApiSession(token) && !!params.company_id,
        staleTime: 1000 * 60 * 2,
        placeholderData: (previousData) => previousData,
    });
}

export type LeadStageDefinition = {
    id: ApiLeadStatus | "__uncategorized__";
    title: string;
    color: string;
};

export type LeadStagePage = LeadStageDefinition & {
    leads: LeadApiItem[];
    loaded: number;
    total: number;
    hasMore: boolean;
    isLoading: boolean;
    isFetchingMore: boolean;
};

const EMPTY_STAGE_PAGE_COUNTS: Record<string, number> = {};

export function useLeadStagePages(
    stages: LeadStageDefinition[],
    params: Omit<ListLeadsParams, "status" | "page" | "uncategorized">,
    basePath: ApiRoleBasePath = "/admin",
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";
    const [pageState, setPageState] = useState<{
        key: string;
        counts: Record<string, number>;
    }>({ key: "", counts: {} });
    const resetKey = JSON.stringify([stages.map((stage) => stage.id), params, basePath]);
    const pageCounts = pageState.key === resetKey ? pageState.counts : EMPTY_STAGE_PAGE_COUNTS;

    const specs = useMemo(
        () =>
            stages.flatMap((stage) => {
                const pageCount = pageCounts[stage.id] ?? 1;
                return Array.from({ length: pageCount }, (_, index) => {
                    const page = index + 1;
                    const queryParams: ListLeadsParams = {
                        ...params,
                        page,
                        per_page: params.per_page ?? 20,
                        status: stage.id === "__uncategorized__" ? undefined : stage.id,
                        uncategorized: stage.id === "__uncategorized__",
                    };
                    return { stageId: stage.id, page, queryParams };
                });
            }),
        [pageCounts, params, stages],
    );

    const queries = useQueries({
        queries: specs.map((spec) => ({
            queryKey: CRM_KEYS.list(spec.queryParams, basePath),
            queryFn: async (): Promise<LeadsResult> => {
                const response = await listLeads(spec.queryParams, token, basePath);
                return {
                    leads: response.data.items,
                    pagination: response.data.pagination,
                };
            },
            enabled: hasActiveApiSession(token) && !!params.company_id,
            staleTime: 1000 * 60 * 2,
            placeholderData: (previousData: LeadsResult | undefined) => previousData,
        })),
    });

    // Stabilize against useQueries identity churn: only rebuild when data/status changes.
    const querySignature = queries
        .map((query) => {
            const leads = query.data?.leads ?? [];
            const leadKey = leads
                .map((lead) => `${lead.id}:${lead.status ?? ""}:${lead.updated_at ?? ""}`)
                .join(",");
            return [
                query.dataUpdatedAt,
                query.fetchStatus,
                query.status,
                query.isLoading,
                query.isFetching,
                query.data?.pagination.total ?? 0,
                leadKey,
            ].join(":");
        })
        .join("|");

    const stagePages = useMemo(() => {
        return stages.map((stage): LeadStagePage => {
            const stageResults = specs
                .map((spec, index) => ({ spec, query: queries[index] }))
                .filter(({ spec }) => spec.stageId === stage.id)
                .sort((left, right) => left.spec.page - right.spec.page);
            const leads = mergeLeadPages(
                stageResults.map(({ query }) => query.data?.leads ?? []),
            );
            const total = stageResults[0]?.query.data?.pagination.total ?? 0;
            const pageCount = pageCounts[stage.id] ?? 1;

            return {
                ...stage,
                leads,
                loaded: leads.length,
                total,
                hasMore: leads.length < total,
                isLoading: stageResults.some(({ query }) => query.isLoading),
                isFetchingMore:
                    pageCount > 1 &&
                    Boolean(stageResults.find(({ spec }) => spec.page === pageCount)?.query.isFetching),
            };
        });
        // querySignature captures meaningful query changes; queries is read from the latest render.
        // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional signature-based memo
    }, [stages, specs, pageCounts, querySignature]);

    const loadMore = useCallback(
        (stageId: LeadStageDefinition["id"]) => {
            setPageState((current) => {
                const counts = current.key === resetKey ? current.counts : {};
                return {
                    key: resetKey,
                    counts: {
                        ...counts,
                        [stageId]: (counts[stageId] ?? 1) + 1,
                    },
                };
            });
        },
        [resetKey, setPageState],
    );

    // A new search or filter is a new set of queries with nothing cached yet. Keep showing the
    // last loaded board until it arrives, so only the first load counts as "loading".
    // Compared by content, not identity: `stagePages` is rebuilt whenever the caller passes new params.
    const [settled, setSettled] = useState<{ signature: string; stages: LeadStagePage[] } | null>(null);
    const isPending = stagePages.some((stage) => stage.isLoading);
    const signature = `${resetKey}#${querySignature}`;
    if (!isPending && settled?.signature !== signature) {
        setSettled({ signature, stages: stagePages });
    }
    const settledStages = settled?.stages ?? null;
    const isRefreshing = isPending || queries.some((query, index) => query.isFetching && specs[index]?.page === 1);

    return useMemo(
        () => ({
            stages: isPending && settledStages ? settledStages : stagePages,
            isLoading: isPending && !settledStages,
            isRefreshing,
            loadMore,
        }),
        [isPending, settledStages, stagePages, isRefreshing, loadMore],
    );
}

export function useLeadPipeline(
    companyId: number | string | undefined,
    basePath: ApiRoleBasePath = "/admin"
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useQuery({
        queryKey: CRM_KEYS.pipeline(companyId, basePath),
        queryFn: async (): Promise<PipelineSnapshot> => {
            const res = await getLeadPipeline({ company_id: companyId }, token, basePath);
            return res.data;
        },
        enabled: hasActiveApiSession(token) && !!companyId,
        staleTime: 1000 * 60 * 2,
    });
}

export function useLead(
    leadId: number | string,
    companyId?: number | string,
    basePath: ApiRoleBasePath = "/admin"
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useQuery({
        queryKey: CRM_KEYS.detail(leadId, companyId, basePath),
        queryFn: async (): Promise<LeadApiItem> => {
            const res = await getLead(leadId, { company_id: companyId }, token, basePath);
            return res.data.lead;
        },
        enabled: hasActiveApiSession(token) && !!leadId,
        staleTime: 1000 * 60 * 2,
    });
}

export function useCrmPipelines(
    companyId: number | string | undefined,
    basePath: ApiRoleBasePath = "/admin"
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useQuery({
        queryKey: CRM_KEYS.pipelines(companyId, basePath),
        queryFn: async (): Promise<CrmPipeline[]> => {
            const res = await listCrmPipelines({ company_id: companyId }, token, basePath);
            return res.data.items;
        },
        enabled: hasActiveApiSession(token) && !!companyId,
        staleTime: 1000 * 60 * 2,
    });
}

export function useCrmPreferences(
    companyId: number | string | undefined,
    basePath: ApiRoleBasePath = "/admin"
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useQuery({
        queryKey: CRM_KEYS.preferences(companyId, basePath),
        queryFn: async (): Promise<CrmPreferences> => {
            const res = await getCrmPreferences({ company_id: companyId }, token, basePath);
            return res.data;
        },
        enabled: hasActiveApiSession(token) && !!companyId,
        staleTime: 1000 * 60 * 2,
    });
}

/** Duplicate lead groups (same email or phone). Page 1 also carries counts for every lead. */
export function useDuplicateLeadGroups(
    params: { company_id?: number | string; pipeline_id?: number | string | null; page?: number; per_page?: number },
    basePath: ApiRoleBasePath = "/admin",
    enabled = true,
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useQuery({
        queryKey: [...CRM_KEYS.all, "duplicates", basePath, params],
        queryFn: async () => {
            const res = await getDuplicateLeadGroups(
                { ...params, company_id: params.company_id as number | string },
                token,
                basePath,
            );
            return res.data;
        },
        enabled: enabled && hasActiveApiSession(token) && params.company_id != null,
        staleTime: 1000 * 60,
        placeholderData: keepPreviousData,
    });
}

export function useMergeDuplicateLeads(basePath: ApiRoleBasePath = "/admin") {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: (payload: { company_id: number | string; lead_ids: number[] }) =>
            mergeDuplicateLeads(payload, token, basePath),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
            queryClient.invalidateQueries({ queryKey: ["dashboard"] });
        },
    });
}

/** Owners/admins: organisation-wide CRM settings (bulk import on/off). */
export function useUpdateCrmSettings(basePath: ApiRoleBasePath = "/admin") {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: (payload: { company_id: number | string; bulk_import_enabled?: boolean }) =>
            updateCrmSettings(payload, token, basePath),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
        },
    });
}

export function useSetPreferredCrmPipeline(basePath: ApiRoleBasePath = "/admin") {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: (payload: { company_id: number | string; pipeline_id: number | string }) =>
            setPreferredCrmPipeline(payload, token, basePath),
        onSuccess: (res, variables) => {
            if (res.data) {
                queryClient.setQueryData(
                    CRM_KEYS.preferences(variables.company_id, basePath),
                    res.data
                );
            }
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
        },
    });
}

export function useSetCompanyDefaultCrmPipeline(basePath: ApiRoleBasePath = "/admin") {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({
            pipelineId,
            payload,
        }: {
            pipelineId: number | string;
            payload: { company_id?: number | string };
        }) => setCompanyDefaultCrmPipeline(pipelineId, payload, token, basePath),
        onSuccess: (_res, variables) => {
            if (variables.payload.company_id) {
                queryClient.setQueryData(
                    CRM_KEYS.preferences(variables.payload.company_id, basePath),
                    (old: CrmPreferences | undefined) => ({
                        preferred_pipeline_id: old?.preferred_pipeline_id ?? null,
                        company_default_pipeline_id: Number(variables.pipelineId),
                    })
                );
                queryClient.setQueryData(
                    CRM_KEYS.pipelines(variables.payload.company_id, basePath),
                    (old: CrmPipeline[] | undefined) => {
                        if (!old) return old;
                        return old.map((p) => ({
                            ...p,
                            is_default: p.id === Number(variables.pipelineId),
                        }));
                    }
                );
            }
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
        },
    });
}

export function useCrmLabels(
    companyId: number | string | undefined,
    basePath: ApiRoleBasePath = "/admin"
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useQuery({
        queryKey: CRM_KEYS.labels(companyId, basePath),
        queryFn: async (): Promise<CrmLabel[]> => {
            const res = await listCrmLabels({ company_id: companyId }, token, basePath);
            return res.data.items;
        },
        enabled: hasActiveApiSession(token) && !!companyId,
        staleTime: 1000 * 60 * 2,
    });
}

export function useLeadFields(
    companyId: number | string | undefined,
    basePath: ApiRoleBasePath = "/admin",
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useQuery({
        queryKey: CRM_KEYS.leadFields(companyId, basePath),
        queryFn: async (): Promise<LeadFieldDefinition[]> => {
            const res = await listLeadFields({ company_id: companyId }, token, basePath);
            return res.data.items;
        },
        enabled: hasActiveApiSession(token) && !!companyId,
        staleTime: 1000 * 60,
    });
}

export function useCreateLeadField(
    options?: { onSuccess?: (field: LeadFieldDefinition) => void },
    basePath: ApiRoleBasePath = "/admin",
) {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: (payload: CreateLeadFieldPayload) => createLeadField(payload, token, basePath),
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
            options?.onSuccess?.(res.data.field);
        },
    });
}

export function useUpdateLeadField(
    options?: { onSuccess?: (field: LeadFieldDefinition) => void },
    basePath: ApiRoleBasePath = "/admin",
) {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({ fieldId, payload }: { fieldId: number | string; payload: UpdateLeadFieldPayload }) =>
            updateLeadField(fieldId, payload, token, basePath),
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
            options?.onSuccess?.(res.data.field);
        },
    });
}

export function useReviewLeadField(
    options?: { onSuccess?: (field: LeadFieldDefinition) => void },
    basePath: ApiRoleBasePath = "/admin",
) {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({
            fieldId,
            action,
            payload,
        }: {
            fieldId: number | string;
            action: "approve" | "decline" | "archive" | "restore";
            payload: { company_id?: number | string; reason?: string };
        }) => reviewLeadField(fieldId, action, payload, token, basePath),
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
            options?.onSuccess?.(res.data.field);
        },
    });
}

export function useDeleteLeadField(
    options?: { onSuccess?: () => void },
    basePath: ApiRoleBasePath = "/admin",
) {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({
            fieldId,
            payload,
        }: {
            fieldId: number | string;
            payload: { company_id?: number | string };
        }) => deleteLeadField(fieldId, payload, token, basePath),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
            options?.onSuccess?.();
        },
    });
}

export function useReorderLeadFields(
    options?: { onSuccess?: (fields: LeadFieldDefinition[]) => void },
    basePath: ApiRoleBasePath = "/admin",
) {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: (payload: { company_id: number | string; ordered_ids: Array<number | string> }) =>
            reorderLeadFields(payload, token, basePath),
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
            options?.onSuccess?.(res.data.items);
        },
    });
}

export function useAgentUploadsOverview(
    companyId: number | string | undefined,
    basePath: ApiRoleBasePath = "/admin"
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useQuery({
        queryKey: CRM_KEYS.agentUploadsOverview(companyId, basePath),
        queryFn: async (): Promise<AgentUploadOverview> => {
            const res = await getAgentUploadsOverview({ company_id: companyId }, token, basePath);
            return res.data;
        },
        enabled: hasActiveApiSession(token) && !!companyId,
        staleTime: 1000 * 60,
    });
}

export function useCrmLeadsAnalytics(
    params: CrmLeadsAnalyticsParams = {},
    basePath: ApiRoleBasePath = "/admin"
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useQuery({
        queryKey: CRM_KEYS.leadsAnalytics(params, basePath),
        queryFn: async (): Promise<CrmLeadsAnalytics> => {
            const res = await getCrmLeadsAnalytics(params, token, basePath);
            return res.data;
        },
        enabled: hasActiveApiSession(token) && !!params.company_id,
        staleTime: 1000 * 60,
        // Keep the cards steady while a new search or filter loads.
        placeholderData: keepPreviousData,
    });
}

/** Leads trend for the CRM chart: one week or month, any period in the past. */
export function useCrmLeadsTrend(
    params: CrmLeadsTrendParams,
    basePath: ApiRoleBasePath = "/admin",
    enabled = true,
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useQuery({
        queryKey: ["crm", "leads-trend", basePath, params] as const,
        queryFn: async (): Promise<CrmLeadsTrend> => {
            const res = await getCrmLeadsTrend(params, token, basePath);
            return res.data;
        },
        enabled: enabled && hasActiveApiSession(token) && !!params.company_id,
        staleTime: 1000 * 60,
        // Keep the line on screen while the next period loads.
        placeholderData: keepPreviousData,
    });
}

export function useCreateLead(
    options?: { onSuccess?: (lead: LeadApiItem) => void },
    basePath: ApiRoleBasePath = "/admin"
) {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: (payload: CreateLeadPayload) => createLead(payload, token, basePath),
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
            options?.onSuccess?.(res.data.lead);
        },
    });
}

export function useLeadDuplicateSuggestions(
    params: { company_id?: number | string; q: string; field: LeadDuplicateField | null; enabled?: boolean },
    basePath: ApiRoleBasePath = "/admin",
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";
    const minimum = params.field === "phone"
        ? params.q.replace(/\D/g, "").length >= 4
        : params.q.trim().length >= 2;
    const enabled = (params.enabled ?? true)
        && hasActiveApiSession(token)
        && !!params.company_id
        && !!params.field
        && minimum;

    return useQuery({
        queryKey: ["crm", "lead-suggest", basePath, params.company_id, params.field, params.q.trim()] as const,
        queryFn: async (): Promise<LeadDuplicateMatch[]> => {
            const res = await suggestLeadDuplicates({
                company_id: params.company_id as number | string,
                q: params.q.trim(),
                field: params.field as LeadDuplicateField,
            }, token, basePath);
            return res.data.matches;
        },
        enabled,
        staleTime: 10_000,
    });
}

export function usePreviewLeadMerge(basePath: ApiRoleBasePath = "/admin") {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({ leadId, payload }: { leadId: number; payload: CreateLeadPayload }) =>
            previewLeadMerge(leadId, payload, token, basePath),
    });
}

export function useApplyLeadMerge(
    options?: { onSuccess?: (lead: LeadApiItem) => void },
    basePath: ApiRoleBasePath = "/admin",
) {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({ leadId, payload }: { leadId: number; payload: CreateLeadPayload }) =>
            applyLeadMerge(leadId, payload, token, basePath),
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
            options?.onSuccess?.(res.data.lead);
        },
    });
}

export function useUpdateLead(
    options?: { onSuccess?: (lead: LeadApiItem) => void },
    basePath: ApiRoleBasePath = "/admin"
) {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({
            leadId,
            payload,
        }: {
            leadId: number | string;
            payload: UpdateLeadPayload;
        }) => updateLead(leadId, payload, token, basePath),
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
            if (res.data.lead.linked_to_map || res.data.lead.company_location_id) {
                queryClient.invalidateQueries({ queryKey: SAVED_LOCATION_KEYS.all });
            }
            options?.onSuccess?.(res.data.lead);
        },
    });
}

export function useBulkDeleteLeads(basePath: ApiRoleBasePath = "/admin") {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({ leadIds, companyId }: { leadIds: Array<number | string>; companyId: number | string | undefined }) =>
            bulkDeleteLeads(leadIds, companyId, token, basePath),
        onSettled: () => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
            queryClient.invalidateQueries({ queryKey: SAVED_LOCATION_KEYS.all });
        },
    });
}

export function useDeleteLead(
    options?: { onSuccess?: (deletedLeadId: number) => void },
    basePath: ApiRoleBasePath = "/admin"
) {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({
            leadId,
            companyId,
        }: {
            leadId: number | string;
            companyId: number | string | undefined;
        }) => deleteLead(leadId, companyId, token, basePath),
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
            // Deleting a lead unlinks any saved map location tied to it.
            queryClient.invalidateQueries({ queryKey: SAVED_LOCATION_KEYS.all });
            options?.onSuccess?.(res.data.deleted_lead_id);
        },
    });
}

export function useAddLeadNote(
    options?: { onSuccess?: (note: LeadNote) => void },
    basePath: ApiRoleBasePath = "/admin"
) {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({
            leadId,
            payload,
        }: {
            leadId: number | string;
            payload: AddLeadNotePayload;
        }) => addLeadNote(leadId, payload, token, basePath),
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
            options?.onSuccess?.(res.data.note);
        },
    });
}

export function useAddLeadActivity(
    options?: { onSuccess?: (activity: LeadActivity) => void },
    basePath: ApiRoleBasePath = "/admin"
) {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({
            leadId,
            payload,
        }: {
            leadId: number | string;
            payload: AddLeadActivityPayload;
        }) => addLeadActivity(leadId, payload, token, basePath),
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
            options?.onSuccess?.(res.data.activity);
        },
    });
}

export function useCreateCrmPipeline(basePath: ApiRoleBasePath = "/admin") {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: (payload: {
            company_id: number | string;
            name: string;
            currency_code?: string;
        }) => createCrmPipeline(payload, token, basePath),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
        },
    });
}

export function useUpdateCrmPipeline(basePath: ApiRoleBasePath = "/admin") {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({
            pipelineId,
            payload,
        }: {
            pipelineId: number | string;
            payload: {
                company_id?: number | string;
                name?: string;
                sort_order?: number;
                currency_code?: string;
            };
        }) => updateCrmPipeline(pipelineId, payload, token, basePath),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
        },
    });
}

export function useDeleteCrmPipeline(basePath: ApiRoleBasePath = "/admin") {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({
            pipelineId,
            payload,
        }: {
            pipelineId: number | string;
            payload: {
                company_id?: number | string;
                force?: boolean;
                reassign_to_pipeline_id?: number | null;
            };
        }) => deleteCrmPipeline(pipelineId, payload, token, basePath),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
        },
    });
}

export function useCreateCrmLabel(basePath: ApiRoleBasePath = "/admin") {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: (payload: { company_id: number | string; name: string; color: string; is_won?: boolean }) =>
            createCrmLabel(payload, token, basePath),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
        },
    });
}

export function useUpdateCrmLabel(basePath: ApiRoleBasePath = "/admin") {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({
            labelId,
            payload,
        }: {
            labelId: number | string;
            payload: { company_id?: number | string; name?: string; color?: string; is_won?: boolean };
        }) => updateCrmLabel(labelId, payload, token, basePath),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
        },
    });
}

export function useReorderCrmLabels(basePath: ApiRoleBasePath = "/admin") {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: (payload: { company_id: number | string; ordered_label_ids: Array<number | string> }) =>
            reorderCrmLabels(payload, token, basePath),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
        },
    });
}

export function useDeleteCrmLabel(basePath: ApiRoleBasePath = "/admin") {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: ({
            labelId,
            payload,
        }: {
            labelId: number | string;
            payload: { company_id?: number | string; force?: boolean };
        }) => deleteCrmLabel(labelId, payload, token, basePath),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
        },
    });
}

export function useImportCrmLeads(basePath: ApiRoleBasePath = "/admin") {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: (payload: ImportLeadsPayload) => importCrmLeads(payload, token, basePath),
        // Invalidate even on partial success so the kanban/list reflects imported rows.
        onSettled: () => {
            queryClient.invalidateQueries({ queryKey: CRM_KEYS.all });
        },
    });
}

/** Same-company groups among the given (just imported) leads, including older leads. */
export function useLeadCompanyGroups(
    companyId: number | string | undefined,
    leadIds: number[],
    basePath: ApiRoleBasePath = "/admin",
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";
    const sortedIds = useMemo(() => [...leadIds].sort((a, b) => a - b), [leadIds]);

    return useQuery({
        queryKey: [...CRM_KEYS.all, "company-groups", basePath, companyId, sortedIds],
        queryFn: async () => {
            const res = await getLeadCompanyGroups({ company_id: companyId as number | string, lead_ids: sortedIds }, token, basePath);
            return res.data.groups;
        },
        enabled: hasActiveApiSession(token) && companyId != null && sortedIds.length > 0,
        staleTime: Infinity,
    });
}

export function useMergeLeadsByCompany(basePath: ApiRoleBasePath = "/admin") {
    const queryClient = useQueryClient();
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: (payload: { company_id: number | string; lead_ids: number[] }) =>
            mergeLeadsByCompany(payload, token, basePath),
        onSuccess: () => {
            // Leave the open suggestions list alone; refresh boards, lists and dashboards.
            queryClient.invalidateQueries({
                predicate: (query) => {
                    const key = query.queryKey;
                    const isGroups = Array.isArray(key) && key.includes("company-groups");
                    return !isGroups;
                },
            });
        },
    });
}

export function usePreviewImportCrmLeads(basePath: ApiRoleBasePath = "/admin") {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: (payload: ImportLeadsPayload) => previewImportCrmLeads(payload, token, basePath),
    });
}

export function useCrmLeadsExport(
    basePath: ApiRoleBasePath = "/admin",
    options?: { onSuccess?: () => void; onError?: (error: Error) => void }
) {
    const token = typeof window !== "undefined" ? getAuthTokenFromDocument() : "";

    return useMutation({
        mutationFn: async (params: ExportLeadsParams) => {
            const { blob, filename } = await downloadCrmLeadsExport(params, token, basePath);
            const url = window.URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = filename;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            window.setTimeout(() => {
                window.URL.revokeObjectURL(url);
            }, 500);
        },
        onSuccess: () => {
            options?.onSuccess?.();
        },
        onError: (error: Error) => {
            options?.onError?.(error);
        },
    });
}
