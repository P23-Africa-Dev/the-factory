'use client';

import React from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, Loader2, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { toast } from '@/lib/toast';
import {
  billingQueryKeys,
  createRenewalCheckout,
  getBillingPlans,
  openStripePage,
  type BillingPlan,
  type BillingStatus,
} from './api';
import { daysLeftLabel, formatDay, formatShortDate, graceDates } from './grace';
import { PaymentSupportButton } from './PaymentSupportButton';

type Interval = 'monthly' | 'annual';

const CONSEQUENCES = [
  'Everyone on your team loses access to the dashboard, map, CRM, projects, workforce and payroll.',
  'The agent app stops working, including clock in, tasks and location tracking.',
  'Supervisors and agents see a notice asking them to contact you or another admin.',
];

function includedCredits(plan: BillingPlan): number {
  return Math.round((plan.monthly_amount / 100) * 0.05 * 100);
}

function available(plan: BillingPlan, interval: Interval): boolean {
  return interval === 'monthly' ? plan.monthly_available ?? true : plan.annual_available ?? true;
}

function price(plan: BillingPlan, interval: Interval): string {
  return interval === 'monthly' ? plan.monthly_amount_display : plan.annual_amount_display;
}

/**
 * In-app renewal, matching the web renewal page: the current plan is front
 * and centre with a Renew button. Switching monthly/annual and choosing
 * another plan only appear when the owner asks for them.
 */
