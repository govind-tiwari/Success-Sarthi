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

// Backend categories (see notification event matrix): admin changes such as a
// new sign-in awaiting a role or a role update use category 'users' with
// 'auth.*' event types; access-status and password events use 'security'.
const CATEGORIES = [
  { key: 'all', label: 'All', staffOnly: false },
  { key: 'users', label: 'Users & access', staffOnly: true },
  { key: 'system', label: 'Admin changes', staffOnly: true },
  { key: 'security', label: 'Security', staffOnly: true },
  { key: 'attendance', label: 'Attendance', staffOnly: false },
  { key: 'marks', label: 'Marks', staffOnly: false },
  { key: 'academics', label: 'Academics', staffOnly: false },
  { key: 'notices', label: 'Notices', staffOnly: false },
  { key: 'billing', label: 'Fees', staffOnly: false },
  { key: 'admissions', label: 'Admissions', staffOnly: false },
  { key: 'settings', label: 'Settings', staffOnly: true },
] as const;

function isAdminChange(item: InAppNotificationDto): boolean {
  // 'users'/'auth.*' = sign-in and role changes; 'system'/'admin.*' = record
  // changes made by another admin (no dedicated DB category exists).
  return (
    item.category === 'users' ||
    item.category === 'system' ||
    item.eventType.startsWith('auth.') ||
    item.eventType.startsWith('admin.')
  );
}

function isImportant(item: InAppNotificationDto): boolean {
  return (
    item.priority === 'high' ||
    item.category === 'users' ||
    item.category === 'security' ||
    item.eventType.startsWith('auth.') ||
    item.eventType === 'admin.record_deleted'
  );
}

