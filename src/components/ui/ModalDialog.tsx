'use client';

import React, { useEffect, useId, useRef } from 'react';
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

export const ModalDialog: React.FC<ModalDialogProps> = ({
  open,
  onClose,
  title,
  titleId,
  ariaLabel,
  closeOnBackdrop = true,
  maxWidthClass = 'max-w-lg',
  overlayClassName = 'fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4',
  panelClassName = 'max-h-[90vh] w-full overflow-y-auto rounded-xl bg-white p-6 shadow-xl',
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

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const panel = panelRef.current;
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
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusable.length === 0) {
          e.preventDefault();
          panel.focus({ preventScroll: true });
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || document.activeElement === panel) {
            e.preventDefault();
            last.focus({ preventScroll: true });
          }
        } else if (document.activeElement === last) {
          e.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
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
      className={overlayClassName}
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
        className={`${maxWidthClass} ${panelClassName} focus:outline-none`}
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
                  className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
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
