'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  titleId?: string;
  ariaLabel?: string;
  closeOnBackdrop?: boolean;
  maxWidthClass?: string;
  overlayClassName?: string;
  panelClassName?: string;
  showCloseButton?: boolean;
  closeButtonLabel?: string;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

// Track the user's last click/tap coordinates so modals grow from the trigger origin
let lastPointerOrigin: { x: number; y: number; ts: number } | null = null;
let pointerTrackerAttached = false;

function ensurePointerOriginTracker() {
  if (pointerTrackerAttached || typeof window === 'undefined') return;
  pointerTrackerAttached = true;
  const record = (e: PointerEvent | MouseEvent) => {
    if (e.clientX === 0 && e.clientY === 0) return;
    lastPointerOrigin = { x: e.clientX, y: e.clientY, ts: Date.now() };
  };
  window.addEventListener('pointerdown', record, { passive: true, capture: true });
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const ModalDialog: React.FC<ModalDialogProps> = ({
  open,
  onClose,
  title,
  titleId,
  ariaLabel,
  closeOnBackdrop = false,
  maxWidthClass = 'max-w-lg',
  overlayClassName = 'fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-4',
  panelClassName = 'max-h-[90vh] w-full overflow-y-auto overscroll-contain rounded-xl bg-white p-4 sm:p-6 shadow-2xl',
  showCloseButton = false,
  closeButtonLabel = 'Close dialog',
  headerActions,
  children,
}) => {
  const generatedId = useId();
  const resolvedTitleId = titleId || `modal-title-${generatedId}`;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const [entered, setEntered] = useState(false);
  const [transformOrigin, setTransformOrigin] = useState<string>('50% 50%');

  useEffect(() => {
    ensurePointerOriginTracker();
  }, []);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) {
      setEntered(false);
      return;
    }

    const panel = panelRef.current;
    // Compute origin-aware transform origin from last click within 1s using unscaled layout box
    if (panel && lastPointerOrigin && Date.now() - lastPointerOrigin.ts < 1000) {
      const width = panel.offsetWidth;
      const height = panel.offsetHeight;
      if (width > 0 && height > 0) {
        let left = 0;
        let top = 0;
        let node: HTMLElement | null = panel;
        while (node) {
          left += node.offsetLeft - node.scrollLeft;
          top += node.offsetTop - node.scrollTop;
          node = node.offsetParent as HTMLElement | null;
        }
        const rx = Math.max(0, Math.min(100, ((lastPointerOrigin.x - left) / width) * 100));
        const ry = Math.max(0, Math.min(100, ((lastPointerOrigin.y - top) / height) * 100));
        setTransformOrigin(`${rx.toFixed(1)}% ${ry.toFixed(1)}%`);
      } else {
        setTransformOrigin('50% 50%');
      }
    } else {
      setTransformOrigin('50% 50%');
    }

    let rafId: number | null = null;
    if (prefersReducedMotion()) {
      setEntered(true);
    } else {
      rafId = window.requestAnimationFrame(() => setEntered(true));
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (panel && !panel.contains(document.activeElement)) {
      panel.focus({ preventScroll: true });
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && panel) {
        const focusable = Array.from(
          panel.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter(
          (el) =>
            el.getAttribute('aria-hidden') !== 'true' &&
            (el.getClientRects().length > 0 || el === document.activeElement)
        );
        if (focusable.length === 0) {
          e.preventDefault();
          panel.focus({ preventScroll: true });
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const activeEl = document.activeElement;
        const focusOutside = !panel.contains(activeEl);
        if (e.shiftKey) {
          if (focusOutside || activeEl === first || activeEl === panel) {
            e.preventDefault();
            last.focus({ preventScroll: true });
          }
        } else if (focusOutside || activeEl === last || activeEl === panel) {
          e.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', handleKeyDown);
      const prev = previousFocusRef.current;
      if (prev && typeof prev.focus === 'function' && prev.isConnected) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className={`${overlayClassName} overscroll-contain transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
        entered ? 'opacity-100' : 'opacity-0'
      }`}
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title || titleId ? resolvedTitleId : undefined}
        aria-label={!title && !titleId ? ariaLabel || 'Dialog' : undefined}
        tabIndex={-1}
        style={{
          transformOrigin,
          transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className={`${maxWidthClass} ${panelClassName} overscroll-contain focus:outline-none transition-[opacity,translate,scale] duration-[240ms] motion-reduce:transition-none motion-reduce:translate-none motion-reduce:scale-none motion-reduce:opacity-100 ${
          entered
            ? 'opacity-100 scale-100 translate-y-0'
            : 'opacity-0 scale-[0.94] translate-y-2'
        }`}
      >
        {(title || showCloseButton) && (
          <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
            {title ? (
              <h3 id={resolvedTitleId} className="font-display text-lg font-semibold text-[#0F2942]">
                {title}
              </h3>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              {headerActions}
              {showCloseButton && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={closeButtonLabel}
                  className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-9 sm:min-w-9 items-center justify-center rounded-md p-1 text-slate-500 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 cursor-pointer motion-reduce:transition-none"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}
        {children}
      </div>
    </div>
  );
};
