'use client';

import React, { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { OverlayPortal } from './OverlayPortal';

export interface UnsavedChangesDialogProps {
  open: boolean;
  onContinueEditing: () => void;
  onDiscardChanges: () => void;
}

/**
 * Confirmation dialog displayed when a user attempts to dismiss a form modal
 * with unsaved changes.
 *
 * Enforces strict confirmation policy:
 * - Cannot be dismissed via backdrop click, swipe-down, or Escape key.
 * - Defaults focus to the safer action ("Continue Editing").
 * - Restores focus to the previously active element when "Continue Editing" is chosen.
 */
export function UnsavedChangesDialog({
  open,
  onContinueEditing,
  onDiscardChanges,
}: UnsavedChangesDialogProps): React.ReactElement | null {
  const continueButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    // Focus the safer action by default.
    const focusTimer = setTimeout(() => {
      continueButtonRef.current?.focus();
    }, 0);

    // Block Escape from dismissing either this dialog or the underlying form.
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  if (!open) return null;

  const handleContinue = () => {
    const prev = previousFocusRef.current;
    onContinueEditing();
    if (prev && prev.isConnected) {
      setTimeout(() => prev.focus(), 0);
    }
  };

  return (
    <OverlayPortal>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="unsaved-changes-title"
        aria-describedby="unsaved-changes-description"
        data-unsaved-changes-dialog="true"
        className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/75 backdrop-blur-sm px-6 font-sans"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
      >
        <div
          className="relative z-10 w-full max-w-sm rounded-3xl border border-white/12 bg-[#0B2330] p-6 text-center text-white shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-full bg-amber-400/15">
            <AlertTriangle className="h-6 w-6 text-amber-400" aria-hidden="true" />
          </div>

          <h3 id="unsaved-changes-title" className="text-base font-bold text-white">
            Unsaved changes
          </h3>
          <p
            id="unsaved-changes-description"
            className="mt-2 text-xs leading-relaxed text-white/65"
          >
            You have unsaved changes. Are you sure you want to close this form? Your changes will be
            lost.
          </p>

          <div className="mt-5 flex gap-3">
            <button
              ref={continueButtonRef}
              type="button"
              onClick={handleContinue}
              className="flex-1 h-11 rounded-xl border border-white/15 bg-white/10 text-xs font-bold text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#75ADAF] transition-colors cursor-pointer"
            >
              Continue Editing
            </button>
            <button
              type="button"
              onClick={onDiscardChanges}
              className="flex-1 h-11 rounded-xl bg-[#FD6046] hover:bg-[#E0533C] text-xs font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FD6046] transition-colors cursor-pointer"
            >
              Discard Changes
            </button>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}
