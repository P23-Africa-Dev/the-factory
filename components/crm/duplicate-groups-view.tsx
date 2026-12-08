"use client";

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, Loader2, Mail, Merge, Phone } from "lucide-react";
import { toast } from "sonner";
import type { ApiRoleBasePath, DuplicateLeadGroup } from "@/lib/api/crm";
import { useDuplicateLeadGroups, useMergeDuplicateLeads } from "@/hooks/use-crm";

function formatAdded(value: string | null): string {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? ""
        : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** "Ada O. and Ada Obi" / "A, B and C" */
function joinNames(names: string[]): string {
    if (names.length <= 1) return names[0] ?? "";
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * Leads that look like the same person (same email or phone, including extra contacts),
 * grouped, oldest first. Each group can be merged into its oldest lead.
 */
export function DuplicateGroupsView({
    companyId,
    apiBasePath,
    leadBasePath,
    pipelineId,
}: {
    companyId: number | string;
    apiBasePath: ApiRoleBasePath;
    /** Where a lead opens, e.g. "/crm/leads" or "/agent/crm/leads". */
    leadBasePath: string;
    pipelineId?: number | null;
}) {
    const [page, setPage] = useState(1);
    const { data, isLoading, isError, isFetching } = useDuplicateLeadGroups(
        { company_id: companyId, pipeline_id: pipelineId ?? undefined, page, per_page: 10 },
        apiBasePath,
    );
    const merge = useMergeDuplicateLeads(apiBasePath);
    const [confirmingKey, setConfirmingKey] = useState<string | null>(null);
    const [mergingKey, setMergingKey] = useState<string | null>(null);
    const [merged, setMerged] = useState<Record<string, number>>({});

    if (isLoading) {
        return (
            <div className="flex items-center justify-center gap-2 py-16 text-[13px] text-gray-400">
                <Loader2 size={16} className="animate-spin" /> Looking for duplicate leads…
            </div>
        );
    }

    if (isError || !data) {
        return <p className="py-16 text-center text-[13px] text-gray-500">Couldn&apos;t load duplicate leads. Try again.</p>;
    }

    if (data.total_groups === 0) {
        return (
            <div className="py-16 text-center">
                <p className="text-[14px] font-semibold text-[#0B1215]">No duplicate leads found</p>
                <p className="mt-1 text-[12px] text-gray-500">No two leads share an email address or phone number.</p>
            </div>
        );
    }

    const runMerge = async (group: DuplicateLeadGroup) => {
        setMergingKey(group.key);
        try {
            const res = await merge.mutateAsync({
                company_id: companyId,
                lead_ids: group.leads.map((lead) => lead.id),
            });
            setMerged((current) => ({ ...current, [group.key]: res.data.lead.id }));
            setConfirmingKey(null);
            toast.success(`Merged into ${group.leads[0]?.name ?? "the oldest lead"}`);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Couldn't merge these leads.");
        } finally {
            setMergingKey(null);
        }
    };

    const firstShown = (data.page - 1) * data.per_page + 1;
    const lastShown = firstShown + data.groups.length - 1;

    return (
        <div className={`flex flex-col ${isFetching ? "opacity-70" : ""}`}>
            <div className="flex items-center justify-between px-6 pb-3 text-[12px] text-gray-500">
                <span>
                    {data.total_leads.toLocaleString()} leads in {data.total_groups.toLocaleString()}{" "}
                    {data.total_groups === 1 ? "group" : "groups"} share an email or phone
                </span>
            </div>

            <div className="divide-y divide-gray-100 border-t border-gray-100">
                {data.groups.map((group) => {
                    const oldest = group.leads[0];
                    const others = group.leads.slice(1);
                    const mergedInto = merged[group.key];
                    const MatchIcon = group.match.type === "email" ? Mail : Phone;

                    return (
                        <section key={group.key} aria-label={`Duplicate group: ${group.match.value}`}>
                            <div className="flex flex-wrap items-center gap-2 bg-gray-50 px-6 py-2.5">
                                <MatchIcon size={14} className="text-gray-500" aria-hidden />
                                <span className="text-[12px] font-semibold text-[#0B1215]">
                                    Same {group.match.type} · {group.match.value}
                                </span>
                                <span className="text-[11px] text-gray-400">{group.leads.length} leads</span>
                                <span className="ml-auto">
                                    {mergedInto ? (
                                        <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-emerald-600">
                                            <CheckCircle2 size={13} /> Merged ·{" "}
                                            <Link href={`${leadBasePath}/${mergedInto}`} className="underline">
                                                View
                                            </Link>
                                        </span>
                                    ) : group.can_merge ? (
                                        <button
                                            type="button"
                                            onClick={() => setConfirmingKey(confirmingKey === group.key ? null : group.key)}
                                            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-700 hover:border-gray-300"
                                        >
                                            <Merge size={12} /> Merge into oldest
                                        </button>
                                    ) : (
                                        <span className="text-[11px] text-gray-400">Ask a manager to merge</span>
                                    )}
                                </span>
                            </div>

                            {confirmingKey === group.key && !mergedInto ? (
                                <div className="mx-6 my-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[12px] text-amber-900">
                                    <p>
                                        {joinNames(others.map((lead) => lead.name))} will be merged into{" "}
                                        <strong className="font-semibold">{oldest?.name}</strong> (oldest). Their contacts, notes and
                                        history move over, and the merged {others.length === 1 ? "lead is" : "leads are"} archived.
                                    </p>
                                    <div className="mt-2 flex justify-end gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setConfirmingKey(null)}
                                            className="rounded-lg border border-amber-200 bg-white px-3 py-1 text-[11px] font-semibold text-gray-600"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            type="button"
                                            disabled={mergingKey === group.key}
                                            onClick={() => runMerge(group)}
                                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1215] px-3 py-1 text-[11px] font-semibold text-white disabled:opacity-60"
                                        >
                                            {mergingKey === group.key ? <Loader2 size={12} className="animate-spin" /> : null}
                                            Merge {group.leads.length} leads
                                        </button>
                                    </div>
                                </div>
                            ) : null}

                            <ul className={mergedInto ? "opacity-50" : ""}>
                                {group.leads.map((lead) => (
                                    <li
                                        key={lead.id}
                                        className="grid grid-cols-1 gap-1 px-6 py-2.5 text-[12px] md:grid-cols-[1.6fr_1.3fr_1fr_1.2fr_auto] md:items-center md:gap-3"
                                    >
                                        <span className="min-w-0 truncate">
                                            <span className="font-semibold text-[#0B1215]">{lead.name}</span>
                                            {lead.is_oldest ? (
                                                <span className="ml-2 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                                    Oldest
                                                </span>
                                            ) : null}
                                        </span>
                                        <span className="truncate text-gray-500">{lead.company_name || "No company"}</span>
                                        <span className="truncate text-gray-500">{lead.status_name ?? lead.status}</span>
                                        <span className="truncate text-gray-400">
                                            {[formatAdded(lead.created_at), lead.created_by].filter(Boolean).join(" · ")}
                                        </span>
                                        <Link
                                            href={`${leadBasePath}/${lead.id}`}
                                            className="text-[12px] font-semibold text-[#146AFA] hover:underline"
                                        >
                                            Open
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    );
                })}
            </div>

            {data.last_page > 1 ? (
                <div className="flex items-center justify-center gap-3 border-t border-gray-100 px-6 py-3 text-[12px] text-gray-600">
                    <button
                        type="button"
                        disabled={data.page <= 1}
                        onClick={() => setPage((current) => Math.max(1, current - 1))}
                        aria-label="Previous groups"
                        className="rounded-md p-1 disabled:opacity-30"
                    >
                        <ChevronLeft size={14} />
                    </button>
                    <span>
                        Groups {firstShown} to {lastShown} of {data.total_groups}
                    </span>
                    <button
                        type="button"
                        disabled={data.page >= data.last_page}
                        onClick={() => setPage((current) => Math.min(data.last_page, current + 1))}
                        aria-label="Next groups"
                        className="rounded-md p-1 disabled:opacity-30"
                    >
                        <ChevronRight size={14} />
                    </button>
                </div>
            ) : null}
        </div>
    );
}
