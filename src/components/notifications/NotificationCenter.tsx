'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, BellRing, CheckCheck, Loader2, RefreshCw, X } from 'lucide-react';
import { getFirebaseAuthHeaders } from '@/lib/backend/providers/firebase/auth';
import {
  ensureWebFcmRegistered,
  getWebPushSupportState,
  subscribeForegroundWebPush,
  unregisterCurrentWebPushToken,
  type WebPushSupportState,
} from '@/lib/notifications/fcmClient';

const WEB_PUSH_OPT_OUT_KEY = 'ss_web_push_opt_out';

function readWebPushOptOut(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(WEB_PUSH_OPT_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

function writeWebPushOptOut(optedOut: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (optedOut) window.localStorage.setItem(WEB_PUSH_OPT_OUT_KEY, '1');
    else window.localStorage.removeItem(WEB_PUSH_OPT_OUT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export interface InAppNotificationDto {
  id: string;
  eventType: string;
  category: string;
  title: string;
  body: string;
  priority: 'normal' | 'high' | string;
  data?: Record<string, string>;
  actionRoute: string;
  actorName?: string | null;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
}

interface NotificationCenterProps {
  schoolId: string;
  authMode: 'staff' | 'student';
  onNavigate?: (actionRoute: string) => void;
}

const CATEGORIES = [
  { key: 'all', label: 'All' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'marks', label: 'Marks' },
  { key: 'academics', label: 'Academics' },
  { key: 'notices', label: 'Notices' },
  { key: 'billing', label: 'Fees' },
  { key: 'admissions', label: 'Admissions' },
  { key: 'security', label: 'Security' },
] as const;

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso.slice(0, 10);
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return iso.slice(0, 10);
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  schoolId,
  authMode,
  onNavigate,
}) => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<InAppNotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [category, setCategory] = useState<string>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pushState, setPushState] = useState<WebPushSupportState>('unsupported');
  const [pushOptedOut, setPushOptedOut] = useState(false);
  const [enablingPush, setEnablingPush] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const bellRef = useRef<HTMLButtonElement | null>(null);

  const getHeaders = useCallback(async () => {
    if (authMode === 'student') {
      return { 'Content-Type': 'application/json' };
    }
    return getFirebaseAuthHeaders();
  }, [authMode]);

  const fetchList = useCallback(
    async (opts?: { reset?: boolean; categoryOverride?: string }) => {
      const reset = opts?.reset ?? true;
      const activeCat = opts?.categoryOverride ?? category;
      const offset = reset ? 0 : items.length;
      setLoading(true);
      setError(null);
      try {
        const headers = await getHeaders();
        const url = `/api/notifications?schoolId=${encodeURIComponent(schoolId)}&category=${encodeURIComponent(activeCat)}&limit=20&offset=${offset}`;
        const res = await fetch(url, {
          headers,
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          if (res.status !== 401 && res.status !== 403 && res.status !== 503) {
            setError(data.error || 'Could not load notifications.');
          }
          return;
        }
        const data = (await res.json()) as {
          items?: InAppNotificationDto[];
          unreadCount?: number;
          hasMore?: boolean;
          warning?: string;
        };
        const incoming = data.items ?? [];
        setItems((prev) => {
          if (reset) return incoming;
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...incoming.filter((x) => !seen.has(x.id))];
        });
        setUnreadCount(Number(data.unreadCount ?? 0));
        setHasMore(Boolean(data.hasMore));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Network error loading notifications.');
      } finally {
        setLoading(false);
      }
    },
    [category, getHeaders, items.length, schoolId]
  );

  const fetchListRef = useRef(fetchList);
  const onNavigateRef = useRef(onNavigate);
  useEffect(() => {
    fetchListRef.current = fetchList;
    onNavigateRef.current = onNavigate;
  });

  // Initial load + gentle cross-device polling + Web Push foreground events
  useEffect(() => {
    const currentPushState = getWebPushSupportState();
    const optedOut = readWebPushOptOut();
    setPushState(currentPushState);
    setPushOptedOut(optedOut);
    void fetchListRef.current({ reset: true, categoryOverride: 'all' });

    // Silently refresh token if user already granted notification permission and hasn't opted out
    if (currentPushState === 'ready' && !optedOut) {
      void ensureWebFcmRegistered({ schoolId, authMode, requestPermission: false });
    }

    const unsubscribe = subscribeForegroundWebPush((evt) => {
      void fetchListRef.current({ reset: true });
      if (evt.clicked && evt.actionRoute && onNavigateRef.current) {
        onNavigateRef.current(evt.actionRoute);
      }
    });

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchListRef.current({ reset: true });
      }
    }, 45_000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchListRef.current({ reset: true });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      unsubscribe();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, authMode]);

  // Close popover when clicking outside or pressing Escape
  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        bellRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleEnableBrowserPush = async () => {
    setEnablingPush(true);
    setPushFeedback(null);
    writeWebPushOptOut(false);
    setPushOptedOut(false);
    const res = await ensureWebFcmRegistered({
      schoolId,
      authMode,
      requestPermission: true,
    });
    setEnablingPush(false);
    const nextState = getWebPushSupportState();
    setPushState(nextState);
    if (res.ok) {
      setPushFeedback('Browser alerts enabled on this device.');
    } else if (res.status === 'permission_denied') {
      setPushFeedback('Browser alerts are blocked. Re-enable them in your browser site settings.');
    } else if (res.status === 'unconfigured_vapid') {
      setPushFeedback('Browser alerts are not yet configured for this school.');
    } else if (res.error) {
      setPushFeedback(res.error);
    }
  };

  const handleDisableBrowserPush = async () => {
    setEnablingPush(true);
    setPushFeedback(null);
    writeWebPushOptOut(true);
    setPushOptedOut(true);
    await unregisterCurrentWebPushToken({ schoolId, authMode });
    setEnablingPush(false);
    setPushFeedback('Browser alerts disabled on this device. In-app notifications stay active.');
  };

  const handleMarkAllRead = async () => {
    try {
      const headers = await getHeaders();
      const res = await fetch('/api/notifications', {
        method: 'PATCH',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({ schoolId, markAllRead: true }),
      });
      if (res.ok) {
        setUnreadCount(0);
        setItems((prev) => prev.map((x) => ({ ...x, isRead: true })));
      }
    } catch {
      // Ignore transient failure
    }
  };

  const handleClickItem = async (item: InAppNotificationDto) => {
    if (!item.isRead) {
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, isRead: true } : x)));
      setUnreadCount((c) => Math.max(0, c - 1));
      try {
        const headers = await getHeaders();
        await fetch('/api/notifications', {
          method: 'PATCH',
          headers,
          credentials: 'same-origin',
          body: JSON.stringify({ schoolId, notificationId: item.id }),
        });
      } catch {
        // Optimistic update already applied
      }
    }
    setOpen(false);
    if (onNavigate && item.actionRoute) {
      onNavigate(item.actionRoute);
    }
  };

  return (
    <div ref={panelRef} className="relative no-print print:hidden">
      <button
        ref={bellRef}
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void fetchList({ reset: true });
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        data-testid="notification-bell-button"
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 transition-[color,background-color,border-color,transform] duration-150 ease-out hover:bg-slate-50 hover:text-[#0F2942] active:scale-95 cursor-pointer"
      >
        <Bell className={`h-4 w-4 transition-transform duration-200 ${open ? 'scale-110 rotate-[-8deg] text-[#0F2942]' : ''}`} aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            className="absolute -right-1.5 -top-1.5 flex min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 py-0.5 text-[10px] font-bold leading-none text-white shadow-sm"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notification Center"
          className="anim-origin-pop [--origin-x:50%] [--origin-y:0%] sm:[--origin-x:100%] sm:[--origin-y:0%] fixed inset-x-3 top-14 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 z-50 sm:w-[min(92vw,400px)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-[#0F2942]">Notifications</h3>
              <p className="text-[11px] text-slate-500">
                {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
              </p>
            </div>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  aria-label="Mark all notifications as read"
                  title="Mark all as read"
                  className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md p-1.5 text-slate-600 hover:bg-slate-100 hover:text-[#0F2942] cursor-pointer"
                >
                  <CheckCheck className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => void fetchList({ reset: true })}
                aria-label="Refresh notifications"
                title="Refresh"
                className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md p-1.5 text-slate-600 hover:bg-slate-100 hover:text-[#0F2942] cursor-pointer"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  bellRef.current?.focus();
                }}
                aria-label="Close notifications"
                title="Close"
                className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-[11px] text-slate-700">
            {pushState === 'permission_denied' ? (
              <div className="flex items-start gap-2 text-slate-600">
                <BellOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                <p className="leading-snug">
                  Browser alerts are blocked. You can re-enable them in browser site settings. In-app notifications still work.
                </p>
              </div>
            ) : pushState === 'unsupported' ? (
              <p className="text-slate-500">
                Browser alerts are not supported in this browser. In-app notifications stay active.
              </p>
            ) : pushState === 'unconfigured_vapid' ? (
              <p className="text-slate-500">
                Browser alerts are not configured for this school yet. In-app notifications stay active.
              </p>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  {pushState === 'ready' && !pushOptedOut ? (
                    <BellRing className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Bell className="h-3.5 w-3.5 text-[#0F2942]" aria-hidden="true" />
                  )}
                  {pushState === 'ready' && !pushOptedOut
                    ? 'Browser alerts enabled'
                    : 'Get instant browser alerts'}
                </span>
                {pushState === 'ready' && !pushOptedOut ? (
                  <button
                    type="button"
                    onClick={() => void handleDisableBrowserPush()}
                    disabled={enablingPush}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                  >
                    {enablingPush ? 'Updating...' : 'Disable'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleEnableBrowserPush()}
                    disabled={enablingPush}
                    className="rounded bg-[#0F2942] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
                  >
                    {enablingPush ? 'Enabling...' : 'Enable'}
                  </button>
                )}
              </div>
            )}
            {pushFeedback && (
              <p role="status" aria-live="polite" className="mt-1.5 text-[10px] text-slate-500">
                {pushFeedback}
              </p>
            )}
          </div>

          <div className="flex gap-1.5 overflow-x-auto border-b border-slate-100 px-3 py-2">
            {CATEGORIES.map((c) => {
              const active = category === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => {
                    setCategory(c.key);
                    void fetchList({ reset: true, categoryOverride: c.key });
                  }}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                    active
                      ? 'bg-[#0F2942] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {c.label}
                </button>
              );
            })}
          </div>

          {error && (
            <div role="alert" className="m-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}

          <div className="overscroll-rubber max-h-[380px] overflow-y-auto divide-y divide-slate-100">
            {loading && items.length === 0 ? (
              <div className="flex items-center justify-center py-12 text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <BellOff className="h-7 w-7 text-slate-300" />
                <p className="mt-2 text-xs font-semibold text-slate-700">No notifications yet</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Attendance alerts, marks, notices, and fee updates will appear here.
                </p>
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleClickItem(item)}
                  className={`flex w-full items-start gap-2.5 px-4 py-3 text-left transition-[color,background-color,transform] duration-150 hover:bg-slate-50 active:scale-[0.99] cursor-pointer ${
                    item.isRead ? 'bg-white' : 'bg-amber-50/40'
                  }`}
                >
                  <span
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                      item.isRead ? 'bg-transparent' : 'bg-amber-500'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[10px] font-semibold uppercase tracking-wide ${
                          item.priority === 'high' ? 'text-rose-700' : 'text-slate-500'
                        }`}
                      >
                        {item.category}
                      </span>
                      <span className="shrink-0 text-[10px] text-slate-400">
                        {formatRelativeTime(item.createdAt)}
                      </span>
                    </div>
                    <p
                      className={`mt-0.5 text-xs text-[#0F2942] ${
                        item.isRead ? 'font-medium' : 'font-bold'
                      }`}
                    >
                      {item.title}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-600">{item.body}</p>
                  </div>
                </button>
              ))
            )}

            {hasMore && (
              <div className="p-2.5 text-center">
                <button
                  type="button"
                  onClick={() => void fetchList({ reset: false })}
                  disabled={loading}
                  className="text-xs font-medium text-[#0F2942] hover:underline disabled:opacity-50 cursor-pointer"
                >
                  {loading ? 'Loading...' : 'Load older notifications'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