function categoryLabel(item: InAppNotificationDto): string {
  if (isAdminChange(item)) return 'Admin change';
  if (item.category === 'billing') return 'Fees';
  if (!item.category) return 'Update';
  return item.category.charAt(0).toUpperCase() + item.category.slice(1);
}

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
  const [toasts, setToasts] = useState<InAppNotificationDto[]>([]);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const bellRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const openRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);
  const sessionStartRef = useRef(Date.now());
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const lastAutoRefreshRef = useRef(0);
  const inFlightRef = useRef(false);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const queueToasts = useCallback(
    (incoming: InAppNotificationDto[]) => {
      // Only surface items that arrived while this session is open, once each,
      // and only when the panel is closed (the open list already shows them).
      const fresh = incoming.filter(
        (item) =>
          !item.isRead &&
          isImportant(item) &&
          !seenIdsRef.current.has(item.id) &&
          Date.parse(item.createdAt) > sessionStartRef.current - 120_000
      );
      incoming.forEach((item) => seenIdsRef.current.add(item.id));
      if (!initializedRef.current) {
        initializedRef.current = true;
        return;
      }
      if (fresh.length === 0 || openRef.current) return;
      setToasts((prev) => {
        const merged = [...fresh, ...prev.filter((t) => !fresh.some((f) => f.id === t.id))];
        return merged.slice(0, 3);
      });
      fresh.slice(0, 3).forEach((item) => {
        if (toastTimersRef.current.has(item.id)) return;
        const timer = window.setTimeout(() => dismissToast(item.id), 9_000);
        toastTimersRef.current.set(item.id, timer);
      });
    },
    [dismissToast]
  );

  const getHeaders = useCallback(async () => {
    if (authMode === 'student') {
      return { 'Content-Type': 'application/json' };
    }
    return getFirebaseAuthHeaders();
  }, [authMode]);

  const fetchList = useCallback(
    async (opts?: {
      reset?: boolean;
      categoryOverride?: string;
      silent?: boolean;
      auto?: boolean;
    }) => {
      if (opts?.auto && inFlightRef.current) return;
      const reset = opts?.reset ?? true;
      const activeCat = opts?.categoryOverride ?? category;
      const offset = reset ? 0 : items.length;
      inFlightRef.current = true;
      if (!opts?.silent) setLoading(true);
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
        if (reset) queueToasts(incoming);
        else incoming.forEach((item) => seenIdsRef.current.add(item.id));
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
        inFlightRef.current = false;
        if (!opts?.silent) setLoading(false);
      }
    },
    [category, getHeaders, items.length, queueToasts, schoolId]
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
      void fetchListRef.current({ reset: true, silent: true });
      if (evt.clicked && evt.actionRoute && onNavigateRef.current) {
        onNavigateRef.current(evt.actionRoute);
      }
    });

    // Sensible visible-only polling plus instant refresh when the user comes
    // back to the tab/window or the connection returns. Throttled so a burst
    // of focus/online/visibility events causes a single request.
    const refreshAuto = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      const now = Date.now();
      if (now - lastAutoRefreshRef.current < 4_000) return;
      lastAutoRefreshRef.current = now;
      void fetchListRef.current({ reset: true, silent: true, auto: true });
    };
    const interval = window.setInterval(refreshAuto, 30_000);
    const onVisibility = () => refreshAuto();
    const onFocus = () => {
      setPushState(getWebPushSupportState());
      refreshAuto();
    };
    const onOnline = () => refreshAuto();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);

    return () => {
      unsubscribe();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      toastTimersRef.current.forEach((timer) => window.clearTimeout(timer));
      toastTimersRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, authMode]);

  useEffect(() => {
    openRef.current = open;
    if (open) closeBtnRef.current?.focus();
  }, [open]);

  // Close popover when clicking outside or pressing Escape
  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
        if (panelRef.current.contains(document.activeElement)) {
          bellRef.current?.focus();
        }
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
        toasts.forEach((t) => dismissToast(t.id));
        setUnreadCount(0);
        setItems((prev) => prev.map((x) => ({ ...x, isRead: true })));
      }
    } catch {
      // Ignore transient failure
    }
  };

  const handleClickItem = async (item: InAppNotificationDto) => {
    dismissToast(item.id);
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
        aria-controls="notification-center-panel"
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
          id="notification-center-panel"
          role="dialog"
          aria-labelledby="notification-center-heading"
          className="anim-origin-pop [--origin-x:50%] [--origin-y:0%] sm:[--origin-x:100%] sm:[--origin-y:0%] fixed inset-x-3 top-14 z-50 flex max-h-[calc(100dvh-4.5rem)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:max-h-[min(85dvh,640px)] sm:w-[min(92vw,400px)]"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
            <div className="min-w-0">
              <h3 id="notification-center-heading" className="text-sm font-semibold text-[#0F2942]">Notifications</h3>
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
                ref={closeBtnRef}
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

          <div className="shrink-0 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-[11px] text-slate-700">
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

          <div
            role="group"
            aria-label="Filter notifications by category"
            className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-slate-100 px-3 py-2"
          >
            {CATEGORIES.filter((c) => authMode === 'staff' || !c.staffOnly).map((c) => {
              const active = category === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setCategory(c.key);
                    void fetchList({ reset: true, categoryOverride: c.key });
                  }}
                  className={`inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 py-1 text-[11px] font-medium transition cursor-pointer sm:min-h-[28px] ${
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

          <div className="overscroll-rubber min-h-0 flex-1 overflow-y-auto divide-y divide-slate-100">
            {loading && items.length === 0 ? (
              <div className="flex items-center justify-center py-12 text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <BellOff className="h-7 w-7 text-slate-300" />
                <p className="mt-2 text-xs font-semibold text-slate-700">No notifications yet</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  {authMode === 'staff'
                    ? 'New sign-ins, access changes, attendance alerts, marks, notices, and fee updates will appear here.'
                    : 'Attendance alerts, marks, notices, and fee updates will appear here.'}
                </p>
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-label={`${item.isRead ? '' : 'Unread. '}${isImportant(item) ? 'Important. ' : ''}${categoryLabel(item)}: ${item.title}. ${formatRelativeTime(item.createdAt)}`}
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
                        {categoryLabel(item)}
                        {item.priority === 'high' && (
                          <span className="ml-1.5 rounded-full bg-rose-50 px-1.5 py-0.5 normal-case tracking-normal text-rose-700">
                            Important
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-[10px] text-slate-400">
                        {formatRelativeTime(item.createdAt)}
                      </span>
                    </div>
                    <p
                      className={`mt-0.5 break-words text-xs text-[#0F2942] ${
                        item.isRead ? 'font-medium' : 'font-bold'
                      }`}
                    >
                      {item.title}
                    </p>
                    <p className="mt-0.5 line-clamp-2 break-words text-[11px] text-slate-600">{item.body}</p>
                    {item.actorName && (
                      <p className="mt-0.5 truncate text-[10px] text-slate-400">by {item.actorName}</p>
                    )}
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

      {toasts.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          aria-label="New important notifications"
          className="fixed inset-x-3 bottom-3 z-[60] space-y-2 sm:inset-x-auto sm:bottom-4 sm:right-4 sm:w-[min(92vw,360px)]"
        >
          {toasts.map((item) => (
            <div
              key={item.id}
              className="anim-notification-toast flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 shadow-2xl"
            >
              <span
                className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700 ring-1 ring-amber-100"
                aria-hidden="true"
              >
                <BellRing className="h-4 w-4" />
              </span>
              <button
                type="button"
                onClick={() => void handleClickItem(item)}
                aria-label={`Open notification: ${item.title}`}
                className="min-w-0 flex-1 text-left cursor-pointer"
              >
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-rose-700">
                  {categoryLabel(item)}
                </span>
                <span className="mt-0.5 block break-words text-xs font-bold text-[#0F2942]">
                  {item.title}
                </span>
                <span className="mt-0.5 line-clamp-2 block break-words text-[11px] text-slate-600">
                  {item.body}
                </span>
              </button>
              <button
                type="button"
                onClick={() => dismissToast(item.id)}
                aria-label={`Dismiss notification: ${item.title}`}
                className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
