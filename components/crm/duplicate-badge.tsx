"use client";

import { useRouter } from "next/navigation";
import { Copy } from "lucide-react";
import { useDuplicateLeadGroups } from "@/hooks/use-crm";
import { getActiveCompanyContext } from "@/lib/company-context";
import { useAuthStore } from "@/store/auth";

/**
 * "N possible duplicates" on a board card when other leads share this lead's email
 * or phone. All cards share one cached query, so a board makes a single request.
 * Opens the leads list with the Duplicates filter on.
 */
export function DuplicateBadge({ leadId }: { leadId: string | number }) {
    const router = useRouter();
    const user = useAuthStore((s) => s.user);
    const { apiCompanyId: companyId, role } = getActiveCompanyContext(user);
    const isAgent = role === "agent";
    const { data } = useDuplicateLeadGroups(
        { company_id: companyId ?? undefined, page: 1, per_page: 10 },
        isAgent ? "/agent" : "/admin",
    );

    const count = data?.lead_counts?.[String(leadId)] ?? 0;
    if (count <= 0) return null;

    const open = (event: React.SyntheticEvent) => {
        event.preventDefault();
        event.stopPropagation();
        router.push(`${isAgent ? "/agent/crm/leads" : "/crm/leads"}?duplicates=1`);
    };

    return (
        <button
            type="button"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={open}
            title="Another lead has the same email or phone"
            className="mt-2 inline-flex max-w-full items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 hover:bg-amber-100"
        >
            <Copy size={11} aria-hidden />
            <span className="truncate">
                {count} possible {count === 1 ? "duplicate" : "duplicates"}
            </span>
        </button>
    );
}
