'use client';

import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, googleProvider } from '@/lib/firebase';
import type { AppUser } from '../../types';

function mapFirebaseUser(user: User): AppUser {
  const isBootstrappedAdmin = Boolean(
    user.email && user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() && user.emailVerified
  );
  return {
    id: user.uid,
    email: user.email ?? null,
    displayName: user.displayName || user.email || 'Firebase User',
    emailVerified: user.emailVerified,
    role: isBootstrappedAdmin ? 'admin' : 'student_parent',
    provider: 'supabase',
  };
}

export function onFirebaseAuthChange(callback: (user: AppUser | null) => void): () => void {
  return onAuthStateChanged(auth, (currentUser) => {
    callback(currentUser ? mapFirebaseUser(currentUser) : null);
  });
}

export async function getFirebaseCurrentUser(): Promise<AppUser | null> {
  return auth.currentUser ? mapFirebaseUser(auth.currentUser) : null;
}

export async function signInWithFirebaseGoogle(): Promise<AppUser> {
  const cred = await signInWithPopup(auth, googleProvider);
  return mapFirebaseUser(cred.user);
}

export async function signOutFromFirebase(): Promise<void> {
  await signOut(auth);
}
