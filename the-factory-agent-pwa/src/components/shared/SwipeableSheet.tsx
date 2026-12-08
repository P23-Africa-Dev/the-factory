'use client';

import React, { useCallback, useEffect, useRef } from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import type { ModalDismissalMode } from './useModalDismissal';

const INTERACTIVE_SELECTOR =
  'input, textarea, select, option, [contenteditable="true"], [data-no-swipe]';

function findScrollableAncestor(
  target: EventTarget | null,
  boundary: HTMLElement | null,
): HTMLElement | null {
  let node = target instanceof HTMLElement ? target : null;
  while (node && node !== boundary) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      node.scrollHeight > node.clientHeight + 1
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

export interface SwipeToDismissOptions {
  /** Disable swipe-down (e.g. while submitting or in confirmation mode). */
  disabled?: boolean;
  /** Minimum downward distance in px to dismiss (default 88). */
  threshold?: number;
  /** Dismissal policy mode. In `confirmation` mode swipe is disabled. */
  dismissMode?: ModalDismissalMode;
  /**
   * When true (in `form` mode), swiping past threshold snaps the sheet back to rest
   * and invokes `onClose` (which opens the unsaved-changes confirmation) instead of
   * sliding the sheet off-screen.
   */
  interceptDismiss?: boolean;
}

/**
 * Adds smooth downward swipe-to-dismiss to any bottom sheet or modal container
 * (works on both regular `div` and `framer-motion` `motion.div` via CSS `translate`,
 * which composes independently of `transform`).
 *
 * - On touch devices: swipe down from the handle/header, or from anywhere inside
 *   the sheet when its scrollable container is at `scrollTop === 0`.
 * - On desktop/mouse: drag down from the top handle/header area (top 64px).
 * - Never interferes with form inputs, selects, textareas, or normal scrolling.
 */
export function useSwipeToDismiss<T extends HTMLElement = HTMLDivElement>(
  onClose?: () => void,
  options: SwipeToDismissOptions = {},
) {
  const {
    disabled = false,
    threshold = 88,
    dismissMode = 'standard',
    interceptDismiss = false,
  } = options;
  const effectiveDisabled = disabled || dismissMode === 'confirmation';
  const sheetRef = useRef<T | null>(null);
  const onCloseRef = useRef(onClose);
  const interceptRef = useRef(interceptDismiss);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    interceptRef.current = interceptDismiss;
  }, [interceptDismiss]);

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
      }
    };
  }, []);

  const gestureRef = useRef<{
    active: boolean;
    dragging: boolean;
    cancelled: boolean;
    startX: number;
    startY: number;
    lastY: number;
    startTime: number;
    scrollable: HTMLElement | null;
  }>({
    active: false,
    dragging: false,
    cancelled: false,
    startX: 0,
    startY: 0,
    lastY: 0,
    startTime: 0,
    scrollable: null,
  });

  const resetVisual = useCallback((el: HTMLElement | null, animate: boolean) => {
    if (!el) return;
    if (animate) {
      el.style.transition = 'translate 220ms cubic-bezier(0.32, 0.72, 0, 1)';
      el.style.translate = '0px 0px';
      const clearTimer = setTimeout(() => {
        el.style.transition = '';
        el.style.translate = '';
      }, 230);
      dismissTimerRef.current = clearTimer;
    } else {
      el.style.transition = '';
      el.style.translate = '';
    }
  }, []);

  const finishGesture = useCallback(
    (el: HTMLElement | null) => {
      const g = gestureRef.current;
      if (!g.active) return;
      const wasDragging = g.dragging;
      const offset = Math.max(0, g.lastY - g.startY);
      const elapsed = Math.max(1, Date.now() - g.startTime);
      const velocity = offset / elapsed;

      g.active = false;
      g.dragging = false;
      g.cancelled = false;
      g.scrollable = null;

      if (!wasDragging) return;

      const shouldDismiss = offset > threshold || (offset > 36 && velocity > 0.45);
      if (shouldDismiss && onCloseRef.current) {
        if (interceptRef.current) {
          // Dirty form: snap the sheet cleanly back while triggering the unsaved-changes confirmation.
          resetVisual(el, true);
          onCloseRef.current();
          return;
        }
        if (el) {
          el.style.transition = 'translate 180ms cubic-bezier(0.32, 0.72, 0, 1)';
          el.style.translate = '0px 100%';
        }
        if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = setTimeout(() => {
          onCloseRef.current?.();
          if (el) {
            el.style.transition = '';
            el.style.translate = '';
          }
        }, 160);
      } else {
        resetVisual(el, true);
      }
    },
    [threshold, resetVisual],
  );

  const onTouchStart = useCallback(
    (e: React.TouchEvent<T>) => {
      if (effectiveDisabled || !onCloseRef.current || e.touches.length !== 1) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest(INTERACTIVE_SELECTOR)) return;

      const el = sheetRef.current;
      const scrollable = findScrollableAncestor(target, el);
      if (scrollable && scrollable.scrollTop > 1) return;

      const touch = e.touches[0];
      gestureRef.current = {
        active: true,
        dragging: false,
        cancelled: false,
        startX: touch.clientX,
        startY: touch.clientY,
        lastY: touch.clientY,
        startTime: Date.now(),
        scrollable,
      };
    },
    [effectiveDisabled],
  );

  const onTouchMove = useCallback((e: React.TouchEvent<T>) => {
    const g = gestureRef.current;
    if (!g.active || g.cancelled || e.touches.length !== 1) return;

    const touch = e.touches[0];
    const deltaX = touch.clientX - g.startX;
    const deltaY = touch.clientY - g.startY;
    g.lastY = touch.clientY;

    if (!g.dragging) {
      if (Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) > 8) {
        g.cancelled = true;
        return;
      }
      if (deltaY < -6) {
        g.cancelled = true;
        return;
      }
      if (deltaY > 8) {
        if (g.scrollable && g.scrollable.scrollTop > 1) {
          g.cancelled = true;
          return;
        }
        g.dragging = true;
      } else {
        return;
      }
    }

    const el = sheetRef.current;
    if (el) {
      const offset = Math.max(0, deltaY);
      el.style.transition = 'none';
      el.style.translate = `0px ${offset}px`;
    }
  }, []);

  const onTouchEnd = useCallback(() => {
    finishGesture(sheetRef.current);
  }, [finishGesture]);

  const onTouchCancel = useCallback(() => {
    const g = gestureRef.current;
    if (!g.active) return;
    const wasDragging = g.dragging;
    g.active = false;
    g.dragging = false;
    g.cancelled = false;
    g.scrollable = null;
    if (wasDragging) resetVisual(sheetRef.current, true);
  }, [resetVisual]);

  // Allow mouse drag-down from the top header/handle area (top 64px) for desktop testing.
  const onMouseDown = useCallback(
    (e: React.MouseEvent<T>) => {
      if (effectiveDisabled || !onCloseRef.current || e.button !== 0) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest(`${INTERACTIVE_SELECTOR}, button, a`)) return;

      const el = sheetRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (e.clientY - rect.top > 64) return;

      gestureRef.current = {
        active: true,
        dragging: false,
        cancelled: false,
        startX: e.clientX,
        startY: e.clientY,
        lastY: e.clientY,
        startTime: Date.now(),
        scrollable: null,
      };

      const handleMouseMove = (moveEvent: MouseEvent) => {
        const g = gestureRef.current;
        if (!g.active || g.cancelled) return;
        const deltaY = moveEvent.clientY - g.startY;
        g.lastY = moveEvent.clientY;
        if (!g.dragging && deltaY > 6) {
          g.dragging = true;
        }
        if (g.dragging && sheetRef.current) {
          sheetRef.current.style.transition = 'none';
          sheetRef.current.style.translate = `0px ${Math.max(0, deltaY)}px`;
        }
      };

      const handleMouseUp = () => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
        finishGesture(sheetRef.current);
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [effectiveDisabled, finishGesture],
  );

  const setSheetEl = useCallback((el: T | null) => {
    sheetRef.current = el;
  }, []);

  return {
    setSheetEl,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    onMouseDown,
  };
}

