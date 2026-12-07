"use client";

import { apiRequest, ApiEnvelope, ApiRequestError, API_BASE_URL } from "./onboarding";
import { getSupportAwareApiTransport } from "@/lib/auth/support-session";

export type ApiRoleBasePath = "/admin" | "/agent";

export type ApiLeadStatus = string;

export type ApiLeadPriority = "high" | "medium" | "low" | "urgent";

export type LeadContact = {
    id?: number;
    name: string;
    email?: string | null;
    phone?: string | null;
    location?: string | null;
    position?: string | null;
    profile_urls?: string[] | null;
    sort_order?: number;
};

export type CrmAssignee = {
    id: number;
    name: string;
    email: string;
    role: "owner" | "admin" | "supervisor" | "agent";
};

export type LeadActor = {
    id: number;
    name: string;
    email: string;
    avatar_url?: string | null;
};

export type LeadNote = {
    id: number;
    lead_id: number;
    company_id: number;
    note: string;
    creator?: LeadActor | null;
    created_at?: string;
    updated_at?: string;
};

export type LeadActivity = {
    id: number;
    lead_id: number;
    company_id: number;
    type: string;
    title?: string | null;
    description?: string | null;
    happened_at?: string | null;
    meta?: Record<string, unknown> | null;
    creator?: LeadActor | null;
    created_at?: string;
    updated_at?: string;
};

export type LeadApiItem = {
    id: number;
    company_id: number;
    pipeline_id?: number | null;
    company_location_id?: number | null;
    linked_to_map?: boolean;
    created_by_user_id: number;
    assigned_to_user_id?: number | null;
    name: string;
    email?: string | null;
    phone?: string | null;
    location?: string | null;
    contacts?: LeadContact[];
    company_name?: string | null;
    company_email?: string | null;
    industry?: string | null;
    website?: string | null;
    position?: string | null;
    profile_urls?: string[] | null;
    source?: string | null;
    status?: ApiLeadStatus | null;
    priority?: ApiLeadPriority | null;
    budget_amount?: number | null;
    budget_currency?: string | null;
    budget?: string | null;
    next_action?: string | null;
    last_interaction?: string | null;
    last_interaction_at?: string | null;
    meta?: Record<string, unknown> | null;
    custom_fields?: LeadCustomFields | null;
    converted_at?: string | null;
    creator?: LeadActor | null;
    assignee?: LeadActor | null;
    pipeline?: {
        id: number;
        name: string;
        currency_code: string;
    } | null;
    notes?: LeadNote[];
    activities?: LeadActivity[];
    created_at?: string;
    updated_at?: string;
};

export type PaginationData = {
    next_page_url: string | null;
    prev_page_url: string | null;
    per_page: number;
    current_page?: number;
    total?: number;
    last_page?: number;
};

export type ListLeadsParams = {
    company_id?: number | string;
    status?: ApiLeadStatus;
    priority?: ApiLeadPriority;
    pipeline_id?: number | string;
    source?: string;
    search?: string;
    assigned_to_user_id?: number | string;
    /** Who added the lead. */
    created_by_user_id?: number | string;
    /** ISO instants bounding when the lead was added (inclusive). */
    created_from?: string;
    created_to?: string;
    industry?: string;
    per_page?: number;
    page?: number;
    uncategorized?: boolean;
    /** List order; the backend defaults to newest first. */
    sort?: LeadListSort;
};

export const LEAD_LIST_SORTS = [
    { value: "newest", label: "Newest first" },
    { value: "oldest", label: "Oldest first" },
    { value: "recent_activity", label: "Recent activity" },
    { value: "budget_desc", label: "Budget: high to low" },
    { value: "budget_asc", label: "Budget: low to high" },
    { value: "name_asc", label: "Name: A to Z" },
    { value: "name_desc", label: "Name: Z to A" },
    { value: "priority", label: "Priority: urgent first" },
] as const;

export type LeadListSort = (typeof LEAD_LIST_SORTS)[number]["value"];

export function isLeadListSort(value: string | null | undefined): value is LeadListSort {
    return LEAD_LIST_SORTS.some((option) => option.value === value);
}

export type LeadsListData = {
    items: LeadApiItem[];
    pagination: PaginationData;
};

export type LeadDetailData = {
    lead: LeadApiItem;
};

export type PipelineStage = {
    status: ApiLeadStatus;
    name?: string;
    color?: string;
    is_won?: boolean;
    count: number;
};

export type PipelineSnapshot = {
    total: number;
    /** Leads whose status matches no current label (stages + uncategorized = total). */
    uncategorized?: number;
    stages: PipelineStage[];
};

