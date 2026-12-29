'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Download, Wifi, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { ModalDialog } from './ui/ModalDialog';

const OFFLINE_DISMISS_MS = 12_000;
const ONLINE_DISMISS_MS = 3_000;

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const iosTitleId = useId();

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center gap-2 rounded-md border border-[#CBD5E1] bg-white font-medium text-[#0F2942] transition-colors hover:bg-[#F1F5F9] whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'
        }`}
      >
        <Download className="h-4 w-4 shrink-0" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center gap-2 rounded-md border border-[#CBD5E1] bg-white font-medium text-[#0F2942] transition-colors hover:bg-[#F1F5F9] whitespace-nowrap shrink-0 cursor-pointer ${
            compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'
          }`}
        >
          <Download className="h-4 w-4 shrink-0" />
          Install App
        </button>

        <ModalDialog
          open={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          titleId={iosTitleId}
          maxWidthClass="max-w-sm"
          panelClassName="w-full rounded-lg border border-slate-200 bg-white p-6 shadow-xl"
        >
          <div className="flex items-start justify-between gap-4">
            <h3 id={iosTitleId} className="text-base font-semibold text-slate-900">Install Success Sarthi on iOS</h3>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              aria-label="Close install instructions"
              className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            1. Tap the <strong>Share</strong> icon in Safari.<br />
            2. Scroll down and select <strong>Add to Home Screen</strong>.<br />
            3. Open <strong>Sarthi</strong> from your home screen for full-screen access.
          </p>
          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            className="mt-5 w-full rounded-md bg-[#0F2942] px-4 py-2 text-sm font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
          >
            Done
          </button>
        </ModalDialog>
      </>
    );
  }

  return null;
};

type ConnectivityToastMode = 'offline' | 'back-online' | null;

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const prevOnlineRef = useRef<boolean | null>(null);
  const remainingMsRef = useRef<number>(0);

  const [toastMode, setToastMode] = useState<ConnectivityToastMode>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);

  // Show toast only on initial offline mount or meaningful connectivity transitions
  useEffect(() => {
    const previous = prevOnlineRef.current;

    if (previous === null) {
      prevOnlineRef.current = isOnline;
      if (!isOnline) {
        remainingMsRef.current = OFFLINE_DISMISS_MS;
        setToastMode('offline');
      }
      return;
    }

    if (previous === isOnline) {
      return;
    }

    prevOnlineRef.current = isOnline;
    if (!isOnline) {
      remainingMsRef.current = OFFLINE_DISMISS_MS;
      setToastMode('offline');
    } else {
      remainingMsRef.current = ONLINE_DISMISS_MS;
      setToastMode('back-online');
    }
  }, [isOnline]);

  // Auto-dismiss timer that pauses while hovered or keyboard-focused
  useEffect(() => {
    if (!toastMode || isHovered || isFocused) {
      return;
    }

    const duration =
      remainingMsRef.current > 0
        ? remainingMsRef.current
        : toastMode === 'offline'
          ? OFFLINE_DISMISS_MS
          : ONLINE_DISMISS_MS;

    const startedAt = Date.now();
    const timerId = window.setTimeout(() => {
      remainingMsRef.current = 0;
      setToastMode(null);
    }, duration);

    return () => {
      window.clearTimeout(timerId);
      const elapsed = Date.now() - startedAt;
      remainingMsRef.current = Math.max(250, duration - elapsed);
    };
  }, [toastMode, isHovered, isFocused]);

  if (!toastMode) {
    return null;
  }

  const isOfflineToast = toastMode === 'offline';

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsFocused(false);
        }
      }}
      className={`fixed bottom-4 left-4 z-50 inline-flex max-w-[calc(100vw-2rem)] items-center gap-2.5 rounded-lg border px-3.5 py-2 text-xs font-medium shadow-lg backdrop-blur-sm transition-opacity motion-reduce:transition-none ${
        isOfflineToast
          ? 'border-amber-300 bg-amber-50/95 text-amber-900'
          : 'border-emerald-300 bg-emerald-50/95 text-emerald-900'
      }`}
    >
      {isOfflineToast ? (
        <WifiOff className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
      ) : (
        <Wifi className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
      )}
      <span>
        {isOfflineToast
          ? 'Offline Mode — cached pages active; NFC taps queue locally'
          : 'Back online — syncing queued updates'}
      </span>
      <button
        type="button"
        onClick={() => {
          remainingMsRef.current = 0;
          setToastMode(null);
        }}
        aria-label={isOfflineToast ? 'Dismiss offline notification' : 'Dismiss online notification'}
        className={`ml-1 inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 shrink-0 items-center justify-center rounded transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 cursor-pointer ${
          isOfflineToast
            ? 'text-amber-800 hover:bg-amber-200/70 focus-visible:outline-amber-700'
            : 'text-emerald-800 hover:bg-emerald-200/70 focus-visible:outline-emerald-700'
        }`}
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
};
