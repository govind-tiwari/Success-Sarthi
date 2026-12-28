import 'server-only';
import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_STUDENT_PASSWORD } from './policy';

export const STUDENT_SESSION_COOKIE = 'ss_student_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

// Ephemeral fallback strictly for local dev when no secret env var is set (never a hardcoded string)
let ephemeralDevSecret: Buffer | null = null;

function getSessionSecret(): Buffer {
  const configured =
    process.env.STUDENT_SESSION_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (configured) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  if (!ephemeralDevSecret) {
    ephemeralDevSecret = crypto.randomBytes(32);
  }
  return ephemeralDevSecret;
}

export function hashStudentPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyStudentPassword(plain: string, storedHash: string): boolean {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const derived = crypto.scryptSync(plain, salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export interface StudentSessionPayload {
  schoolId: string;
  studentId: string;
  loginId: string;
  mustChangePassword: boolean;
  tokenVersion?: number;
  exp: number;
}

export interface StudentLiveCredentialStatus {
  valid: boolean;
  tokenVersion: number;
  mustChangePassword: boolean;
  error?: string;
}

/**
 * Checks the live DB token_version and must_change_password flag for a student session.
 * Legacy tokens omitting tokenVersion are treated as version 1.
 * Gracefully handles pre-0010 schemas where token_version has not been added yet.
 */
export async function verifyLiveStudentTokenVersion(
  supabase: SupabaseClient,
  session: Pick<StudentSessionPayload, 'schoolId' | 'studentId' | 'tokenVersion'>
): Promise<StudentLiveCredentialStatus> {
  const tokenVersion = typeof session.tokenVersion === 'number' && Number.isFinite(session.tokenVersion)
    ? session.tokenVersion
    : 1;

  const { data, error } = await supabase
    .from('student_credentials')
    .select('token_version, must_change_password')
    .eq('school_id', session.schoolId)
    .eq('student_id', session.studentId)
    .maybeSingle();

  if (error) {
    // Back-compat only when migration 0010 has not added token_version yet
    const msg = String(error.message || '');
    if (error.code === '42703' || /token_version/i.test(msg)) {
      const legacy = await supabase
        .from('student_credentials')
        .select('must_change_password')
        .eq('school_id', session.schoolId)
        .eq('student_id', session.studentId)
        .maybeSingle();
      if (legacy.error || !legacy.data) {
        return {
          valid: false,
          tokenVersion: 0,
          mustChangePassword: true,
          error: legacy.error?.message || 'Student credentials not found.',
        };
      }
      return {
        valid: tokenVersion === 1,
        tokenVersion: 1,
        mustChangePassword: Boolean(legacy.data.must_change_password),
        error: tokenVersion === 1 ? undefined : 'Session has been revoked. Please sign in again.',
      };
    }
    return {
      valid: false,
      tokenVersion: 0,
      mustChangePassword: true,
      error: error.message || 'Unable to verify student session.',
    };
  }

  if (!data) {
    return {
      valid: false,
      tokenVersion: 0,
      mustChangePassword: true,
      error: 'Student credentials not found.',
    };
  }

  const liveVersion = typeof data.token_version === 'number' && Number.isFinite(data.token_version)
    ? data.token_version
    : 1;
  const mustChangePassword = Boolean(data.must_change_password);

  if (tokenVersion !== liveVersion) {
    return {
      valid: false,
      tokenVersion: liveVersion,
      mustChangePassword,
      error: 'Session has been revoked. Please sign in again.',
    };
  }

  return {
    valid: true,
    tokenVersion: liveVersion,
    mustChangePassword,
  };
}

export function signStudentSessionToken(payload: Omit<StudentSessionPayload, 'exp'>): string {
  const full: StudentSessionPayload = { ...payload, exp: Date.now() + SESSION_TTL_MS };
  const body = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyStudentSessionToken(token: string | undefined | null): StudentSessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as StudentSessionPayload;
    if (!parsed?.studentId || !parsed?.loginId || !parsed?.schoolId || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function readStudentSessionFromRequest(request: Request): StudentSessionPayload | null {
  // 1. Support native mobile clients (Android/iOS) sending Authorization: Bearer <signed-student-token>
  const authHeader = request.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    const verified = verifyStudentSessionToken(bearer);
    if (verified) return verified;
  }

  // 2. Web clients continue using the HttpOnly cookie seamlessly
  const cookieHeader = request.headers.get('cookie') || '';
  const match = cookieHeader
    .split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${STUDENT_SESSION_COOKIE}=`));
  if (!match) return null;
  try {
    const token = decodeURIComponent(match.slice(STUDENT_SESSION_COOKIE.length + 1));
    return verifyStudentSessionToken(token);
  } catch {
    return null;
  }
}

export interface StudentAccessContext {
  mode: 'student' | 'impersonation';
  schoolId: string;
  studentId: string;
  loginId: string;
  mustChangePassword: boolean;
  impersonation?: {
    sessionId: string;
    superAdminUid: string;
    superAdminEmail: string | null;
    targetUserName: string;
    reason: string;
    expiresAt: string;
  };
}

/**
 * Resolves either a direct Student Portal session OR an active Super Admin
 * impersonation session targeting a student (verified via Firebase Bearer token
 * + live DB impersonation session check).
 */
export async function resolveStudentAccessContext(
  supabase: SupabaseClient,
  request: Request
): Promise<StudentAccessContext | null> {
  const session = readStudentSessionFromRequest(request);
  if (session) {
    const live = await verifyLiveStudentTokenVersion(supabase, session);
    if (!live.valid) {
      return null;
    }
    return {
      mode: 'student',
      schoolId: session.schoolId,
      studentId: session.studentId,
      loginId: session.loginId,
      mustChangePassword: session.mustChangePassword || live.mustChangePassword,
    };
  }

  const { readImpersonationTokenFromRequest, resolveActiveImpersonation } = await import('./impersonation');
  const impToken = readImpersonationTokenFromRequest(request);
  if (!impToken) return null;

  const { verifyFirebaseBearerToken, resolveAuthorizedUser } = await import('./auth');
  const { isSuperAdminRole } = await import('@/lib/auth/permissions');

  const verified = await verifyFirebaseBearerToken(request);
  if (!verified) return null;

  const defaultSchoolId = (process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);
  const realUser = await resolveAuthorizedUser(supabase, verified, defaultSchoolId);
  if (!isSuperAdminRole(realUser.role) || realUser.approvalStatus !== 'approved') {
    return null;
  }

  const active = await resolveActiveImpersonation(supabase, request, realUser);
  if (!active || active.targetUserType !== 'student') {
    return null;
  }

  return {
    mode: 'impersonation',
    schoolId: active.schoolId,
    studentId: active.targetUserId,
    loginId: active.targetUserEmail || active.targetUserId,
    mustChangePassword: false,
    impersonation: {
      sessionId: active.sessionId,
      superAdminUid: active.superAdminUid,
      superAdminEmail: active.superAdminEmail,
      targetUserName: active.targetUserName,
      reason: active.reason,
      expiresAt: active.expiresAt,
    },
  };
}

/**
 * Ensures a newly created student automatically receives a default login credential:
 * login_id = Student ID, password = "password", must_change_password = true.
 * Never overwrites an already-changed password.
 */
export async function ensureStudentCredentialInSupabase(
  supabase: SupabaseClient,
  schoolId: string,
  studentId: string,
  loginId: string
): Promise<void> {
  const normalizedLogin = loginId.trim();
  if (!studentId || !normalizedLogin) return;

  const existing = await supabase
    .from('student_credentials')
    .select('student_id')
    .eq('school_id', schoolId)
    .eq('student_id', studentId)
    .maybeSingle();

  if (existing.error || existing.data) return;

  await supabase
    .from('student_credentials')
    .upsert(
      {
        school_id: schoolId,
        student_id: studentId,
        login_id: normalizedLogin,
        password_hash: hashStudentPassword(DEFAULT_STUDENT_PASSWORD),
        must_change_password: true,
      },
      { onConflict: 'school_id,student_id', ignoreDuplicates: true }
    )
    .then(() => {});
}