export interface SwipeableSheetProps extends React.HTMLAttributes<HTMLDivElement> {
  onClose?: () => void;
  swipeDisabled?: boolean;
  swipeThreshold?: number;
  dismissMode?: ModalDismissalMode;
  interceptDismiss?: boolean;
}

/** Drop-in `<div>` replacement for bottom sheets/pop-ups with swipe-down to dismiss. */
export function SwipeableSheet({
  onClose,
  swipeDisabled,
  swipeThreshold,
  dismissMode,
  interceptDismiss,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
  onMouseDown,
  children,
  ...rest
}: SwipeableSheetProps) {
  const {
    setSheetEl,
    onTouchStart: swipeTouchStart,
    onTouchMove: swipeTouchMove,
    onTouchEnd: swipeTouchEnd,
    onTouchCancel: swipeTouchCancel,
    onMouseDown: swipeMouseDown,
  } = useSwipeToDismiss<HTMLDivElement>(onClose, {
    disabled: swipeDisabled,
    threshold: swipeThreshold,
    dismissMode,
    interceptDismiss,
  });

  return (
    <div
      {...rest}
      ref={setSheetEl}
      onTouchStart={(e) => {
        swipeTouchStart(e);
        onTouchStart?.(e);
      }}
      onTouchMove={(e) => {
        swipeTouchMove(e);
        onTouchMove?.(e);
      }}
      onTouchEnd={(e) => {
        swipeTouchEnd();
        onTouchEnd?.(e);
      }}
      onTouchCancel={(e) => {
        swipeTouchCancel();
        onTouchCancel?.(e);
      }}
      onMouseDown={(e) => {
        swipeMouseDown(e);
        onMouseDown?.(e);
      }}
    >
      {children}
    </div>
  );
}