export type CreateLeadPayload = {
    company_id: number | string;
    pipeline_id?: number | string;
    name: string;
    email?: string | null;
    phone?: string | null;
    location?: string | null;
    contacts?: LeadContact[];
    company_name?: string | null;
    company_email?: string | null;
    industry?: string | null;
    website?: string | null;
    position?: string | null;
    profile_urls?: string[] | null;
    source?: string | null;
    status?: ApiLeadStatus;
    priority?: ApiLeadPriority;
    budget_amount?: number | null;
    budget_currency?: string | null;
    next_action?: string | null;
    last_interaction?: string | null;
    last_interaction_at?: string | null;
    assigned_to_user_id?: number | null;
    meta?: Record<string, unknown> | null;
    custom_fields?: LeadCustomFields | null;
};

export type UpdateLeadPayload = {
    company_id?: number | string;
    pipeline_id?: number | string;
    name?: string;
    email?: string | null;
    phone?: string | null;
    location?: string | null;
    contacts?: LeadContact[];
    company_name?: string | null;
    company_email?: string | null;
    industry?: string | null;
    website?: string | null;
    position?: string | null;
    profile_urls?: string[] | null;
    source?: string | null;
    status?: ApiLeadStatus;
    priority?: ApiLeadPriority;
    budget_amount?: number | null;
    budget_currency?: string | null;
    next_action?: string | null;
    last_interaction?: string | null;
    last_interaction_at?: string | null;
    assigned_to_user_id?: number | null;
    /** Saved map location this lead is linked to; null unlinks it. */
    company_location_id?: number | null;
    converted_at?: string | null;
    meta?: Record<string, unknown> | null;
    custom_fields?: LeadCustomFields | null;
};

export type AddLeadNotePayload = {
    company_id?: number | string;
    note: string;
};

export type AddLeadActivityPayload = {
    company_id?: number | string;
    type: string;
    title?: string;
    description?: string;
    happened_at?: string;
    meta?: Record<string, unknown> | null;
};

export type CrmPipeline = {
    id: number;
    company_id: number;
    name: string;
    currency_code: string;
    sort_order: number;
    is_default: boolean;
};

export type CrmLabel = {
    id: number;
    company_id: number;
    name: string;
    slug: string;
    color: string;
    sort_order: number;
    is_default: boolean;
    /** Leads in this stage count as won/converted. */
    is_won?: boolean;
};

export type LeadFieldType =
    | "text"
    | "textarea"
    | "number"
    | "date"
    | "select"
    | "multi_select"
    | "checkbox"
    | "url"
    | "phone";

export type LeadFieldStatus = "active" | "pending" | "declined" | "archived";

export type LeadFieldOption = {
    value: string;
    label: string;
};

export type LeadCustomFieldValue = string | number | boolean | string[] | null;

export type LeadCustomFields = Record<string, LeadCustomFieldValue>;

export type LeadFieldUniversalRequestStatus = "pending" | "approved" | "declined" | null;

export type LeadFieldDefinition = {
    id: number;
    company_id: number;
    key: string;
    label: string;
    description?: string | null;
    type: LeadFieldType;
    options: LeadFieldOption[];
    is_required: boolean;
    show_on_create: boolean;
    show_in_list: boolean;
    is_universal: boolean;
    universal_request_status?: LeadFieldUniversalRequestStatus;
    status: LeadFieldStatus;
    sort_order: number;
    created_by_user_id?: number | null;
    created_by?: { id: number; name: string } | null;
    reviewed_by_user_id?: number | null;
    reviewed_at?: string | null;
    decline_reason?: string | null;
    /** Pending universal requests only: leads that already carry this field. */
    usage_count?: number | null;
    created_at?: string;
    updated_at?: string;
};

export type CreateLeadFieldPayload = {
    company_id: number | string;
    label: string;
    type: LeadFieldType;
    description?: string | null;
    options?: Array<string | LeadFieldOption>;
    is_required?: boolean;
    make_universal?: boolean;
    show_on_create?: boolean;
    show_in_list?: boolean;
};

export type UpdateLeadFieldPayload = {
    company_id?: number | string;
    label?: string;
    description?: string | null;
    options?: Array<string | LeadFieldOption>;
    is_required?: boolean;
    is_universal?: boolean;
    show_on_create?: boolean;
    show_in_list?: boolean;
};

export type ImportLeadRow = {
    name?: string;
    email?: string;
    phone?: string;
    location?: string;
    company_name?: string;
    company_email?: string;
    website?: string;
    position?: string;
    industry?: string;
    profile_urls?: string | string[];
    source?: string;
    status?: string;
    priority?: ApiLeadPriority;
    budget_amount?: number | string;
    budget_currency?: string;
    custom_fields?: Record<string, string>;
};

