/**
 * Toast utility — wraps sonner for consistent toast API across the app.
 * Matches the mobile app's toast.ts surface so feature code ports cleanly.
 *
 * Identical toasts replace each other (same id) instead of stacking: tapping a
 * failing button five times shows one message, not five.
 */
import { toast as sonnerToast } from 'sonner';

export type ToastAction = { label: string; onClick: () => void };
export type ToastOptions = { action?: ToastAction; id?: string; duration?: number };

/** Stable id from the text, so repeats of the same message dedupe. */
export function toastId(kind: string, title: string, description?: string): string {
  return `${kind}:${title}:${description ?? ''}`;
}

function opts(kind: string, title: string, description: string | undefined, o?: ToastOptions) {
  return {
    description,
    id: o?.id ?? toastId(kind, title, description),
    ...(o?.action ? { action: { label: o.action.label, onClick: o.action.onClick } } : {}),
    ...(o?.duration ? { duration: o.duration } : {}),
  };
}

export const toast = {
  success(title: string, description?: string, o?: ToastOptions) {
    sonnerToast.success(title, opts('success', title, description, o));
  },
  error(title: string, description?: string, o?: ToastOptions) {
    sonnerToast.error(title, opts('error', title, description, o));
  },
  info(title: string, description?: string, o?: ToastOptions) {
    sonnerToast.info(title, opts('info', title, description, o));
  },
  warning(title: string, description?: string, o?: ToastOptions) {
    sonnerToast.warning(title, opts('warning', title, description, o));
  },
};
