'use client';

import type { AppUser, UserActivityInput } from '@/lib/backend/types';

/**
 * Mirrors authenticated user profiles and activity events to the active main DB
 * via `/api/sync/user-event` so Firebase Auth users and every click/action are
 * also persisted in Supabase (UAT/dev) or AWS Amplify (Production).
 */
export async function syncUserProfileWithMeta(
  schoolId: string,
  user: AppUser,
  isSignIn: boolean
): Promise<{
  syncedTo: string[];
  role?: string;
  approvalStatus?: 'pending_review' | 'approved' | 'suspended';
  isProtectedAdmin?: boolean;
}> {
  try {
    const { getFirebaseAuthHeaders } = await import('@/lib/backend/providers/firebase/auth');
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
    if (!res.ok) return { syncedTo: [] };
    const data = (await res.json().catch(() => null)) as {
      syncedTo?: string[];
      profile?: {
        role?: string;
        approvalStatus?: 'pending_review' | 'approved' | 'suspended';
        isProtectedAdmin?: boolean;
      };
    } | null;
    return {
      syncedTo: Array.isArray(data?.syncedTo) ? data.syncedTo : [],
      role: data?.profile?.role,
      approvalStatus: data?.profile?.approvalStatus,
      isProtectedAdmin: data?.profile?.isProtectedAdmin,
    };
  } catch {
    return { syncedTo: [] };
  }
}

export async function mirrorUserProfileToServer(
  schoolId: string,
  user: AppUser,
  isSignIn: boolean
): Promise<string[]> {
  const res = await syncUserProfileWithMeta(schoolId, user, isSignIn);
  return res.syncedTo;
}

export async function mirrorActivityToServer(
  schoolId: string,
  activity: UserActivityInput
): Promise<string[]> {
  try {
    const { getFirebaseAuthHeaders } = await import('@/lib/backend/providers/firebase/auth');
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