/** Resolve display amount from lead budget fields (falls back to legacy meta.value). */
export function resolveLeadBudgetAmount(lead: Pick<LeadApiItem, "budget_amount" | "meta">): number {
    if (typeof lead.budget_amount === "number" && !Number.isNaN(lead.budget_amount)) {
        return lead.budget_amount;
    }
    if (typeof lead.meta?.value === "number" && !Number.isNaN(lead.meta.value)) {
        return lead.meta.value;
    }
    return 0;
}

const CURRENCY_SYMBOLS: Record<string, string> = {
    GBP: "£",
    USD: "$",
    EUR: "€",
    NGN: "₦",
    JPY: "¥",
    CNY: "¥",
    INR: "₹",
    CAD: "$",
    AUD: "$",
    ZAR: "R",
    GHS: "₵",
    KES: "KSh",
    CHF: "CHF",
};

/** Resolve an ISO currency code (e.g. "GBP", "USD", "EUR") to its currency symbol. */
export function getCurrencySymbol(currencyCode?: string | null): string {
    const normalized = (currencyCode ?? "").trim().toUpperCase();
    if (!normalized) return "£";
    if (CURRENCY_SYMBOLS[normalized]) return CURRENCY_SYMBOLS[normalized];
    try {
        const parts = new Intl.NumberFormat("en", {
            style: "currency",
            currency: normalized,
            currencyDisplay: "narrowSymbol",
        }).formatToParts(0);
        const symbol = parts.find((part) => part.type === "currency")?.value;
        if (symbol) return symbol;
    } catch {
        // Fallback to raw code if not a valid ISO 4217 currency code.
    }
    return normalized;
}

