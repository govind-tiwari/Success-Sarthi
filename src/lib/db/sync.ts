'use client';

import type { AppUser, UserActivityInput } from '@/lib/backend/types';
import { getFirebaseAuthHeaders } from '@/lib/backend/providers/firebase/auth';

/**
 * Mirrors authenticated user profiles and activity events to the active main DB
 * via `/api/sync/user-event` so Firebase Auth users and every click/action are
 * also persisted in Supabase (UAT/dev) or AWS Amplify (Production).
 */
export async function mirrorUserProfileToServer(
  schoolId: string,
  user: AppUser,
  isSignIn: boolean
): Promise<string[]> {
  try {
    const headers = await getFirebaseAuthHeaders();
    const res = await fetch('/api/sync/user-event', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        kind: 'profile',
        schoolId,
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          emailVerified: user.emailVerified,
          role: user.role,
          provider: user.provider,
          isSignIn,
        },
      }),
    });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => null)) as { syncedTo?: string[] } | null;
    return Array.isArray(data?.syncedTo) ? data.syncedTo : [];
  } catch {
    return [];
  }
}

export async function mirrorActivityToServer(
  schoolId: string,
  activity: UserActivityInput
): Promise<string[]> {
  try {
    const headers = await getFirebaseAuthHeaders();
    const res = await fetch('/api/sync/user-event', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        kind: 'activity',
        schoolId,
        activity,
      }),
    });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => null)) as { syncedTo?: string[] } | null;
    return Array.isArray(data?.syncedTo) ? data.syncedTo : [];
  } catch {
    return [];
  }
}
