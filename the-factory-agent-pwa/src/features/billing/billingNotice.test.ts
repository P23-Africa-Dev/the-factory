import { describe, expect, it } from 'vitest';
import type { BillingStatus } from './api';
import { billingNotice } from './billingNotice';

const base: BillingStatus = {
  company_name: 'Marvel DC',
  billing_enforced: true,
  subscription_status: 'grace',
  is_overdue: true,
  renewal_required: true,
  auto_renews: false,
  days_until_period_end: -5,
  is_demo: false,
  has_active_subscription: true,
  plan_key: 'up_to_5',
  billing_interval: 'monthly',
  assigned_plan_key: 'up_to_5',
  assigned_billing_interval: 'monthly',
  can_manage_billing: true,
  // Plan ended Dec 5; grace ends at the start of Dec 12 (local time).
  current_period_end: new Date(2026, 11, 5).toISOString(),
  grace_ends_at: new Date(2026, 11, 12).toISOString(),
  seat_usage: { used: 3, limit: 5, remaining: 2 },
};

describe('billingNotice', () => {
  it('counts down to the last day and names the lock day', () => {
    const notice = billingNotice(base, new Date(2026, 11, 10, 12));
    expect(notice?.title).toBe('Your subscription is overdue · 2 days left');
    expect(notice?.body).toContain('Renew by Friday, Dec 11');
    expect(notice?.body).toContain('locked on Saturday, Dec 12 for everyone on your team, including agents');
    expect(notice?.action).toBe('renew');
  });

  it('turns into the last day notice on the final day', () => {
    const notice = billingNotice(base, new Date(2026, 11, 11, 9));
    expect(notice?.tone).toBe('danger');
    expect(notice?.title).toBe('Last day to renew');
  });

  it('shows nothing to supervisors and agents', () => {
    expect(billingNotice({ ...base, can_manage_billing: false }, new Date(2026, 11, 10))).toBeNull();
  });

  it('shows nothing when billing enforcement is off', () => {
    expect(billingNotice({ ...base, billing_enforced: false }, new Date(2026, 11, 10))).toBeNull();
  });
});
