"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, Clock, X } from "lucide-react";
import { getBillingStatus, type BillingStatus } from "@/lib/api/billing";
import { getAuthTokenFromDocument } from "@/lib/auth/session";
import { daysLeftLabel, formatDay, formatShortDate, graceDates } from "@/lib/billing/grace";

// Warn this many days before the paid period ends. Applies to every plan,
// however it was paid (checkout, payment link or recorded offline).
const UPCOMING_RENEWAL_DAYS = 7;
const DISMISS_KEY = "billing.renewal_notice_dismissed";
export const CONSEQUENCES_HREF = "/settings/billing#what-happens";

type Notice = {
  tone: "warning" | "danger" | "info";
  title: string;
  body: string;
  ctaLabel: string;
  ctaHref: string;
  showConsequencesLink: boolean;
  dismissible: boolean;
};

/**
 * Billing notices are for owners and admins only. Supervisors, members and
 * agents keep working as normal during the grace period and only ever see the
 * neutral lock screen if the workspace is actually locked.
 */
export function billingNotice(status: BillingStatus | undefined, now: Date = new Date()): Notice | null {
  if (!status || !status.billing_enforced || status.is_demo || !status.can_manage_billing) return null;

  if (status.is_overdue) {
    const pastDue = status.subscription_status === "past_due";
    const grace = graceDates(status.grace_ends_at, now);
    const ctaLabel = pastDue ? "Update payment" : "Renew now";
    const ctaHref = pastDue ? "/settings/billing" : "/subscribe?reason=expired";

    if (grace && grace.daysLeft <= 1) {
      return {
        tone: "danger",
        title: "Last day to renew",
        body: pastDue
          ? `Update your payment method today to avoid your workspace being locked tomorrow, ${formatDay(grace.lockDay)}.`
          : `Renew today to avoid your workspace being locked tomorrow, ${formatDay(grace.lockDay)}.`,
        ctaLabel,
        ctaHref,
        showConsequencesLink: true,
        dismissible: false,
      };
    }

    const ended = formatShortDate(status.current_period_end);
    const countdown = grace ? ` · ${daysLeftLabel(grace.daysLeft)}` : "";
    const consequence = grace
      ? ` If it isn't ${pastDue ? "updated" : "renewed"}, your workspace will be locked on ${formatDay(grace.lockDay)} for everyone on your team, including agents, until you ${pastDue ? "update it" : "renew"}. Your data stays safe.`
      : " Your data stays safe.";

    return {
      tone: "warning",
      title: (pastDue ? "Your last payment failed" : "Your subscription is overdue") + countdown,
      body: pastDue
        ? `Update your payment method${grace ? ` by ${formatDay(grace.lastDay)}` : ""} to keep using Factory23.${consequence}`
        : `Your plan ended${ended ? ` on ${ended}` : ""}. Renew${grace ? ` by ${formatDay(grace.lastDay)}` : ""} to keep using Factory23.${consequence}`,
      ctaLabel,
      ctaHref,
      showConsequencesLink: true,
      dismissible: false,
    };
  }

  const days = status.days_until_period_end;

  if (
    status.subscription_status === "active" &&
    typeof days === "number" &&
    days >= 0 &&
    days <= UPCOMING_RENEWAL_DAYS
  ) {
    const ends = formatShortDate(status.current_period_end);

    if (status.auto_renews) {
      // Stripe charges the saved card on its own. Only speak up when there is
      // no card to charge, otherwise the renewal would fail into grace.
      if (status.payment_method?.last_four) return null;

      return {
        tone: "info",
        title: `Your plan renews on ${ends ?? "soon"}`,
        body: "There's no card on file for the renewal. Add one to keep your team working without interruption.",
        ctaLabel: "Add card",
        ctaHref: "/settings/billing",
        showConsequencesLink: false,
        dismissible: true,
      };
    }

    return {
      tone: "info",
      title: `Your plan ends on ${ends ?? "soon"}`,
      body: "Renew before then to keep your team working without interruption.",
      ctaLabel: "Renew plan",
      ctaHref: "/subscribe?reason=expired",
      showConsequencesLink: false,
      dismissible: true,
    };
  }

  return null;
}

const TONE_CLASSES: Record<Notice["tone"], { box: string; icon: string; button: string }> = {
  warning: {
    box: "bg-amber-50 border-amber-200 text-amber-900",
    icon: "text-amber-600",
    button: "bg-amber-600 hover:bg-amber-700",
  },
  danger: {
    box: "bg-red-50 border-red-200 text-red-900",
    icon: "text-red-600",
    button: "bg-red-600 hover:bg-red-700",
  },
  info: {
    box: "bg-sky-50 border-sky-200 text-sky-900",
    icon: "text-sky-600",
    button: "bg-sky-600 hover:bg-sky-700",
  },
};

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

  const tone = TONE_CLASSES[notice.tone];
  const Icon = notice.tone === "danger" ? Clock : notice.tone === "warning" ? AlertTriangle : CalendarClock;

  return (
    <div role={notice.tone === "info" ? "status" : "alert"} className={`w-full border-b ${tone.box}`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <Icon size={18} className={`${tone.icon} shrink-0`} />
        <div className="text-[13px] flex-1 min-w-[220px]">
          <p className="font-semibold">{notice.title}</p>
          <p>{notice.body}</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {notice.showConsequencesLink && (
            <Link href={CONSEQUENCES_HREF} className="text-[12px] font-semibold underline underline-offset-2">
              What happens if I don&rsquo;t renew
            </Link>
          )}
          <Link
            href={notice.ctaHref}
            className={`px-3.5 py-1.5 rounded-lg text-[12px] font-semibold text-white ${tone.button}`}
          >
            {notice.ctaLabel}
          </Link>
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
              className="p-1 rounded-md hover:bg-black/5"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
