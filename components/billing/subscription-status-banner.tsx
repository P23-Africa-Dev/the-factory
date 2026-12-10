"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, X } from "lucide-react";
import { getBillingStatus, type BillingStatus } from "@/lib/api/billing";
import { getAuthTokenFromDocument } from "@/lib/auth/session";

// Offline / admin managed plans do not renew on their own, so warn this many
// days before the period ends.
const UPCOMING_RENEWAL_DAYS = 7;
const DISMISS_KEY = "billing.renewal_notice_dismissed";

function formatDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

type Notice = {
  tone: "warning" | "info";
  title: string;
  body: string;
  ctaLabel: string;
  ctaHref: string;
  dismissible: boolean;
};

export function billingNotice(status: BillingStatus | undefined): Notice | null {
  if (!status || !status.billing_enforced || status.is_demo) return null;

  const canManage = status.can_manage_billing;
  const graceEnds = formatDate(status.grace_ends_at);
  const periodEnd = formatDate(status.current_period_end);

  if (status.is_overdue) {
    const pastDue = status.subscription_status === "past_due";
    const deadline = graceEnds ? ` by ${graceEnds}` : "";

    return {
      tone: "warning",
      title: pastDue ? "Your last payment failed" : "Your subscription is overdue",
      body: pastDue
        ? canManage
          ? `Update your payment method${deadline} to keep access for your whole team.`
          : `Ask your workspace owner or admin to update the payment method${deadline} to keep access.`
        : canManage
          ? `Your plan ended${periodEnd ? ` on ${periodEnd}` : ""}. Renew${deadline} to keep access for your whole team.`
          : `Your workspace plan ended${periodEnd ? ` on ${periodEnd}` : ""}. Ask your workspace owner or admin to renew${deadline}.`,
      ctaLabel: pastDue ? "Update payment" : "Renew now",
      ctaHref: pastDue ? "/settings/billing" : "/subscribe?reason=expired",
      dismissible: false,
    };
  }

  const days = status.days_until_period_end;

  if (
    status.subscription_status === "active" &&
    !status.auto_renews &&
    typeof days === "number" &&
    days >= 0 &&
    days <= UPCOMING_RENEWAL_DAYS
  ) {
    const when = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;

    return {
      tone: "info",
      title: `Your plan ends ${when}`,
      body: canManage
        ? `Renew before ${periodEnd ?? "it ends"} to avoid any interruption.`
        : `Ask your workspace owner or admin to renew before ${periodEnd ?? "it ends"}.`,
      ctaLabel: "Renew plan",
      ctaHref: "/subscribe?reason=expired",
      dismissible: true,
    };
  }

  return null;
}

export function SubscriptionStatusBanner() {
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.sessionStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });

  const { data } = useQuery({
    queryKey: ["billing-status"],
    queryFn: async () => (await getBillingStatus()).data,
    enabled: Boolean(getAuthTokenFromDocument()),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });

  const notice = billingNotice(data);

  if (!notice || (notice.dismissible && dismissed)) return null;

  const warning = notice.tone === "warning";
  const Icon = warning ? AlertTriangle : CalendarClock;
  const showCta = data?.can_manage_billing ?? false;

  return (
    <div
      role={warning ? "alert" : "status"}
      className={`w-full border-b ${
        warning ? "bg-amber-50 border-amber-200 text-amber-900" : "bg-sky-50 border-sky-200 text-sky-900"
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <Icon size={18} className={warning ? "text-amber-600 shrink-0" : "text-sky-600 shrink-0"} />
        <p className="text-[13px] flex-1 min-w-[200px]">
          <span className="font-semibold">{notice.title}.</span> {notice.body}
        </p>
        {showCta && (
          <Link
            href={notice.ctaHref}
            className={`shrink-0 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold text-white ${
              warning ? "bg-amber-600 hover:bg-amber-700" : "bg-sky-600 hover:bg-sky-700"
            }`}
          >
            {notice.ctaLabel}
          </Link>
        )}
        {notice.dismissible && (
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => {
              setDismissed(true);
              try {
                window.sessionStorage.setItem(DISMISS_KEY, "1");
              } catch {
                // sessionStorage unavailable: dismissal lasts for this page only.
              }
            }}
            className="shrink-0 p-1 rounded-md hover:bg-black/5"
          >
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
