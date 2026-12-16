/**
 * Billing API for the agent app. Same endpoints and payloads as the web app
 * (lib/api/billing.ts), so both apps show the same status and renew the same way.
 */
import { Capacitor } from '@capacitor/core';
import { client } from '@/lib/api/client';

export type BillingPlan = {
  key: string;
  label: string;
  seat_limit: number;
  monthly_amount: number;
  annual_amount: number;
  monthly_amount_display: string;
  annual_amount_display: string;
  monthly_available?: boolean;
  annual_available?: boolean;
};

export type PaymentSupportReason = 'managed_by_factory23' | 'card_payment_issue' | 'other';

export type PaymentSupportRequestSummary = {
  id: number;
  status: string;
  reason: string;
  created_at: string | null;
  already_open?: boolean;
};

export type BillingStatus = {
  company_name: string;
  billing_enforced: boolean;
  subscription_status: string;
  is_overdue?: boolean;
  renewal_required?: boolean;
  auto_renews?: boolean;
  days_until_period_end?: number | null;
  is_demo?: boolean;
  workspace_locked?: boolean;
  workspace_contacts?: { name: string; role: string }[];
  grace_period_days?: number;
  payment_support_request?: PaymentSupportRequestSummary | null;
  has_active_subscription: boolean;
  plan_key: string | null;
  billing_interval: string | null;
  assigned_plan_key: string | null;
  assigned_billing_interval: string | null;
  can_manage_billing: boolean;
  current_period_end: string | null;
  grace_ends_at: string | null;
  seat_usage: { used: number; limit: number | null; remaining: number | null };
  payment_method?: { last_four: string | null } | null;
};

type Envelope<T> = { data: T };

export const billingQueryKeys = {
  status: ['billing', 'status'] as const,
  plans: ['billing', 'plans'] as const,
};

export async function getBillingStatus(): Promise<BillingStatus> {
  const res = await client.get<Envelope<BillingStatus>>('/billing/status');
  return res.data.data;
}

export async function getBillingPlans(): Promise<{ plans: BillingPlan[]; billing_status: BillingStatus }> {
  const res = await client.get<Envelope<{ plans: BillingPlan[]; billing_status: BillingStatus }>>('/billing/plans');
  return res.data.data;
}

export async function createRenewalCheckout(payload: {
  plan_key: string;
  interval: 'monthly' | 'annual';
  context: 'renewal' | 'upgrade';
}): Promise<string> {
  const res = await client.post<Envelope<{ checkout_url: string }>>('/billing/checkout', payload);
  return res.data.data.checkout_url;
}

/** "Need help paying? Contact Factory23": recorded for the control dashboard and emailed to support. */
export async function requestPaymentSupport(payload: {
  reason: PaymentSupportReason;
  message?: string;
}): Promise<PaymentSupportRequestSummary> {
  const res = await client.post<Envelope<PaymentSupportRequestSummary>>('/billing/support-request', payload);
  return res.data.data;
}

export async function createBillingPortalUrl(): Promise<string> {
  const res = await client.post<Envelope<{ portal_url: string }>>('/billing/portal');
  return res.data.data.portal_url;
}

/**
 * Stripe pages open in the system browser on the installed app (APK), and in
 * the same tab on the PWA. The app rechecks access when it returns to the
 * foreground, so it picks the renewal up on its own.
 */
export function openStripePage(url: string): void {
  let native = false;
  try {
    native = Capacitor.isNativePlatform();
  } catch {
    native = false;
  }

  if (native) {
    window.open(url, '_system');
    return;
  }

  window.location.href = url;
}
