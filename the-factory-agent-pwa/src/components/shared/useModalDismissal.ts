'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { UnsavedChangesDialogProps } from './UnsavedChangesDialog';

export type ModalDismissalMode = 'standard' | 'form' | 'confirmation';

/**
 * Deep structural equality helper for accurate dirty-state detection across
 * text, selects, checkboxes, dates, files, arrays, and nested objects.
 */
export function areFormValuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;

  if (a == null || b == null) return false;

  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }

  if (typeof File !== 'undefined' && a instanceof File && b instanceof File) {
    return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
  }

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!areFormValuesEqual(a[i], b[i])) return false;
    }
    return true;
  }

  if (typeof a === 'object' && typeof b === 'object') {
    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;
    const keysA = Object.keys(objA);
    const keysB = Object.keys(objB);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(objB, key)) return false;
      if (!areFormValuesEqual(objA[key], objB[key])) return false;
    }
    return true;
  }

  return false;
}

export interface UseModalDismissalOptions {
  /** Whether the modal is currently mounted/visible. */
  open: boolean;
  /** Dismissal policy for this modal. */
  mode: ModalDismissalMode;
  /** Whether the form currently has unsaved changes (only used in `form` mode). */
  isDirty?: boolean;
  /** Whether an async submission/action is currently in flight (blocks dismissal). */
  isSubmitting?: boolean;
  /** Called when the modal should actually close. */
  onClose: () => void;
  /** Optional hook called when the user explicitly chooses "Discard Changes". */
  onDiscard?: () => void;
  /** Whether to listen for Escape key dismissal (default true). */
  enableEscapeKey?: boolean;
}

export interface UseModalDismissalResult {
  /** Unified handler for user-triggered close attempts (Close, Cancel, backdrop, swipe, Escape). */
  requestClose: () => void;
  /** Programmatic closure (e.g. after successful form submission) that bypasses dirty check. */
  forceClose: () => void;
  /** Handler to attach to backdrop `onClick` (no-op for confirmation modals). */
  handleBackdropClick: () => void;
  /** Whether swipe-down gesture should be disabled. */
  swipeDisabled: boolean;
  /** Whether the unsaved changes confirmation dialog is currently open. */
  showUnsavedDialog: boolean;
  /** Dismisses only the unsaved changes warning and returns to the form. */
  continueEditing: () => void;
  /** Discards unsaved changes and closes both the warning and the form. */
  discardChanges: () => void;
  /** Props ready to spread into `<UnsavedChangesDialog {...unsavedDialogProps} />`. */
  unsavedDialogProps: UnsavedChangesDialogProps;
}

/**
 * Context-aware modal dismissal controller supporting three policies:
 * - `standard`: immediate dismissal via backdrop, swipe-down, Escape, Close/Cancel.
 * - `form`: intercepts all user dismissal attempts when `isDirty` is true and shows
 *   an accessible `UnsavedChangesDialog`; blocks dismissal while `isSubmitting`.
 * - `confirmation`: disables backdrop, swipe-down, and Escape dismissal; closes only
 *   through explicit action buttons.
 */
export function useModalDismissal({
  open,
  mode,
  isDirty = false,
  isSubmitting = false,
  onClose,
  onDiscard,
  enableEscapeKey = true,
}: UseModalDismissalOptions): UseModalDismissalResult {
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false);
  const isWarningVisible = open && showUnsavedDialog;

  const stateRef = useRef({
    open,
    mode,
    isDirty,
    isSubmitting,
    showUnsavedDialog: isWarningVisible,
    onClose,
    onDiscard,
  });

  useEffect(() => {
    stateRef.current = {
      open,
      mode,
      isDirty,
      isSubmitting,
      showUnsavedDialog: isWarningVisible,
      onClose,
      onDiscard,
    };
  }, [open, mode, isDirty, isSubmitting, isWarningVisible, onClose, onDiscard]);

  const forceClose = useCallback(() => {
    setShowUnsavedDialog(false);
    stateRef.current.onClose();
  }, []);

  const requestClose = useCallback(() => {
    const s = stateRef.current;
    if (!s.open || s.isSubmitting) return;

    if (s.mode === 'confirmation') {
      // Confirmation modals do not dismiss via generic/accidental requests.
      return;
    }

    if (s.mode === 'form' && s.isDirty) {
      // Prevent duplicate confirmation dialogs.
      if (!s.showUnsavedDialog) {
        setShowUnsavedDialog(true);
      }
      return;
    }

    setShowUnsavedDialog(false);
    s.onClose();
  }, []);

  const handleBackdropClick = useCallback(() => {
    const s = stateRef.current;
    if (s.mode === 'confirmation' || s.isSubmitting || s.showUnsavedDialog) return;
    requestClose();
  }, [requestClose]);

  const continueEditing = useCallback(() => {
    setShowUnsavedDialog(false);
  }, []);

  const discardChanges = useCallback(() => {
    setShowUnsavedDialog(false);
    stateRef.current.onDiscard?.();
    stateRef.current.onClose();
  }, []);

  useEffect(() => {
    if (!open || !enableEscapeKey) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const s = stateRef.current;
      if (!s.open) return;

      // Never allow Escape to dismiss confirmation modals or while submitting or while warning is open.
      if (s.mode === 'confirmation' || s.isSubmitting || s.showUnsavedDialog) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      // If another nested modal/dialog is stacked above, ignore.
      const unsavedDialogOpen = document.querySelector('[data-unsaved-changes-dialog="true"]');
      if (unsavedDialogOpen) return;

      event.preventDefault();
      event.stopPropagation();
      requestClose();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, enableEscapeKey, requestClose]);

  const swipeDisabled = mode === 'confirmation' || isSubmitting || isWarningVisible;

  return {
    requestClose,
    forceClose,
    handleBackdropClick,
    swipeDisabled,
    showUnsavedDialog: isWarningVisible,
    continueEditing,
    discardChanges,
    unsavedDialogProps: {
      open: isWarningVisible,
      onContinueEditing: continueEditing,
      onDiscardChanges: discardChanges,
    },
  };
}
