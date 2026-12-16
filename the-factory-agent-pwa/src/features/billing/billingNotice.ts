/**
 * Which billing notice to show, mirroring the web banner
 * (components/billing/subscription-status-banner.tsx) word for word.
 *
 * Owners and admins only. Supervisors, members and agents keep working as
 * normal during the grace period and only see the neutral lock screen once
 * the workspace is actually locked.
 */
import type { BillingStatus } from './api';
import { daysLeftLabel, formatDay, formatShortDate, graceDates } from './grace';

const UPCOMING_RENEWAL_DAYS = 7;

export type BillingNotice = {
  tone: 'warning' | 'danger' | 'info';
  title: string;
  body: string;
  ctaLabel: string;
  /** 'renew' opens the in-app renewal screen; 'portal' opens Stripe to fix payment. */
  action: 'renew' | 'portal';
  dismissible: boolean;
};

export function billingNotice(status: BillingStatus | undefined, now: Date = new Date()): BillingNotice | null {
  if (!status || !status.billing_enforced || status.is_demo || !status.can_manage_billing) return null;

  if (status.is_overdue) {
    const pastDue = status.subscription_status === 'past_due';
    const grace = graceDates(status.grace_ends_at, now);
    const ctaLabel = pastDue ? 'Update payment' : 'Renew now';
    const action = pastDue ? 'portal' : 'renew';

    if (grace && grace.daysLeft <= 1) {
      return {
        tone: 'danger',
        title: 'Last day to renew',
        body: pastDue
          ? `Update your payment method today to avoid your workspace being locked tomorrow, ${formatDay(grace.lockDay)}.`
          : `Renew today to avoid your workspace being locked tomorrow, ${formatDay(grace.lockDay)}.`,
        ctaLabel,
        action,
        dismissible: false,
      };
    }

    const ended = formatShortDate(status.current_period_end);
    const countdown = grace ? ` · ${daysLeftLabel(grace.daysLeft)}` : '';
    const consequence = grace
      ? ` If it isn't ${pastDue ? 'updated' : 'renewed'}, your workspace will be locked on ${formatDay(grace.lockDay)} for everyone on your team, including agents, until you ${pastDue ? 'update it' : 'renew'}. Your data stays safe.`
      : ' Your data stays safe.';

    return {
      tone: 'warning',
      title: (pastDue ? 'Your last payment failed' : 'Your subscription is overdue') + countdown,
      body: pastDue
        ? `Update your payment method${grace ? ` by ${formatDay(grace.lastDay)}` : ''} to keep using Factory23.${consequence}`
        : `Your plan ended${ended ? ` on ${ended}` : ''}. Renew${grace ? ` by ${formatDay(grace.lastDay)}` : ''} to keep using Factory23.${consequence}`,
      ctaLabel,
      action,
      dismissible: false,
    };
  }

  const days = status.days_until_period_end;

  if (status.subscription_status === 'active' && typeof days === 'number' && days >= 0 && days <= UPCOMING_RENEWAL_DAYS) {
    const ends = formatShortDate(status.current_period_end);

    if (status.auto_renews) {
      // Stripe charges the saved card itself; only speak up without one.
      if (status.payment_method?.last_four) return null;

      return {
        tone: 'info',
        title: `Your plan renews on ${ends ?? 'soon'}`,
        body: "There's no card on file for the renewal. Add one to keep your team working without interruption.",
        ctaLabel: 'Add card',
        action: 'portal',
        dismissible: true,
      };
    }

    return {
      tone: 'info',
      title: `Your plan ends on ${ends ?? 'soon'}`,
      body: 'Renew before then to keep your team working without interruption.',
      ctaLabel: 'Renew plan',
      action: 'renew',
      dismissible: true,
    };
  }

  return null;
}
