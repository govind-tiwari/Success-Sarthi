'use client';

import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, googleProvider } from '@/lib/firebase';
import type { AppUser } from '../../types';

function mapFirebaseUser(user: User): AppUser {
  const isBootstrappedOwner = Boolean(
    user.email && user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() && user.emailVerified
  );
  return {
    id: user.uid,
    email: user.email ?? null,
    displayName: user.displayName || user.email || 'Google User',
    emailVerified: user.emailVerified,
    role: isBootstrappedOwner ? 'owner' : 'visitor',
    approvalStatus: isBootstrappedOwner ? 'approved' : 'pending_review',
    provider: 'firebase',
  };
}

function formatFirebaseAuthError(err: unknown): Error {
  const code = (err as { code?: string })?.code || '';
  const hostname = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  switch (code) {
    case 'auth/unauthorized-domain': {
      const projectId = auth.app.options.projectId || 'trim-scion-34flp';
      return new Error(
        `Google Sign-In blocked: "${hostname}" is not an authorized domain in Firebase project "${projectId}". Add "${hostname}" at https://console.firebase.google.com/project/${projectId}/authentication/settings (Authorized domains → Add domain), then retry.`
      );
    }
    case 'auth/popup-blocked':
      return new Error(
        'Sign-In popup was blocked by your browser. Allow popups for this site and click Sign in with Google again.'
      );
    case 'auth/popup-closed-by-user':
      return new Error('Google Sign-In window was closed before completing login.');
    case 'auth/cancelled-popup-request':
      return new Error('Previous sign-in window was cancelled. Please try again.');
    case 'auth/operation-not-allowed':
      return new Error(
        'Google Sign-In provider is disabled in Firebase Console. Enable Google under Authentication → Sign-in method.'
      );
    case 'auth/network-request-failed':
      return new Error('Network error during Google Sign-In. Check your internet connection and retry.');
    case 'auth/invalid-api-key':
      return new Error('Firebase API key in firebase-applet-config.json is invalid.');
    default:
      return err instanceof Error ? err : new Error('Google Sign-In failed. Please try again.');
  }
}

export function onFirebaseAuthChange(callback: (user: AppUser | null) => void): () => void {
  // Resolve any redirect-based sign-in result if present
  getRedirectResult(auth)
    .then((result) => {
      if (result?.user) callback(mapFirebaseUser(result.user));
    })
    .catch((err) => {
      console.warn('Firebase redirect sign-in result error:', err);
    });

  return onAuthStateChanged(auth, (currentUser) => {
    callback(currentUser ? mapFirebaseUser(currentUser) : null);
  });
}

export async function getFirebaseCurrentUser(): Promise<AppUser | null> {
  return auth.currentUser ? mapFirebaseUser(auth.currentUser) : null;
}

export async function signInWithFirebaseGoogle(): Promise<AppUser | null> {
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    return mapFirebaseUser(cred.user);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    // Outside iframes, if popup is blocked we can gracefully fall back to redirect
    const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
    if (code === 'auth/popup-blocked' && !isInIframe) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw formatFirebaseAuthError(err);
  }
}

export async function getFirebaseIdToken(): Promise<string | null> {
  if (!auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}

export async function getFirebaseAuthHeaders(): Promise<Record<string, string>> {
  const token = await getFirebaseIdToken();
  return token
    ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
    : { 'Content-Type': 'application/json' };
}

export async function signOutFromFirebase(): Promise<void> {
  await signOut(auth);
}
