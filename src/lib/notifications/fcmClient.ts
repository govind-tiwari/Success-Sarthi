'use client';

import { getFirebaseAuthHeaders } from '@/lib/backend/providers/firebase/auth';

/**
 * Registers or disables a browser push notification token for the signed-in user.
 * Live Web Push token issuance requires NEXT_PUBLIC_FIREBASE_VAPID_KEY and a
 * Firebase Cloud Messaging service worker (`firebase-messaging-sw.js`).
 */
export async function registerPushToken(token: string, platform = 'web'): Promise<{ ok: boolean; error?: string }> {
  try {
    const headers = await getFirebaseAuthHeaders();
    const res = await fetch('/api/notifications/fcm-token', {
      method: 'POST',
      headers,
      body: JSON.stringify({ token, platform }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) return { ok: false, error: data.error || 'Failed to register push token.' };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export function isFcmWebPushConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY?.trim());
}
