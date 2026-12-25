'use client';

import { DEFAULT_STUDENT_PASSWORD } from '@/lib/server/policy';

const LOCAL_CREDS_KEY = 'success_sarthi_student_creds_v1';

export interface LocalStudentCredential {
  studentId: string;
  loginId: string;
  saltHex: string;
  hashHex: string;
  mustChangePassword: boolean;
  passwordChangedAt?: string;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Salted(plain: string, saltHex: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const enc = new TextEncoder().encode(`${saltHex}:${plain}`);
    const digest = await crypto.subtle.digest('SHA-256', enc);
    return toHex(new Uint8Array(digest));
  }
  // Minimal deterministic fallback only if SubtleCrypto is unavailable in an insecure context
  let h = 2166136261;
  const s = `${saltHex}:${plain}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function randomSalt(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint8Array(12);
    crypto.getRandomValues(arr);
    return toHex(arr);
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
}

function readAllCreds(): LocalStudentCredential[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_CREDS_KEY);
    return raw ? (JSON.parse(raw) as LocalStudentCredential[]) : [];
  } catch {
    return [];
  }
}

function writeAllCreds(creds: LocalStudentCredential[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_CREDS_KEY, JSON.stringify(creds));
  } catch {
    // Ignore storage quota errors in preview
  }
}

export async function ensureLocalStudentCredential(studentId: string, loginId: string): Promise<LocalStudentCredential> {
  const creds = readAllCreds();
  const existing = creds.find(
    (c) => c.studentId === studentId || c.loginId.toUpperCase() === loginId.trim().toUpperCase()
  );
  if (existing) return existing;

  const saltHex = randomSalt();
  const hashHex = await sha256Salted(DEFAULT_STUDENT_PASSWORD, saltHex);
  const created: LocalStudentCredential = {
    studentId,
    loginId: loginId.trim(),
    saltHex,
    hashHex,
    mustChangePassword: true,
  };
  writeAllCreds([...creds, created]);
  return created;
}

export async function verifyLocalStudentLogin(
  loginId: string,
  password: string,
  knownStudents: { id: string; loginId: string }[]
): Promise<{ ok: boolean; studentId?: string; loginId?: string; mustChangePassword?: boolean; error?: string }> {
  const match = knownStudents.find(
    (s) => s.loginId.trim().toUpperCase() === loginId.trim().toUpperCase()
  );
  if (!match) {
    return { ok: false, error: 'Invalid Student ID or password.' };
  }
  const cred = await ensureLocalStudentCredential(match.id, match.loginId);
  const candidateHash = await sha256Salted(password, cred.saltHex);
  if (candidateHash !== cred.hashHex) {
    return { ok: false, error: 'Invalid Student ID or password.' };
  }
  return {
    ok: true,
    studentId: match.id,
    loginId: match.loginId,
    mustChangePassword: cred.mustChangePassword,
  };
}

export async function changeLocalStudentPassword(
  studentId: string,
  loginId: string,
  newPassword: string,
  currentPassword?: string
): Promise<{ ok: boolean; passwordChangedAt?: string; error?: string }> {
  const creds = readAllCreds();
  const idx = creds.findIndex(
    (c) => c.studentId === studentId || c.loginId.toUpperCase() === loginId.trim().toUpperCase()
  );
  if (idx < 0) {
    return { ok: false, error: 'Student credential record not found.' };
  }
  const cred = creds[idx];
  if (!cred.mustChangePassword && currentPassword !== undefined) {
    const check = await sha256Salted(currentPassword, cred.saltHex);
    if (check !== cred.hashHex) {
      return { ok: false, error: 'Current password is incorrect.' };
    }
  }
  const saltHex = randomSalt();
  const hashHex = await sha256Salted(newPassword, saltHex);
  const now = new Date().toISOString();
  creds[idx] = {
    ...cred,
    saltHex,
    hashHex,
    mustChangePassword: false,
    passwordChangedAt: now,
  };
  writeAllCreds(creds);
  return { ok: true, passwordChangedAt: now };
}

export async function resetLocalStudentPassword(studentId: string, loginId: string): Promise<void> {
  const creds = readAllCreds().filter(
    (c) => c.studentId !== studentId && c.loginId.toUpperCase() !== loginId.trim().toUpperCase()
  );
  const saltHex = randomSalt();
  const hashHex = await sha256Salted(DEFAULT_STUDENT_PASSWORD, saltHex);
  creds.push({
    studentId,
    loginId: loginId.trim(),
    saltHex,
    hashHex,
    mustChangePassword: true,
  });
  writeAllCreds(creds);
}
