'use client';

import React from 'react';
import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarClock, Clock, X } from 'lucide-react';
import { toast } from '@/lib/toast';
import { billingQueryKeys, createBillingPortalUrl, getBillingStatus, openStripePage } from './api';
import { billingNotice } from './billingNotice';

const DISMISS_KEY = 'billing.renewal_notice_dismissed';

const TONES = {
  warning: { box: 'bg-amber-500/15 border-amber-400/30 text-amber-100', icon: 'text-amber-300', button: 'bg-amber-500 text-[#0A1D25]' },
  danger: { box: 'bg-red-500/15 border-red-400/30 text-red-100', icon: 'text-red-300', button: 'bg-red-500 text-white' },
  info: { box: 'bg-sky-500/15 border-sky-400/30 text-sky-100', icon: 'text-sky-300', button: 'bg-sky-500 text-[#0A1D25]' },
} as const;

/**
 * Manager mode banner: overdue, last day and "plan ends soon" notices for
 * owners and admins, same rules and wording as the web dashboard.
 */
export function BillingBanner(): React.ReactElement | null {
  const [dismissed, setDismissed] = React.useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  const { data } = useQuery({
    queryKey: billingQueryKeys.status,
    queryFn: getBillingStatus,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });

  const portal = useMutation({
    mutationFn: createBillingPortalUrl,
    onSuccess: openStripePage,
    onError: () => toast.error('Unable to open billing right now. Try again shortly.'),
  });

  const notice = billingNotice(data);
  if (!notice || (notice.dismissible && dismissed)) return null;

  const tone = TONES[notice.tone];
  const Icon = notice.tone === 'danger' ? Clock : notice.tone === 'warning' ? AlertTriangle : CalendarClock;

  return (
    <div role={notice.tone === 'info' ? 'status' : 'alert'} className={`mx-4 mt-3 rounded-2xl border p-3.5 ${tone.box}`}>
      <div className="flex items-start gap-3">
        <Icon size={18} className={`${tone.icon} mt-0.5 shrink-0`} />
        <div className="flex-1 text-[13px] leading-5">
          <p className="font-semibold text-white">{notice.title}</p>
          <p className="mt-0.5">{notice.body}</p>
          <div className="mt-2.5 flex flex-wrap items-center gap-3">
            {notice.action === 'renew' ? (
              <Link href="/manager/billing" className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${tone.button}`}>
                {notice.ctaLabel}
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => portal.mutate()}
                disabled={portal.isPending}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60 ${tone.button}`}
              >
                {notice.ctaLabel}
              </button>
            )}
            {!notice.dismissible && (
              <Link href="/manager/billing#what-happens" className="text-xs font-semibold underline underline-offset-2">
                What happens if I don&rsquo;t renew
              </Link>
            )}
          </div>
        </div>
        {notice.dismissible && (
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => {
              setDismissed(true);
              try {
                window.sessionStorage.setItem(DISMISS_KEY, '1');
              } catch {
                // sessionStorage unavailable: dismissal lasts for this screen only.
              }
            }}
            className="rounded-md p-1 text-white/60"
          >
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
