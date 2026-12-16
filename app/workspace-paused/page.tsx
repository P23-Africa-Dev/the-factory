"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useQuery } from "@tanstack/react-query";
import { Loader2, PauseCircle, UserRound } from "lucide-react";
import Logo from "@/assets/images/logo.png";
import { getBillingStatus } from "@/lib/api/billing";
import { logout } from "@/lib/api/auth";
import { clearAuthSession, getAuthTokenFromDocument } from "@/lib/auth/session";
import { useAuthStore } from "@/store/auth";

const RECHECK_MS = 60_000;

function roleLabel(role: string): string {
  return role === "owner" ? "Owner" : role === "admin" ? "Admin" : role;
}

/**
 * Full screen notice for supervisors, members and agents while the workspace
 * is locked. It never mentions billing: it says access is paused and who can
 * restore it. It cannot be dismissed, and it clears itself once access is back.
 */
export default function WorkspacePausedPage() {
  const [isSigningOut, setIsSigningOut] = useState(false);
  const clearUser = useAuthStore((s) => s.clearUser);
  const authUser = useAuthStore((s) => s.user);

  const { data, isLoading } = useQuery({
    queryKey: ["billing-status", "workspace-paused"],
    queryFn: async () => (await getBillingStatus()).data,
    enabled: Boolean(getAuthTokenFromDocument()),
    refetchInterval: RECHECK_MS,
    refetchOnWindowFocus: true,
  });

  const viewerRole = data?.viewer_role ?? authUser?.active_company?.role ?? null;
  const isAgent = viewerRole === "agent";

  useEffect(() => {
    if (!data) return;
    if (data.has_active_subscription) {
      // Access is back: reload into the app.
      window.location.replace(isAgent ? "/agent/dashboard" : "/dashboard");
      return;
    }
    if (data.can_manage_billing) {
      // Owners and admins renew from the subscription page.
      window.location.replace("/subscribe?reason=expired");
    }
  }, [data, isAgent]);

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      const token = getAuthTokenFromDocument();
      if (token) await logout(token);
    } catch {
      // Continue local sign out even if the API call fails.
    }
    clearAuthSession();
    clearUser();
    window.location.href = isAgent ? "/agent/login" : "/login";
  }

  const companyName = data?.company_name ?? authUser?.active_company?.name ?? "your workspace";
  const contacts = data?.workspace_contacts ?? [];

  return (
    <div className="min-h-screen bg-[#0B252C] flex flex-col items-center justify-center px-4 py-10 font-sans">
      <div className="flex items-center gap-2 mb-6">
        <Image src={Logo} alt="Factory 23" width={28} height={28} />
        <span className="font-bold text-white text-sm tracking-wide">Factory 23</span>
      </div>

      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="workspace-paused-title"
        aria-describedby="workspace-paused-body"
        className="w-full max-w-md rounded-2xl bg-white p-6 sm:p-7 shadow-xl"
      >
        <div className="w-11 h-11 rounded-full bg-gray-100 text-gray-600 flex items-center justify-center mb-4">
          <PauseCircle size={22} />
        </div>
        <h1 id="workspace-paused-title" className="text-xl font-bold text-[#0B252C]">
          Workspace temporarily unavailable
        </h1>
        <p id="workspace-paused-body" className="mt-2 text-[14px] leading-6 text-gray-600">
          Access to <span className="font-semibold text-[#0B252C]">{companyName}</span> has been paused
          because of an issue with the workspace account. Your saved work is safe. Contact your workspace
          owner or admin to restore access.
        </p>

        <div className="mt-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Who to contact</p>
          {isLoading ? (
            <div className="py-4 flex justify-center">
              <Loader2 size={18} className="animate-spin text-gray-400" />
            </div>
          ) : contacts.length > 0 ? (
            <ul className="mt-2 divide-y divide-gray-100 rounded-xl border border-gray-200">
              {contacts.map((contact) => (
                <li key={`${contact.role}-${contact.name}`} className="flex items-center gap-3 px-3.5 py-2.5">
                  <span className="w-7 h-7 rounded-full bg-gray-100 text-gray-500 flex items-center justify-center shrink-0">
                    <UserRound size={14} />
                  </span>
                  <span className="text-[14px] font-medium text-[#0B252C] flex-1 truncate">{contact.name}</span>
                  <span className="text-[12px] text-gray-500">{roleLabel(contact.role)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[13px] text-gray-600">Your workspace owner or an admin.</p>
          )}
        </div>

        <p className="mt-5 text-[12px] text-gray-400">This screen closes by itself once access is restored.</p>

        <button
          type="button"
          onClick={handleSignOut}
          disabled={isSigningOut}
          className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-gray-200 text-[13px] font-semibold text-gray-700 disabled:opacity-50"
        >
          {isSigningOut && <Loader2 size={14} className="animate-spin" />}
          {isSigningOut ? "Signing out…" : "Sign out"}
        </button>
      </div>
    </div>
  );
}
