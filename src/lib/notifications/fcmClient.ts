'use client';

import firebaseConfig from '../../../firebase-applet-config.json';

const TOKEN_STORAGE_KEY = 'ss_fcm_web_token';
const DEVICE_ID_STORAGE_KEY = 'ss_web_device_id';

export type WebPushSupportState =
  | 'ready'
  | 'permission_default'
  | 'permission_denied'
  | 'unconfigured_vapid'
  | 'unsupported';

function getOrCreateWebDeviceId(): string {
  if (typeof window === 'undefined') return 'web_ssr';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing) return existing;
    const generated = `web_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return 'web_default';
  }
}

function getStoredWebFcmToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredWebFcmToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token) window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage quota errors
  }
}

export function isFcmWebPushConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY?.trim());
}

export function getWebPushSupportState(): WebPushSupportState {
  if (typeof window === 'undefined') return 'unsupported';
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return 'unsupported';
  }
  if (!isFcmWebPushConfigured()) return 'unconfigured_vapid';
  if (Notification.permission === 'denied') return 'permission_denied';
  if (Notification.permission === 'granted') return 'ready';
  return 'permission_default';
}

async function buildNotificationHeaders(authMode: 'staff' | 'student'): Promise<Record<string, string>> {
  if (authMode === 'student') {
    return { 'Content-Type': 'application/json' };
  }
  const { getFirebaseAuthHeaders } = await import('@/lib/backend/providers/firebase/auth');
  return getFirebaseAuthHeaders();
}

export async function registerPushToken(
  token: string,
  options?: { platform?: string; schoolId?: string; authMode?: 'staff' | 'student' }
): Promise<{ ok: boolean; error?: string }> {
  try {
    const authMode = options?.authMode ?? 'staff';
    const headers = await buildNotificationHeaders(authMode);
    const res = await fetch('/api/notifications/fcm-token', {
      method: 'POST',
      headers,
      credentials: 'same-origin',
      body: JSON.stringify({
        schoolId: options?.schoolId,
        token,
        platform: options?.platform ?? 'web',
        deviceId: getOrCreateWebDeviceId(),
        appVersion: 'web-1.0',
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) return { ok: false, error: data.error || 'Failed to register push token.' };
    setStoredWebFcmToken(token);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function unregisterCurrentWebPushToken(options?: {
  schoolId?: string;
  authMode?: 'staff' | 'student';
}): Promise<void> {
  const token = getStoredWebFcmToken();
  if (!token) return;
  try {
    const headers = await buildNotificationHeaders(options?.authMode ?? 'staff');
    await fetch('/api/notifications/fcm-token', {
      method: 'DELETE',
      headers,
      credentials: 'same-origin',
      body: JSON.stringify({
        schoolId: options?.schoolId,
        token,
      }),
    });
  } catch {
    // Best effort on sign-out
  } finally {
    setStoredWebFcmToken(null);
  }
}

async function ensureServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/firebase-messaging-sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

const FCM_APP_NAME = 'fcm-push';

function getFcmFirebaseConfig() {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_FCM_API_KEY?.trim();
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_FCM_PROJECT_ID?.trim();
  const messagingSenderId = process.env.NEXT_PUBLIC_FIREBASE_FCM_MESSAGING_SENDER_ID?.trim();
  const appId = process.env.NEXT_PUBLIC_FIREBASE_FCM_APP_ID?.trim();
  if (apiKey && projectId && messagingSenderId && appId) {
    return {
      isDedicated: true as const,
      config: {
        apiKey,
        projectId,
        messagingSenderId,
        appId,
        authDomain: `${projectId}.firebaseapp.com`,
        storageBucket: `${projectId}.firebasestorage.app`,
      },
    };
  }
  return { isDedicated: false as const, config: firebaseConfig };
}

async function getOrInitFirebaseWebApp() {
  const { getApp, getApps, initializeApp } = await import('firebase/app');
  const { isDedicated, config } = getFcmFirebaseConfig();
  if (isDedicated) {
    const existing = getApps().find((app) => app.name === FCM_APP_NAME);
    return existing ?? initializeApp(config, FCM_APP_NAME);
  }
  return getApps().length > 0 ? getApp() : initializeApp(config);
}

/**
 * Obtains (or refreshes) an FCM Web Push registration token and binds it to the
 * currently authenticated staff or student account on the server.
 */
export async function ensureWebFcmRegistered(options: {
  schoolId: string;
  authMode: 'staff' | 'student';
  requestPermission?: boolean;
}): Promise<{ ok: boolean; status: WebPushSupportState | 'error'; error?: string }> {
  const support = getWebPushSupportState();
  if (support === 'unsupported' || support === 'unconfigured_vapid' || support === 'permission_denied') {
    return { ok: false, status: support };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    if (!options.requestPermission) {
      return { ok: false, status: 'permission_default' };
    }
    permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return { ok: false, status: permission === 'denied' ? 'permission_denied' : 'permission_default' };
    }
  }

  const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY?.trim();
  if (!vapidKey) return { ok: false, status: 'unconfigured_vapid' };

  try {
    const swReg = await ensureServiceWorkerRegistration();
    if (!swReg) {
      return { ok: false, status: 'error', error: 'Service worker registration failed.' };
    }

    const { getMessaging, getToken, isSupported } = await import('firebase/messaging');
    const supported = await isSupported();
    if (!supported) return { ok: false, status: 'unsupported' };

    const messaging = getMessaging(await getOrInitFirebaseWebApp());
    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swReg,
    });
    if (!token) {
      return { ok: false, status: 'error', error: 'No browser push token returned by FCM.' };
    }

    const saved = await registerPushToken(token, {
      platform: 'web',
      schoolId: options.schoolId,
      authMode: options.authMode,
    });
    if (!saved.ok) {
      return { ok: false, status: 'error', error: saved.error };
    }
    return { ok: true, status: 'ready' };
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      error: err instanceof Error ? err.message : 'Unable to enable browser notifications.',
    };
  }
}

/**
 * Listens for foreground FCM messages and Service Worker postMessages so the
 * Notification Center badge and history update instantaneously.
 */
export function subscribeForegroundWebPush(
  onEvent: (payload: { notificationId?: string; actionRoute?: string; title?: string; body?: string; clicked?: boolean }) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const swHandler = (event: MessageEvent) => {
    const msg = event.data as {
      type?: string;
      notificationId?: string;
      actionRoute?: string;
      title?: string;
      body?: string;
    } | null;
    if (!msg?.type) return;
    if (msg.type === 'SARTHI_PUSH_RECEIVED') {
      onEvent({
        notificationId: msg.notificationId,
        actionRoute: msg.actionRoute,
        title: msg.title,
        body: msg.body,
        clicked: false,
      });
    } else if (msg.type === 'SARTHI_NOTIFICATION_CLICK') {
      onEvent({
        notificationId: msg.notificationId,
        actionRoute: msg.actionRoute,
        clicked: true,
      });
    }
  };

  navigator.serviceWorker?.addEventListener('message', swHandler);

  let unsubFcm: (() => void) | null = null;
  let cancelled = false;
  if (isFcmWebPushConfigured() && 'Notification' in window && Notification.permission === 'granted') {
    import('firebase/messaging')
      .then(async ({ getMessaging, isSupported, onMessage }) => {
        if (cancelled || !(await isSupported())) return;
        const messaging = getMessaging(await getOrInitFirebaseWebApp());
        if (cancelled) return;
        unsubFcm = onMessage(messaging, (payload) => {
          onEvent({
            notificationId: payload.data?.notificationId,
            actionRoute: payload.data?.actionRoute,
            title: payload.notification?.title || payload.data?.title,
            body: payload.notification?.body || payload.data?.body,
            clicked: false,
          });
        });
      })
      .catch(() => {});
  }

  return () => {
    cancelled = true;
    navigator.serviceWorker?.removeEventListener('message', swHandler);
    if (unsubFcm) unsubFcm();
  };
}
