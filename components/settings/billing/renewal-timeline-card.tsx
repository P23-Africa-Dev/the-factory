"use client";

import { Check, Lock, ShieldCheck } from "lucide-react";
import { SettingsSectionCard } from "@/components/settings/settings-section-card";
import type { BillingStatus } from "@/lib/api/billing";
import { formatDay, formatShortDate, graceDates } from "@/lib/billing/grace";

type Step = {
  when: string;
  label: string;
  note: string;
  state: "done" | "current" | "upcoming";
  tone: "neutral" | "warning" | "danger";
};

const STEP_CLASSES: Record<Step["tone"], string> = {
  neutral: "border-gray-200 bg-gray-50 text-dash-dark",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  danger: "border-red-200 bg-red-50 text-red-900",
};

const CONSEQUENCES = [
  "Everyone on your team loses access to the dashboard, map, CRM, projects, workforce and payroll.",
  "The agent app stops working, including clock in, tasks and location tracking.",
  "Supervisors and agents see a notice asking them to contact you or another admin.",
];

/**
 * "What happens if you don't renew": a three step timeline plus a plain list
 * of consequences. Owners and admins only (the Billing tab is theirs).
 */
export function RenewalTimelineCard({ status }: { status: BillingStatus }) {
  const grace = graceDates(status.grace_ends_at);
  const locked = status.subscription_status === "suspended";
  const ended = formatShortDate(status.current_period_end);

  const steps: Step[] = [
    {
      when: ended ?? "Plan end",
      label: "Plan ended",
      note: "Full access continues",
      state: "done",
      tone: "neutral",
    },
    {
      when: grace ? `${ended ?? ""} to ${formatDay(grace.lastDay)}` : "Grace period",
      label: "Grace period",
      note: locked ? "Ended without renewal" : "Renew in this window",
      state: locked ? "done" : "current",
      tone: "warning",
    },
    {
      when: grace ? `From ${formatDay(grace.lockDay)}` : "After grace",
      label: "Workspace locked",
      note: "Until someone renews",
      state: locked ? "current" : "upcoming",
      tone: "danger",
    },
  ];

  return (
    <div id="what-happens" className="scroll-mt-24">
      <SettingsSectionCard
        title={locked ? "Your workspace is locked" : "What happens if you don't renew"}
        description={
          locked
            ? "Renew to give everyone access again straight away."
            : "Your team keeps full access until the grace period ends."
        }
        scope="billing"
      >
        <div className="space-y-5">
          <ol className="grid gap-3 sm:grid-cols-3">
            {steps.map((step) => (
              <li
                key={step.label}
                aria-current={step.state === "current" ? "step" : undefined}
                className={`rounded-xl border p-3 ${STEP_CLASSES[step.tone]} ${
                  step.state === "current" ? "ring-2 ring-offset-1 ring-current" : ""
                } ${step.state === "upcoming" ? "opacity-80" : ""}`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide opacity-80">{step.when}</p>
                <p className="text-[14px] font-bold mt-1 flex items-center gap-1.5">
                  {step.state === "done" && <Check size={14} />}
                  {step.label === "Workspace locked" && <Lock size={14} />}
                  {step.label}
                </p>
                <p className="text-[12px] mt-0.5">{step.note}</p>
              </li>
            ))}
          </ol>

          <div>
            <p className="text-[13px] font-semibold text-dash-dark">
              {locked ? "While the workspace is locked" : "If the workspace is locked"}
            </p>
            <ul className="mt-2 space-y-1.5 text-[13px] text-gray-600 list-disc pl-5">
              {CONSEQUENCES.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-green-100 bg-green-50 p-3 text-[13px] text-green-800">
            <ShieldCheck size={16} className="shrink-0 mt-0.5" />
            <p>Nothing is deleted. Renewing restores access for everyone straight away.</p>
          </div>
        </div>
      </SettingsSectionCard>
    </div>
  );
}