export function formatLeadBudgetDisplay(
    lead: Pick<LeadApiItem, "budget_amount" | "budget_currency" | "meta" | "pipeline">,
): string {
    const amount = resolveLeadBudgetAmount(lead);
    const currency = lead.budget_currency ?? lead.pipeline?.currency_code ?? "GBP";
    const symbol = getCurrencySymbol(currency);
    if (amount <= 0) {
        return `${symbol} 0`;
    }
    return `${symbol} ${amount.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export type FailedImportRow = {
    row_index: number;
    data: ImportLeadRow;
    errors: string[];
    /** The same problems keyed by field ("email", "custom_fields.region"). */
    field_errors?: Record<string, string>;
    /** Failed on our side, not because of the row's values. */
    server_error?: boolean;
};

export type SkippedImportRow = {
    row_index: number;
    data: ImportLeadRow;
    reason: string;
};

export type DuplicatePolicy = "create" | "skip" | "update";

export type ImportLeadsResult = {
    imported_count: number;
    updated_count: number;
    skipped_count: number;
    failed_rows: FailedImportRow[];
    skipped_rows: SkippedImportRow[];
    /** Leads created or updated by the import (for the same-company merge prompt). */
    imported_lead_ids?: number[];
};

export type LeadCompanyGroupLead = {
    id: number;
    name: string;
    contact_name: string;
    email: string | null;
    company_name: string;
    status: string;
    status_name: string | null;
    created_at: string | null;
    /** Part of the upload that triggered the check. */
    is_new: boolean;
};

/** Leads that share a company (case, punctuation and legal endings ignored). */
export type LeadCompanyGroup = {
    key: string;
    company_name: string;
    /** Oldest lead; it is kept and receives the others' contacts and history. */
    survivor_id: number;
    can_merge: boolean;
    leads: LeadCompanyGroupLead[];
};

export type DuplicateLeadGroupLead = {
    id: number;
    name: string;
    email: string | null;
    phone: string | null;
    company_name: string | null;
    status: string;
    status_name: string | null;
    created_at: string | null;
    created_by: string | null;
    /** The lead a merge keeps. */
    is_oldest: boolean;
    /** What this lead shares with others in the group. */
    matched_on: Array<"email" | "phone">;
};

/** Leads that look like the same person: same email or same phone (incl. extra contacts). */
export type DuplicateLeadGroup = {
    key: string;
    match: { type: "email" | "phone"; value: string };
    can_merge: boolean;
    leads: DuplicateLeadGroupLead[];
};

export type DuplicateLeadGroupsResult = {
    groups: DuplicateLeadGroup[];
    total_groups: number;
    total_leads: number;
    page: number;
    last_page: number;
    per_page: number;
    /** Lead id -> how many other leads look like the same person. */
    lead_counts: Record<string, number>;
};

export function getDuplicateLeadGroups(
    params: { company_id: number | string; pipeline_id?: number | string | null; page?: number; per_page?: number },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<DuplicateLeadGroupsResult>> {
    const query = buildQuery({
        company_id: params.company_id,
        pipeline_id: params.pipeline_id ?? undefined,
        page: params.page,
        per_page: params.per_page,
    });
    return apiRequest<DuplicateLeadGroupsResult>({
        method: "GET",
        path: withBase(basePath, `/crm/leads/duplicates${query}`),
        token,
    });
}

export function mergeDuplicateLeads(
    payload: { company_id: number | string; lead_ids: number[] },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<MergeByCompanyResult>> {
    return apiRequest<MergeByCompanyResult>({
        method: "POST",
        path: withBase(basePath, "/crm/leads/merge-duplicates"),
        body: payload,
        token,
    });
}

export type MergeByCompanyResult = {
    lead: LeadApiItem;
    merged_count: number;
    merged_lead_ids: number[];
};

export type ImportPreviewDuplicateRow = {
    row_index: number;
    data: ImportLeadRow;
    existing_lead_id: number | null;
    existing_lead_name: string;
    /** Duplicate of an earlier row in the same file. */
    in_file?: boolean;
};

export type ImportPreviewResult = {
    total_rows: number;
    valid_count: number;
    duplicate_count: number;
    error_rows: FailedImportRow[];
    duplicate_rows: ImportPreviewDuplicateRow[];
};

export type ImportLeadsPayload = {
    company_id: number | string;
    pipeline_id: number | string;
    rows: ImportLeadRow[];
    duplicate_policy?: DuplicatePolicy;
    /** Position of this batch in the original file, so row numbers match the file. */
    row_offset?: number;
};

export type ExportLeadsParams = {
    company_id: number | string;
    format?: "csv" | "xlsx";
    search?: string;
    status?: ApiLeadStatus;
    priority?: ApiLeadPriority;
    pipeline_id?: number | string;
    source?: string;
    assigned_to_user_id?: number | string;
    created_by_user_id?: number | string;
    created_from?: string;
    created_to?: string;
    industry?: string;
    lead_ids?: Array<number | string>;
};

export type AgentUploadOverview = {
    total_uploaded_leads: number;
    top_agent: {
        id: number;
        name: string;
        email: string;
        avatar_url: string | null;
        total_uploads: number;
    } | null;
    recent_leads: Array<{
        id: number;
        name: string;
        status: string;
        source?: string | null;
        created_at?: string | null;
        creator?: LeadActor | null;
    }>;
    source_filter: string;
};

export type CrmDailyTrendPoint = {
    day: string;
    value: number;
    date: string;
};

export type CrmLeadsAnalytics = {
    total_leads: number;
    /** Sum of budget_amount for the leads in scope (currencies not converted). */
    budget_total?: number;
    week_growth_percent: number;
    week_growth_direction: "up" | "down" | "flat";
    daily_trend: CrmDailyTrendPoint[];
    month_new_leads: number;
    month_label: string;
    highlight_day: string | null;
};

export type CrmLeadsAnalyticsParams = Pick<
    ListLeadsParams,
    | "company_id"
    | "pipeline_id"
    | "status"
    | "source"
    | "search"
    | "created_by_user_id"
    | "created_from"
    | "created_to"
    | "assigned_to_user_id"
    | "industry"
>;

function buildQuery(params: Record<string, string | number | undefined>) {
    const qs = new URLSearchParams();

    Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined) {
            qs.set(key, String(value));
        }
    });

    const query = qs.toString();
    return query ? `?${query}` : "";
}

function withBase(basePath: ApiRoleBasePath, path: string) {
    return `${basePath}${path}`;
}

export function listCrmAssignees(
    companyId: number | string,
    token: string,
    basePath: ApiRoleBasePath = "/admin",
): Promise<ApiEnvelope<{ items: CrmAssignee[] }>> {
    const query = buildQuery({ company_id: companyId });

    return apiRequest<{ items: CrmAssignee[] }>({
        method: "GET",
        path: withBase(basePath, `/crm/assignees${query}`),
        token,
    });
}

export function listLeads(
    params: ListLeadsParams,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<LeadsListData>> {
    const query = buildQuery({
        company_id: params.company_id,
        status: params.status,
        priority: params.priority,
        pipeline_id: params.pipeline_id,
        source: params.source,
        search: params.search,
        assigned_to_user_id: params.assigned_to_user_id,
        created_by_user_id: params.created_by_user_id,
        created_from: params.created_from,
        created_to: params.created_to,
        industry: params.industry,
        per_page: params.per_page,
        page: params.page,
        uncategorized: params.uncategorized ? 1 : undefined,
        sort: params.sort,
    });

    return apiRequest<LeadsListData>({
        method: "GET",
        path: withBase(basePath, `/crm/leads${query}`),
        token,
    });
}

export function getLead(
    leadId: number | string,
    params: Pick<ListLeadsParams, "company_id">,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<LeadDetailData>> {
    const query = buildQuery({ company_id: params.company_id });

    return apiRequest<LeadDetailData>({
        method: "GET",
        path: withBase(basePath, `/crm/leads/${leadId}${query}`),
        token,
    });
}

export function createLead(
    payload: CreateLeadPayload,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<LeadDetailData>> {
    return apiRequest<LeadDetailData>({
        method: "POST",
        path: withBase(basePath, "/crm/leads"),
        body: payload,
        token,
    });
}

export type LeadDuplicateField = "name" | "email" | "phone" | "company_name" | "company_email";

export type LeadDuplicateMatch = {
    id: number;
    name: string;
    email?: string | null;
    phone?: string | null;
    company_name?: string | null;
    matched_on: string;
    match_type: "partial" | "exact";
    can_merge: boolean;
};

export type LeadMergeSnapshot = {
    name?: string | null;
    email?: string | null;
    phone?: string | null;
    location?: string | null;
    company_name?: string | null;
    company_email?: string | null;
    industry?: string | null;
    website?: string | null;
    position?: string | null;
    profile_urls?: string[];
    source?: string | null;
    budget_amount?: number | null;
    budget_currency?: string | null;
    next_action?: string | null;
    contacts?: LeadContact[];
};

export type LeadMergePreview = {
    existing: LeadMergeSnapshot;
    incoming: LeadMergeSnapshot;
    result: LeadMergeSnapshot;
    fields_changed: string[];
};

export function suggestLeadDuplicates(
    params: { company_id: number | string; q: string; field: LeadDuplicateField },
    token: string,
    basePath: ApiRoleBasePath = "/admin",
): Promise<ApiEnvelope<{ matches: LeadDuplicateMatch[] }>> {
    const query = buildQuery({
        company_id: params.company_id,
        q: params.q,
        field: params.field,
    });

    return apiRequest<{ matches: LeadDuplicateMatch[] }>({
        method: "GET",
        path: withBase(basePath, `/crm/leads/suggest${query}`),
        token,
    });
}

export function previewLeadMerge(
    leadId: number | string,
    payload: CreateLeadPayload,
    token: string,
    basePath: ApiRoleBasePath = "/admin",
): Promise<ApiEnvelope<LeadMergePreview>> {
    return apiRequest<LeadMergePreview>({
        method: "POST",
        path: withBase(basePath, `/crm/leads/${leadId}/merge-preview`),
        body: payload,
        token,
    });
}

export function applyLeadMerge(
    leadId: number | string,
    payload: CreateLeadPayload,
    token: string,
    basePath: ApiRoleBasePath = "/admin",
): Promise<ApiEnvelope<LeadMergePreview & { lead: LeadApiItem }>> {
    return apiRequest<LeadMergePreview & { lead: LeadApiItem }>({
        method: "POST",
        path: withBase(basePath, `/crm/leads/${leadId}/merge-from-create`),
        body: payload,
        token,
    });
}

export function updateLead(
    leadId: number | string,
    payload: UpdateLeadPayload,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<LeadDetailData>> {
    return apiRequest<LeadDetailData>({
        method: "PATCH",
        path: withBase(basePath, `/crm/leads/${leadId}`),
        body: payload,
        token,
    });
}

export function deleteLead(
    leadId: number | string,
    companyId: number | string | undefined,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ deleted_lead_id: number }>> {
    return apiRequest<{ deleted_lead_id: number }>({
        method: "DELETE",
        path: withBase(basePath, `/crm/leads/${leadId}`),
        body: companyId != null ? { company_id: companyId } : undefined,
        token,
    });
}

export type BulkDeleteLeadsResult = {
    deleted_ids: number[];
    failed: Array<{ id: number; message: string }>;
};

/** Delete many leads at once; failures are reported per lead. */
export function bulkDeleteLeads(
    leadIds: Array<number | string>,
    companyId: number | string | undefined,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<BulkDeleteLeadsResult>> {
    return apiRequest<BulkDeleteLeadsResult>({
        method: "POST",
        path: withBase(basePath, "/crm/leads/bulk-delete"),
        body: { company_id: companyId, lead_ids: leadIds.map(Number) },
        token,
    });
}

export function getLeadPipeline(
    params: Pick<ListLeadsParams, "company_id">,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<PipelineSnapshot>> {
    const query = buildQuery({ company_id: params.company_id });

    return apiRequest<PipelineSnapshot>({
        method: "GET",
        path: withBase(basePath, `/crm/leads/pipeline${query}`),
        token,
    });
}

export function addLeadNote(
    leadId: number | string,
    payload: AddLeadNotePayload,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ note: LeadNote }>> {
    return apiRequest<{ note: LeadNote }>({
        method: "POST",
        path: withBase(basePath, `/crm/leads/${leadId}/notes`),
        body: payload,
        token,
    });
}

export function addLeadActivity(
    leadId: number | string,
    payload: AddLeadActivityPayload,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ activity: LeadActivity }>> {
    return apiRequest<{ activity: LeadActivity }>({
        method: "POST",
        path: withBase(basePath, `/crm/leads/${leadId}/activities`),
        body: payload,
        token,
    });
}

export function listCrmPipelines(
    params: Pick<ListLeadsParams, "company_id">,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ items: CrmPipeline[] }>> {
    const query = buildQuery({ company_id: params.company_id });
    return apiRequest<{ items: CrmPipeline[] }>({
        method: "GET",
        path: withBase(basePath, `/crm/pipelines${query}`),
        token,
    });
}

export function createCrmPipeline(
    payload: { company_id: number | string; name: string; currency_code?: string },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ pipeline: CrmPipeline }>> {
    return apiRequest<{ pipeline: CrmPipeline }>({
        method: "POST",
        path: withBase(basePath, "/crm/pipelines"),
        body: payload,
        token,
    });
}

export function updateCrmPipeline(
    pipelineId: number | string,
    payload: { company_id?: number | string; name?: string; sort_order?: number; currency_code?: string },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ pipeline: CrmPipeline }>> {
    return apiRequest<{ pipeline: CrmPipeline }>({
        method: "PATCH",
        path: withBase(basePath, `/crm/pipelines/${pipelineId}`),
        body: payload,
        token,
    });
}

export function deleteCrmPipeline(
    pipelineId: number | string,
    payload: {
        company_id?: number | string;
        force?: boolean;
        reassign_to_pipeline_id?: number | null;
    },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<
    ApiEnvelope<{
        deleted_pipeline_id: number;
        reassigned_leads_count: number;
        reassigned_to_pipeline_id?: number | null;
        reassigned_to_pipeline_name?: string | null;
    }>
> {
    return apiRequest<{
        deleted_pipeline_id: number;
        reassigned_leads_count: number;
        reassigned_to_pipeline_id?: number | null;
        reassigned_to_pipeline_name?: string | null;
    }>({
        method: "POST",
        path: withBase(basePath, `/crm/pipelines/${pipelineId}/delete`),
        body: payload,
        token,
    });
}

export type CrmPreferences = {
    preferred_pipeline_id: number | null;
    company_default_pipeline_id: number | null;
    /** Organisation switch (owners/admins): can anyone import leads from a file. */
    bulk_import_enabled?: boolean;
};

export type CrmSettings = {
    bulk_import_enabled: boolean;
};

export function updateCrmSettings(
    payload: { company_id: number | string; bulk_import_enabled?: boolean },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<CrmSettings>> {
    return apiRequest<CrmSettings>({
        method: "PUT",
        path: withBase(basePath, "/crm/settings"),
        body: payload,
        token,
    });
}

export function getCrmPreferences(
    params: Pick<ListLeadsParams, "company_id">,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<CrmPreferences>> {
    const query = buildQuery({ company_id: params.company_id });
    return apiRequest<CrmPreferences>({
        method: "GET",
        path: withBase(basePath, `/crm/preferences${query}`),
        token,
    });
}

export function setPreferredCrmPipeline(
    payload: { company_id: number | string; pipeline_id: number | string },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<CrmPreferences>> {
    return apiRequest<CrmPreferences>({
        method: "PUT",
        path: withBase(basePath, "/crm/preferences/preferred-pipeline"),
        body: payload,
        token,
    });
}

export function setCompanyDefaultCrmPipeline(
    pipelineId: number | string,
    payload: { company_id?: number | string },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ pipeline: CrmPipeline }>> {
    return apiRequest<{ pipeline: CrmPipeline }>({
        method: "POST",
        path: withBase(basePath, `/crm/pipelines/${pipelineId}/set-default`),
        body: payload,
        token,
    });
}

export function listCrmLabels(
    params: Pick<ListLeadsParams, "company_id">,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ items: CrmLabel[] }>> {
    const query = buildQuery({ company_id: params.company_id });
    return apiRequest<{ items: CrmLabel[] }>({
        method: "GET",
        path: withBase(basePath, `/crm/labels${query}`),
        token,
    });
}

export function createCrmLabel(
    payload: { company_id: number | string; name: string; color: string; is_won?: boolean },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ label: CrmLabel }>> {
    return apiRequest<{ label: CrmLabel }>({
        method: "POST",
        path: withBase(basePath, "/crm/labels"),
        body: payload,
        token,
    });
}

export function updateCrmLabel(
    labelId: number | string,
    payload: { company_id?: number | string; name?: string; color?: string; is_won?: boolean },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ label: CrmLabel }>> {
    return apiRequest<{ label: CrmLabel }>({
        method: "PATCH",
        path: withBase(basePath, `/crm/labels/${labelId}`),
        body: payload,
        token,
    });
}

export function deleteCrmLabel(
    labelId: number | string,
    payload: { company_id?: number | string; force?: boolean },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ deleted_label_id: number; deleted_leads_count: number; reassigned_to_label_slug?: string | null; reassigned_to_label_name?: string | null }>> {
    return apiRequest<{ deleted_label_id: number; deleted_leads_count: number; reassigned_to_label_slug?: string | null; reassigned_to_label_name?: string | null }>({
        method: "POST",
        path: withBase(basePath, `/crm/labels/${labelId}/delete`),
        body: payload,
        token,
    });
}

export function listLeadFields(
    params: Pick<ListLeadsParams, "company_id">,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ items: LeadFieldDefinition[] }>> {
    const query = buildQuery({ company_id: params.company_id });
    return apiRequest<{ items: LeadFieldDefinition[] }>({
        method: "GET",
        path: withBase(basePath, `/crm/lead-fields${query}`),
        token,
    });
}

export function createLeadField(
    payload: CreateLeadFieldPayload,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ field: LeadFieldDefinition }>> {
    return apiRequest<{ field: LeadFieldDefinition }>({
        method: "POST",
        path: withBase(basePath, "/crm/lead-fields"),
        body: payload,
        token,
    });
}

export function updateLeadField(
    fieldId: number | string,
    payload: UpdateLeadFieldPayload,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ field: LeadFieldDefinition }>> {
    return apiRequest<{ field: LeadFieldDefinition }>({
        method: "PATCH",
        path: withBase(basePath, `/crm/lead-fields/${fieldId}`),
        body: payload,
        token,
    });
}

export function reviewLeadField(
    fieldId: number | string,
    action: "approve" | "decline" | "archive" | "restore",
    payload: { company_id?: number | string; reason?: string },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ field: LeadFieldDefinition }>> {
    return apiRequest<{ field: LeadFieldDefinition }>({
        method: "POST",
        path: withBase(basePath, `/crm/lead-fields/${fieldId}/${action}`),
        body: payload,
        token,
    });
}

export function deleteLeadField(
    fieldId: number | string,
    payload: { company_id?: number | string },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<null>> {
    const query = buildQuery({ company_id: payload.company_id });
    return apiRequest<null>({
        method: "DELETE",
        path: withBase(basePath, `/crm/lead-fields/${fieldId}${query}`),
        token,
    });
}

export function reorderLeadFields(
    payload: { company_id: number | string; ordered_ids: Array<number | string> },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ items: LeadFieldDefinition[] }>> {
    return apiRequest<{ items: LeadFieldDefinition[] }>({
        method: "POST",
        path: withBase(basePath, "/crm/lead-fields/reorder"),
        body: payload,
        token,
    });
}

export function reorderCrmLabels(
    payload: { company_id: number | string; ordered_label_ids: Array<number | string> },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ items: CrmLabel[] }>> {
    return apiRequest<{ items: CrmLabel[] }>({
        method: "POST",
        path: withBase(basePath, "/crm/labels/reorder"),
        body: payload,
        token,
    });
}

export function importCrmLeads(
    payload: ImportLeadsPayload,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<ImportLeadsResult>> {
    return apiRequest<ImportLeadsResult>({
        method: "POST",
        path: withBase(basePath, "/crm/leads/import"),
        body: payload,
        token,
    });
}

export function getLeadCompanyGroups(
    payload: { company_id: number | string; lead_ids: number[] },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<{ groups: LeadCompanyGroup[] }>> {
    return apiRequest<{ groups: LeadCompanyGroup[] }>({
        method: "POST",
        path: withBase(basePath, "/crm/leads/company-groups"),
        body: payload,
        token,
    });
}

export function mergeLeadsByCompany(
    payload: { company_id: number | string; lead_ids: number[] },
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<MergeByCompanyResult>> {
    return apiRequest<MergeByCompanyResult>({
        method: "POST",
        path: withBase(basePath, "/crm/leads/merge-by-company"),
        body: payload,
        token,
    });
}

export function previewImportCrmLeads(
    payload: ImportLeadsPayload,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<ImportPreviewResult>> {
    return apiRequest<ImportPreviewResult>({
        method: "POST",
        path: withBase(basePath, "/crm/leads/import/preview"),
        body: payload,
        token,
    });
}

export async function downloadCrmLeadsExport(
    params: ExportLeadsParams,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<{ blob: Blob; filename: string }> {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
        if (value === undefined || value === null || value === "") return;
        if (key === "lead_ids" && Array.isArray(value)) {
            value.forEach((id) => query.append("lead_ids[]", String(id)));
            return;
        }
        query.set(key, String(value));
    });

    const transport = getSupportAwareApiTransport(
        `${withBase(basePath, "/crm/leads/export")}?${query.toString()}`,
        token,
        API_BASE_URL,
    );
    const response = await fetch(transport.url, {
        method: "GET",
        headers: {
            ...transport.authorizationHeaders,
            Accept: "text/csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;q=0.9, */*;q=0.8",
        },
    });

    if (!response.ok) {
        let message = `Leads export failed with status ${response.status}`;
        try {
            const payload = (await response.json()) as ApiEnvelope<unknown> & { errors?: Record<string, string[]> };
            message = payload.message || message;
            if (payload.errors) {
                throw new ApiRequestError(message, response.status, payload.errors);
            }
        } catch (err) {
            if (err instanceof ApiRequestError) throw err;
            // Fall through to generic error when response is not JSON.
        }

        throw new Error(message);
    }

    const disposition = response.headers.get("content-disposition") ?? "";
    const utf8FilenameMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    const filenameMatch = disposition.match(/filename="?([^"]+)"?/i);
    const filename = utf8FilenameMatch?.[1]
        ? decodeURIComponent(utf8FilenameMatch[1])
        : (filenameMatch?.[1] ?? `crm-leads-export.${params.format === "xlsx" ? "xlsx" : "csv"}`);

    return { blob: await response.blob(), filename };
}

export function getAgentUploadsOverview(
    params: Pick<ListLeadsParams, "company_id">,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<AgentUploadOverview>> {
    const query = buildQuery({ company_id: params.company_id });

    return apiRequest<AgentUploadOverview>({
        method: "GET",
        path: withBase(basePath, `/crm/leads/agent-uploads-overview${query}`),
        token,
    });
}

export type CrmTrendPeriod = "week" | "month";

export type CrmTrendPoint = {
    /** YYYY-MM-DD */
    date: string;
    /** "Mon"..."Sun" for a week, the day number for a month. */
    label: string;
    value: number;
    is_future: boolean;
};

/** New leads per day for one week (Mon to Sun) or one month. */
export type CrmLeadsTrend = {
    period: CrmTrendPeriod;
    start: string;
    end: string;
    /** "17 to 23 Nov 2026" or "October 2026" */
    label: string;
    points: CrmTrendPoint[];
    total: number;
    highlight_date: string | null;
    is_current: boolean;
    has_next: boolean;
    earliest_date: string | null;
};

/** Board filters for the trend chart; it sets its own dates. */
export type CrmLeadsTrendParams = Omit<CrmLeadsAnalyticsParams, "created_from" | "created_to"> & {
    period?: CrmTrendPeriod;
    /** Any day in the wanted week/month, YYYY-MM-DD. */
    date?: string;
};

export function getCrmLeadsTrend(
    params: CrmLeadsTrendParams,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<CrmLeadsTrend>> {
    const query = buildQuery({
        company_id: params.company_id,
        pipeline_id: params.pipeline_id,
        status: params.status,
        source: params.source,
        search: params.search,
        created_by_user_id: params.created_by_user_id,
        assigned_to_user_id: params.assigned_to_user_id,
        industry: params.industry,
        period: params.period,
        date: params.date,
    });

    return apiRequest<CrmLeadsTrend>({
        method: "GET",
        path: withBase(basePath, `/crm/leads/trend${query}`),
        token,
    });
}

export function getCrmLeadsAnalytics(
    params: CrmLeadsAnalyticsParams,
    token: string,
    basePath: ApiRoleBasePath = "/admin"
): Promise<ApiEnvelope<CrmLeadsAnalytics>> {
    const query = buildQuery({
        company_id: params.company_id,
        pipeline_id: params.pipeline_id,
        status: params.status,
        source: params.source,
        search: params.search,
        created_by_user_id: params.created_by_user_id,
        created_from: params.created_from,
        created_to: params.created_to,
        assigned_to_user_id: params.assigned_to_user_id,
        industry: params.industry,
    });

    return apiRequest<CrmLeadsAnalytics>({
        method: "GET",
        path: withBase(basePath, `/crm/leads/analytics${query}`),
        token,
    });
}
