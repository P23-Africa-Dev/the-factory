'use client';

import React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, LifeBuoy, Loader2, X } from 'lucide-react';
import { toast } from '@/lib/toast';
import { useAuth } from '@/features/auth';
import {
  billingQueryKeys,
  requestPaymentSupport,
  type PaymentSupportReason,
  type PaymentSupportRequestSummary,
} from './api';

const REASONS: { value: PaymentSupportReason; label: string; hint: string }[] = [
  {
    value: 'managed_by_factory23',
    label: 'Factory23 usually handles our payment',
    hint: 'For example, you pay by bank transfer or through our team.',
  },
  { value: 'card_payment_issue', label: "I'm having trouble paying by card", hint: 'Checkout fails, or your card is declined.' },
  { value: 'other', label: 'Something else', hint: 'Tell us below.' },
];

function formatDay(iso: string | null | undefined): string {
  if (!iso) return 'recently';
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * "Need help paying? Contact Factory23", same as the web: the request is saved
 * for the control dashboard and emailed to the Factory23 billing inbox.
 */
export function PaymentSupportButton({
  existing,
}: {
  existing?: PaymentSupportRequestSummary | null;
}): React.ReactElement {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const email = (user as { email?: string } | null)?.email;
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState<PaymentSupportReason | null>(null);
  const [message, setMessage] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState<PaymentSupportRequestSummary | null>(null);

  const mutation = useMutation({
    mutationFn: (value: PaymentSupportReason) =>
      requestPaymentSupport({ reason: value, message: message.trim() || undefined }),
    onSuccess: async (data) => {
      setSent(data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: billingQueryKeys.status }),
        queryClient.invalidateQueries({ queryKey: billingQueryKeys.plans }),
      ]);
    },
    onError: (err: { message?: string }) => toast.error(err?.message || "Couldn't send your request. Try again."),
  });

  const request = sent ?? existing ?? null;

  if (request && !open) {
    return (
      <p className="flex items-start gap-2 rounded-2xl border border-white/10 bg-white/5 p-3 text-[13px] text-white/75">
        <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[#9BDD7C]" />
        <span>
          Payment help requested on {formatDay(request.created_at)}. The Factory23 team will contact you
          {email ? ` at ${email}` : ''}.
        </span>
      </p>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setError(null);
        }}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/20 px-4 py-3 text-[13px] font-semibold text-white"
      >
        <LifeBuoy size={16} />
        Need help paying? Contact Factory23
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="payment-support-title"
          className="fixed inset-0 z-[10002] flex items-end justify-center bg-black/60 px-4 pb-6 sm:items-center"
        >
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-[24px] bg-white p-5 text-[#0B252C]">
            <div className="flex items-start justify-between gap-3">
              <h2 id="payment-support-title" className="text-lg font-bold">
                {sent ? 'Request sent' : 'Get help with your payment'}
              </h2>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="rounded-md p-1 text-gray-400">
                <X size={16} />
              </button>
            </div>

            {sent ? (
              <div className="mt-3 space-y-4 text-sm leading-6 text-gray-600">
                <p>
                  {sent.already_open
                    ? "You already have a request open, so we haven't sent another one."
                    : 'Thanks. The Factory23 billing team has your request.'}{' '}
                  They&rsquo;ll contact you{email ? ` at ${email}` : ''} to sort out your renewal.
                </p>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="w-full rounded-xl bg-[#0B252C] px-4 py-2.5 text-sm font-semibold text-white"
                >
                  Done
                </button>
              </div>
            ) : (
              <form
                className="mt-3 space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!reason) {
                    setError('Choose what you need help with first.');
                    return;
                  }
                  mutation.mutate(reason);
                }}
              >
                <p className="text-sm leading-6 text-gray-600">
                  Tell us what&rsquo;s going on and the Factory23 team will contact you to sort out your renewal.
                </p>
                {REASONS.map((option) => (
                  <label
                    key={option.value}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${
                      reason === option.value ? 'border-[#0B252C] bg-gray-50' : 'border-gray-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="payment-support-reason"
                      value={option.value}
                      checked={reason === option.value}
                      onChange={() => {
                        setReason(option.value);
                        setError(null);
                      }}
                      className="mt-1"
                    />
                    <span>
                      <span className="block text-sm font-semibold">{option.label}</span>
                      <span className="block text-xs text-gray-500">{option.hint}</span>
                    </span>
                  </label>
                ))}
                {error && <p className="text-[13px] text-red-600">{error}</p>}
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={1000}
                  rows={3}
                  placeholder="Anything we should know? (optional)"
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-[#0B252C] outline-none focus:border-[#0B252C]"
                />
                <button
                  type="submit"
                  disabled={mutation.isPending}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0B252C] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {mutation.isPending && <Loader2 size={16} className="animate-spin" />}
                  {mutation.isPending ? 'Sending…' : 'Send request'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