export function RenewPlanPanel({ showTimeline = true }: { showTimeline?: boolean }): React.ReactElement {
  const [selectedInterval, setSelectedInterval] = React.useState<Interval | null>(null);
  const [showAllPlans, setShowAllPlans] = React.useState(false);
  const [pendingKey, setPendingKey] = React.useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: billingQueryKeys.plans,
    queryFn: getBillingPlans,
    refetchOnWindowFocus: true,
  });

  const status: BillingStatus | undefined = data?.billing_status;
  const currentPlanKey = status?.plan_key ?? status?.assigned_plan_key ?? null;
  const currentInterval = status?.billing_interval ?? status?.assigned_billing_interval ?? null;
  const interval: Interval = selectedInterval ?? (currentInterval === 'annual' ? 'annual' : 'monthly');
  const otherInterval: Interval = interval === 'monthly' ? 'annual' : 'monthly';
  const plans = React.useMemo(
    () => [...(data?.plans ?? [])].sort((a, b) => a.seat_limit - b.seat_limit),
    [data?.plans],
  );
  const currentPlan = plans.find((p) => p.key === currentPlanKey) ?? null;
  const usedSeats = status?.seat_usage.used ?? 0;

  const checkout = useMutation({
    mutationFn: async (plan: BillingPlan) => {
      setPendingKey(plan.key);
      return createRenewalCheckout({
        plan_key: plan.key,
        interval,
        context: plan.key === currentPlanKey ? 'renewal' : 'upgrade',
      });
    },
    onSuccess: (url) => {
      setPendingKey(null);
      openStripePage(url);
    },
    onError: (err: { message?: string }) => {
      setPendingKey(null);
      toast.error(err?.message || 'Unable to start checkout. Try again shortly.');
    },
  });

  if (isLoading) {
    return (
      <div className="flex justify-center py-14">
        <Loader2 className="animate-spin text-white/50" size={26} />
      </div>
    );
  }

  if (error || !status) {
    return <p className="py-10 text-center text-sm text-white/60">Unable to load your plan. Check your connection and try again.</p>;
  }

  if (!status.can_manage_billing) {
    return <p className="py-10 text-center text-sm text-white/60">Only the workspace owner or an admin can manage billing.</p>;
  }

  const grace = graceDates(status.grace_ends_at);
  const locked = status.subscription_status === 'suspended' && Boolean(status.workspace_locked);
  const annualSavings =
    currentPlan && currentPlan.monthly_amount > 0
      ? Math.round((1 - currentPlan.annual_amount / (currentPlan.monthly_amount * 12)) * 100)
      : 0;
  const busy = checkout.isPending;

  return (
    <div className="space-y-3">
      {currentPlan && !showAllPlans ? (
        <div className="rounded-[24px] bg-white p-5 text-[#0B252C]">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#4A5F64]">Your current plan</p>
          <div className="mt-2 flex items-end justify-between gap-3">
            <div>
              <p className="text-xl font-extrabold">{currentPlan.label}</p>
              <p className="mt-0.5 text-xs text-[#4A5F64]">≈ {includedCredits(currentPlan).toLocaleString()} map credits/mo</p>
            </div>
            <p className="text-2xl font-extrabold whitespace-nowrap">
              {price(currentPlan, interval)}
              <span className="text-xs font-medium text-[#4A5F64]">/{interval === 'monthly' ? 'month' : 'year'}</span>
            </p>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#F3F7F6] px-3.5 py-2 text-[13px]">
            <span>
              Billed <span className="font-semibold">{interval === 'monthly' ? 'monthly' : 'annually'}</span>
              {currentInterval && interval !== currentInterval && (
                <span className="text-[#4A5F64]"> (changed from {currentInterval})</span>
              )}
            </span>
            {available(currentPlan, otherInterval) && (
              <button
                type="button"
                onClick={() => setSelectedInterval(otherInterval)}
                disabled={busy}
                className="font-semibold text-[#1E5A69] underline underline-offset-2 disabled:opacity-50"
              >
                {otherInterval === 'annual'
                  ? `Switch to annual${annualSavings > 0 ? `, save ${annualSavings}%` : ''}`
                  : 'Switch to monthly'}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => checkout.mutate(currentPlan)}
            disabled={busy || !available(currentPlan, interval)}
            className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#9BDD7C] px-5 py-3 text-[15px] font-semibold text-[#0B252C] disabled:opacity-60"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
            {busy
              ? 'Opening checkout…'
              : !available(currentPlan, interval)
                ? 'Unavailable, contact support'
                : `Renew ${currentPlan.label}`}
          </button>

          <p className="mt-3 text-center text-[13px] text-[#4A5F64]">
            Need more seats or a smaller team plan?{' '}
            <button
              type="button"
              onClick={() => setShowAllPlans(true)}
              disabled={busy}
              className="font-semibold text-[#1E5A69] underline underline-offset-2 disabled:opacity-50"
            >
              Change plan
            </button>
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {currentPlan && (
            <button
              type="button"
              onClick={() => setShowAllPlans(false)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/70"
            >
              <ArrowLeft size={14} />
              Back to my current plan
            </button>
          )}

          <div className="inline-flex rounded-full bg-white/10 p-1">
            {(['monthly', 'annual'] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setSelectedInterval(value)}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold capitalize ${
                  interval === value ? 'bg-white text-[#0B252C]' : 'text-white/60'
                }`}
              >
                {value}
              </button>
            ))}
          </div>

          {plans.map((plan) => {
            const isCurrent = plan.key === currentPlanKey;
            const tooSmall = plan.seat_limit < usedSeats;
            const disabled = busy || tooSmall || !available(plan, interval);
            return (
              <div
                key={plan.key}
                className={`flex items-center gap-3 rounded-2xl border p-3.5 ${
                  isCurrent ? 'border-[#9BDD7C]/60 bg-white/10' : 'border-white/10 bg-white/5'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-semibold text-white">
                    {plan.label}
                    {isCurrent && (
                      <span className="rounded-full bg-[#9BDD7C]/25 px-2 py-0.5 text-[10px] font-bold uppercase text-[#9BDD7C]">
                        Current
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-white/50">
                    {price(plan, interval)}/{interval === 'monthly' ? 'mo' : 'yr'}
                    {tooSmall ? ' · Remove team members first' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => checkout.mutate(plan)}
                  disabled={disabled}
                  className="min-w-[88px] rounded-xl bg-[#9BDD7C] px-3 py-2 text-xs font-semibold text-[#0B252C] disabled:opacity-40"
                >
                  {pendingKey === plan.key && busy ? (
                    <Loader2 size={14} className="mx-auto animate-spin" />
                  ) : tooSmall ? (
                    'Too small'
                  ) : isCurrent ? (
                    'Renew'
                  ) : (
                    'Choose'
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Manual payments and Stripe problems: hand the renewal to the Factory23 team.
          Kept right under the card so it's visible without scrolling, as on the web. */}
      <div className="space-y-1.5">
        {!status.payment_support_request && (
          <p className="text-center text-xs text-white/60">Paying another way, or card not working?</p>
        )}
        <PaymentSupportButton existing={status.payment_support_request} />
      </div>

      {showTimeline && (status.is_overdue || locked) && (
        <div id="what-happens" className="rounded-[24px] border border-white/10 bg-white/5 p-4">
          <p className="text-sm font-semibold text-white">
            {locked ? 'Your workspace is locked' : "What happens if you don't renew"}
          </p>
          <ol className="mt-3 space-y-2 text-[13px]">
            <li className="flex items-center gap-2 text-white/70">
              <Check size={14} /> Plan ended{formatShortDate(status.current_period_end) ? ` on ${formatShortDate(status.current_period_end)}` : ''}
            </li>
            <li className={`flex items-center gap-2 ${locked ? 'text-white/70' : 'text-amber-200 font-semibold'}`}>
              {locked ? <Check size={14} /> : <span className="h-2 w-2 rounded-full bg-amber-300" />}
              Grace period{grace ? ` until ${formatDay(grace.lastDay)}` : ''}
              {!locked && grace ? ` · ${daysLeftLabel(Math.max(grace.daysLeft, 1))}` : ''}
            </li>
            <li className={`flex items-center gap-2 ${locked ? 'text-red-200 font-semibold' : 'text-white/60'}`}>
              <Lock size={14} /> Workspace locked{grace ? ` from ${formatDay(grace.lockDay)}` : ''}
            </li>
          </ol>
          <p className="mt-4 text-xs font-semibold text-white/80">
            {locked ? 'While the workspace is locked' : 'If the workspace is locked'}
          </p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-white/60">
            {CONSEQUENCES.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
            <ShieldCheck size={14} className="mt-0.5 shrink-0" />
            Nothing is deleted. Renewing restores access for everyone straight away.
          </p>
        </div>
      )}
    </div>
  );
}
