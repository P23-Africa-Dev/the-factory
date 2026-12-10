"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, LifeBuoy, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import {
  requestPaymentSupport,
  type PaymentSupportReason,
  type PaymentSupportRequestSummary,
} from "@/lib/api/billing";
import { ApiRequestError } from "@/lib/api/onboarding";
import { useAuthStore } from "@/store/auth";

const REASONS: { value: PaymentSupportReason; label: string; hint: string }[] = [
  {
    value: "managed_by_factory23",
    label: "Factory23 usually handles our payment",
    hint: "For example, you pay by bank transfer or through our team.",
  },
  {
    value: "card_payment_issue",
    label: "I'm having trouble paying by card",
    hint: "Checkout fails, or your card is declined.",
  },
  { value: "other", label: "Something else", hint: "Tell us below." },
];

function formatDay(iso: string | null | undefined): string {
  if (!iso) return "recently";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/**
 * "Need help paying? Contact Factory23". Records a request the Factory23 team
 * follows up from the control dashboard, and emails the billing support inbox.
 * Owners and admins only (callers render it only for them).
 */
export function PaymentSupportButton({
  existing,
  tone = "dark",
}: {
  existing?: PaymentSupportRequestSummary | null;
  /** "dark" on the subscribe page, "light" inside the Billing tab. */
  tone?: "dark" | "light";
}) {
  const queryClient = useQueryClient();
  const email = useAuthStore((s) => s.user?.email);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<PaymentSupportReason | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<(PaymentSupportRequestSummary & { already_open?: boolean }) | null>(null);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!reason) throw new Error("Choose what you need help with first.");
      const res = await requestPaymentSupport({ reason, message: message.trim() || undefined });
      return res.data;
    },
    onSuccess: async (data) => {
      setSent(data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["billing-status"] }),
        queryClient.invalidateQueries({ queryKey: ["billing-plans"] }),
      ]);
    },
    onError: (err) => {
      const msg = (err as ApiRequestError).message || "Couldn't send your request. Try again.";
      if (!reason) setError(msg);
      else toast.error(msg);
    },
  });

  const request = sent ?? existing ?? null;
  const dark = tone === "dark";

  if (request && !open) {
    return (
      <p className={`flex items-start gap-2 text-[13px] ${dark ? "text-white/75" : "text-gray-600"}`}>
        <CheckCircle2 size={16} className={`shrink-0 mt-0.5 ${dark ? "text-[#9BDD7C]" : "text-green-600"}`} />
        <span>
          Payment help requested on {formatDay(request.created_at)}. The Factory23 team will contact you
          {email ? ` at ${email}` : ""}.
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
        className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-[13px] font-semibold ${
          dark
            ? "border-white/25 text-white hover:bg-white/10"
            : "border-gray-200 text-gray-700 hover:bg-gray-50"
        }`}
      >
        <LifeBuoy size={16} />
        Need help paying? Contact Factory23
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="payment-support-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 text-[#0B252C] shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h2 id="payment-support-title" className="text-lg font-bold">
                {sent ? "Request sent" : "Get help with your payment"}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setOpen(false)}
                className="rounded-md p-1 text-gray-400 hover:bg-gray-100"
              >
                <X size={16} />
              </button>
            </div>

            {sent ? (
              <div className="mt-3 space-y-4 text-[14px] leading-6 text-gray-600">
                <p>
                  {sent.already_open
                    ? "You already have a request open, so we haven't sent another one."
                    : "Thanks. The Factory23 billing team has your request."}{" "}
                  They&rsquo;ll contact you{email ? ` at ${email}` : ""} to sort out your renewal.
                </p>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="w-full rounded-xl bg-[#0B252C] px-4 py-2.5 text-[14px] font-semibold text-white"
                >
                  Done
                </button>
              </div>
            ) : (
              <form
                className="mt-3 space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!reason) {
                    setError("Choose what you need help with first.");
                    return;
                  }
                  mutation.mutate();
                }}
              >
                <p className="text-[14px] leading-6 text-gray-600">
                  Tell us what&rsquo;s going on and the Factory23 team will contact you to sort out your renewal.
                </p>

                <fieldset className="space-y-2">
                  <legend className="sr-only">What do you need help with?</legend>
                  {REASONS.map((option) => (
                    <label
                      key={option.value}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${
                        reason === option.value ? "border-[#0B252C] bg-gray-50" : "border-gray-200"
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
                        <span className="block text-[14px] font-semibold">{option.label}</span>
                        <span className="block text-[12px] text-gray-500">{option.hint}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
                {error && <p className="text-[13px] text-red-600">{error}</p>}

                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={1000}
                  rows={3}
                  placeholder="Anything we should know? (optional)"
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-[14px] outline-none focus:border-[#0B252C]"
                />

                <button
                  type="submit"
                  disabled={mutation.isPending}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0B252C] px-4 py-2.5 text-[14px] font-semibold text-white disabled:opacity-60"
                >
                  {mutation.isPending && <Loader2 size={16} className="animate-spin" />}
                  {mutation.isPending ? "Sending…" : "Send request"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