export interface SwipeableMotionSheetProps extends HTMLMotionProps<'div'> {
  onClose?: () => void;
  swipeDisabled?: boolean;
  swipeThreshold?: number;
  dismissMode?: ModalDismissalMode;
  interceptDismiss?: boolean;
}

/** Drop-in `<motion.div>` replacement for bottom sheets/pop-ups with swipe-down to dismiss. */
export function SwipeableMotionSheet({
  onClose,
  swipeDisabled,
  swipeThreshold,
  dismissMode,
  interceptDismiss,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
  onMouseDown,
  children,
  ...rest
}: SwipeableMotionSheetProps) {
  const {
    setSheetEl,
    onTouchStart: swipeTouchStart,
    onTouchMove: swipeTouchMove,
    onTouchEnd: swipeTouchEnd,
    onTouchCancel: swipeTouchCancel,
    onMouseDown: swipeMouseDown,
  } = useSwipeToDismiss<HTMLDivElement>(onClose, {
    disabled: swipeDisabled,
    threshold: swipeThreshold,
    dismissMode,
    interceptDismiss,
  });

  return (
    <motion.div
      {...rest}
      ref={setSheetEl}
      onTouchStart={(e) => {
        swipeTouchStart(e);
        onTouchStart?.(e);
      }}
      onTouchMove={(e) => {
        swipeTouchMove(e);
        onTouchMove?.(e);
      }}
      onTouchEnd={(e) => {
        swipeTouchEnd();
        onTouchEnd?.(e);
      }}
      onTouchCancel={(e) => {
        swipeTouchCancel();
        onTouchCancel?.(e);
      }}
      onMouseDown={(e) => {
        swipeMouseDown(e);
        onMouseDown?.(e);
      }}
    >
      {children}
    </motion.div>
  );
}
