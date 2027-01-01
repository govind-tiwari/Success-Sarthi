import 'server-only';
import { createHash, createVerify } from 'crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import firebaseConfig from '../../../firebase-applet-config.json';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { getAmplifyGen3BackendClient } from '@/lib/db/amplifyBackendClient';
import { getAwsPostgresClient } from '@/lib/db/pgClient';
import { isOwnerRole, isSuperAdminRole } from '@/lib/auth/permissions';
import type { ApprovalStatus, UserRole } from '@/types/erp';
import {
  DEFAULT_ADMIN_EMAIL,
  DEFAULT_SUPER_ADMIN_EMAIL,
  getAdminNotificationPolicy,
  getAuthorizedAdminEmail,
  getNewStaffInitialApprovalStatus,
  getSuperAdminEmail,
  isProtectedAdminEmail,
  isSuperAdminEmail,
  resolveServerRole,
} from './policy';
import {
  extractClientIp,
  readImpersonationTokenFromRequest,
  recordImpersonationAudit,
  resolveActiveImpersonation,
} from './impersonation';
import { requireDeveloperStepUp } from './devAudit';

export {
  DEFAULT_ADMIN_EMAIL,
  DEFAULT_SUPER_ADMIN_EMAIL,
  getAdminNotificationPolicy,
  getAuthorizedAdminEmail,
  getNewStaffInitialApprovalStatus,
  getSuperAdminEmail,
  isProtectedAdminEmail,
  isSuperAdminEmail,
  resolveServerRole,
};

export interface VerifiedIdentity {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  provider: 'firebase';
  authTimeSec?: number;
}

export interface ImpersonationMetadata {
  sessionId: string;
  superAdminUid: string;
  superAdminEmail: string | null;
  reason: string;
  targetUserType: 'staff' | 'student';
  targetUserName?: string;
  schoolId?: string;
  expiresAt?: string;
}

export interface AuthorizedUserContext extends VerifiedIdentity {
  internalUserId: string;
  role: UserRole;
  approvalStatus: ApprovalStatus;
  isProtectedAdmin: boolean;
  impersonation?: ImpersonationMetadata;
}

let cachedUatClient: SupabaseClient | null = null;
let cachedUatKey = '';

const TOKEN_CACHE_MAX_ENTRIES = 500;
const TOKEN_CACHE_MAX_TTL_MS = 60_000;
const verifiedTokenCache = new Map<string, { identity: VerifiedIdentity; expiresAtMs: number }>();

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const CERTS_MIN_TTL_MS = 60_000;
const CERTS_DEFAULT_TTL_MS = 3_600_000;
const CERTS_MAX_TTL_MS = 86_400_000;
const CERTS_REFRESH_COOLDOWN_MS = 30_000;
const JWT_CLOCK_SKEW_SEC = 300;

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiresAtMs = 0;
let lastCertsFetchAttemptMs = 0;
let inFlightCertsFetch: Promise<Record<string, string> | null> | null = null;

function parseCacheControlMaxAgeMs(headerValue: string | null): number {
  if (!headerValue) return CERTS_DEFAULT_TTL_MS;
  const match = headerValue.match(/max-age=(\d+)/i);
  if (!match) return CERTS_DEFAULT_TTL_MS;
  const sec = Number(match[1]);
  if (!Number.isFinite(sec) || sec <= 0) return CERTS_DEFAULT_TTL_MS;
  return Math.min(CERTS_MAX_TTL_MS, Math.max(CERTS_MIN_TTL_MS, sec * 1000));
}

async function fetchFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string> | null> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && cachedCertsExpiresAtMs > now) {
    return cachedCerts;
  }
  if (forceRefresh && cachedCerts && now - lastCertsFetchAttemptMs < CERTS_REFRESH_COOLDOWN_MS) {
    return cachedCerts;
  }
  if (inFlightCertsFetch) {
    return inFlightCertsFetch;
  }

  lastCertsFetchAttemptMs = now;
  inFlightCertsFetch = (async () => {
    try {
      const res = await fetch(FIREBASE_CERTS_URL, {
        cache: 'no-store',
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) return cachedCerts;
      const certs = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!certs || typeof certs !== 'object') return cachedCerts;
      const validCerts: Record<string, string> = {};
      for (const [kid, pem] of Object.entries(certs)) {
        if (kid && typeof pem === 'string' && pem.includes('BEGIN CERTIFICATE')) {
          validCerts[kid] = pem;
        }
      }
      if (Object.keys(validCerts).length === 0) return cachedCerts;
      cachedCerts = validCerts;
      cachedCertsExpiresAtMs = Date.now() + parseCacheControlMaxAgeMs(res.headers.get('cache-control'));
      return cachedCerts;
    } catch {
      return cachedCerts;
    } finally {
      inFlightCertsFetch = null;
    }
  })();

  return inFlightCertsFetch;
}

interface JwtHeader {
  alg?: unknown;
  kid?: unknown;
}

interface FirebaseJwtPayload {
  iss?: unknown;
  aud?: unknown;
  sub?: unknown;
  exp?: unknown;
  iat?: unknown;
  auth_time?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

async function verifyFirebaseJwtLocally(
  idToken: string,
  projectId: string
): Promise<{ status: 'valid'; identity: VerifiedIdentity; expMs: number } | { status: 'invalid' } | { status: 'certs_unavailable' }> {
  const parts = idToken.split('.');
  if (parts.length !== 3) return { status: 'invalid' };
  const [headerB64, payloadB64, signatureB64] = parts;
  if (!headerB64 || !payloadB64 || !signatureB64) return { status: 'invalid' };

  const header = decodeBase64UrlJson<JwtHeader>(headerB64);
  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return { status: 'invalid' };
  }

  let certs = await fetchFirebasePublicCerts(false);
  if (!certs) return { status: 'certs_unavailable' };
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await fetchFirebasePublicCerts(true);
    if (!certs) return { status: 'certs_unavailable' };
    certPem = certs[header.kid];
  }
  if (!certPem) return { status: 'invalid' };

  let signatureValid = false;
  try {
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    signatureValid = verifier.verify(certPem, Buffer.from(signatureB64, 'base64url'));
  } catch {
    return { status: 'invalid' };
  }
  if (!signatureValid) return { status: 'invalid' };

  const payload = decodeBase64UrlJson<FirebaseJwtPayload>(payloadB64);
  if (!payload) return { status: 'invalid' };

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${projectId}`;
  if (payload.iss !== expectedIss) return { status: 'invalid' };
  if (payload.aud !== projectId) return { status: 'invalid' };
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    return { status: 'invalid' };
  }
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowSec) {
    return { status: 'invalid' };
  }
  if (
    typeof payload.iat !== 'number' ||
    !Number.isFinite(payload.iat) ||
    payload.iat > nowSec + JWT_CLOCK_SKEW_SEC
  ) {
    return { status: 'invalid' };
  }
  if (
    payload.auth_time !== undefined &&
    (typeof payload.auth_time !== 'number' ||
      !Number.isFinite(payload.auth_time) ||
      payload.auth_time > nowSec + JWT_CLOCK_SKEW_SEC)
  ) {
    return { status: 'invalid' };
  }

  const authTimeSec = typeof payload.auth_time === 'number' ? payload.auth_time : undefined;
  const identity: VerifiedIdentity = {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : null,
    displayName: typeof payload.name === 'string' ? payload.name : null,
    emailVerified: Boolean(payload.email_verified),
    provider: 'firebase',
    ...(authTimeSec !== undefined ? { authTimeSec } : {}),
  };

  return { status: 'valid', identity, expMs: payload.exp * 1000 };
}

function cacheVerifiedToken(tokenHash: string, identity: VerifiedIdentity, expMs: number | null): void {
  const now = Date.now();
  const maxAllowedExp = now + TOKEN_CACHE_MAX_TTL_MS;
  const expiresAtMs = expMs ? Math.min(expMs - 5_000, maxAllowedExp) : maxAllowedExp;
  if (expiresAtMs > now + 2_000) {
    if (verifiedTokenCache.size >= TOKEN_CACHE_MAX_ENTRIES) {
      const oldestKey = verifiedTokenCache.keys().next().value;
      if (oldestKey) verifiedTokenCache.delete(oldestKey);
    }
    verifiedTokenCache.set(tokenHash, { identity, expiresAtMs });
  }
}

function decodeJwtClaims(idToken: string): { expMs: number | null; authTimeSec?: number } {
  try {
    const parts = idToken.split('.');
    if (parts.length < 2) return { expMs: null };
    const payloadJson = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const payload = JSON.parse(payloadJson) as { exp?: number; auth_time?: number };
    const expMs =
      typeof payload.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp * 1000 : null;
    const authTimeSec =
      typeof payload.auth_time === 'number' && Number.isFinite(payload.auth_time)
        ? payload.auth_time
        : undefined;
    return { expMs, authTimeSec };
  } catch {
    return { expMs: null };
  }
}

export function getServerSupabaseForUat(): {
  supabase?: SupabaseClient;
  errorResponse?: NextResponse;
} {
  // 1. AWS Amplify Gen 3 managed PostgreSQL (SigV4 service_role via auto-injected AMPLIFY_BACKEND_URL).
  const amplifyClient = getAmplifyGen3BackendClient();
  if (amplifyClient) {
    return { supabase: amplifyClient as unknown as SupabaseClient };
  }
  // 2. Direct PostgreSQL connection via DATABASE_URL (Amazon RDS / external / local Postgres).
  const pgClient = getAwsPostgresClient();
  if (pgClient) {
    return { supabase: pgClient as unknown as SupabaseClient };
  }
  // 3. Supabase UAT fallback (strictly disabled in Production).
  if (resolveAppEnvironment() === 'production') {
    return {
      errorResponse: NextResponse.json(
        { error: 'Supabase UAT backend is strictly disabled in Production.' },
        { status: 403 }
      ),
    };
  }
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return {
      errorResponse: NextResponse.json(
        {
          error:
            'Supabase server credentials (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY) are not configured on this server.',
        },
        { status: 503 }
      ),
    };
  }
  const cacheKey = `${supabaseUrl}::${serviceRoleKey}`;
  if (!cachedUatClient || cachedUatKey !== cacheKey) {
    cachedUatClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    cachedUatKey = cacheKey;
  }
  return { supabase: cachedUatClient };
}

export async function verifyFirebaseBearerToken(request: Request): Promise<VerifiedIdentity | null> {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  const projectId = firebaseConfig?.projectId?.trim();
  if (!idToken || (!projectId && !firebaseConfig?.apiKey)) return null;

  const tokenHash = createHash('sha256').update(idToken).digest('hex');
  const now = Date.now();
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached) {
    if (cached.expiresAtMs > now) {
      return cached.identity;
    }
    verifiedTokenCache.delete(tokenHash);
  }

  // Fast path: local RS256 JWKS verification against cached Google public certs (<2ms).
  if (projectId) {
    const localResult = await verifyFirebaseJwtLocally(idToken, projectId);
    if (localResult.status === 'valid') {
      cacheVerifiedToken(tokenHash, localResult.identity, localResult.expMs);
      return localResult.identity;
    }
    if (localResult.status === 'invalid') {
      return null;
    }
    // Only fall back to accounts:lookup when public certs could not be fetched.
  }

  if (!firebaseConfig?.apiKey) return null;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        cache: 'no-store',
        signal: AbortSignal.timeout(8_000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      users?: { localId?: string; email?: string; displayName?: string; emailVerified?: boolean }[];
    } | null;
    const u = data?.users?.[0];
    if (!u?.localId) return null;
    const jwtClaims = decodeJwtClaims(idToken);
    const identity: VerifiedIdentity = {
      uid: u.localId,
      email: u.email ?? null,
      displayName: u.displayName ?? null,
      emailVerified: Boolean(u.emailVerified),
      provider: 'firebase',
      ...(jwtClaims.authTimeSec !== undefined ? { authTimeSec: jwtClaims.authTimeSec } : {}),
    };

    cacheVerifiedToken(tokenHash, identity, jwtClaims.expMs);
    return identity;
  } catch {
    return null;
  }
}

export async function resolveAuthorizedUser(
  supabase: SupabaseClient,
  identity: VerifiedIdentity,
  schoolId: string
): Promise<AuthorizedUserContext> {
  // Speculatively fetch linked auth identity and profile by Firebase UID in parallel
  const [identityRes, directProfileRes] = await Promise.all([
    supabase
      .from('user_auth_identities')
      .select('user_id')
      .eq('school_id', schoolId)
      .eq('provider', identity.provider)
      .eq('provider_subject', identity.uid)
      .maybeSingle(),
    supabase
      .from('user_profiles')
      .select('user_id, role, approval_status, is_protected_admin')
      .eq('school_id', schoolId)
      .eq('user_id', identity.uid)
      .maybeSingle(),
  ]);

  let internalUserId = identity.uid;
  if (!identityRes.error && identityRes.data?.user_id) {
    internalUserId = String(identityRes.data.user_id);
  }

  let existing = !directProfileRes.error ? directProfileRes.data : null;
  if (internalUserId !== identity.uid) {
    const linkedProfileRes = await supabase
      .from('user_profiles')
      .select('user_id, role, approval_status, is_protected_admin')
      .eq('school_id', schoolId)
      .eq('user_id', internalUserId)
      .maybeSingle();
    existing = !linkedProfileRes.error ? linkedProfileRes.data : null;
  }

  // If accessing another school tenant, preserve protected platform Super Admin status if granted on another tenant
  if (!existing && !isSuperAdminEmail(identity.email, identity.emailVerified)) {
    const crossSchoolSuperAdminRes = await supabase
      .from('user_profiles')
      .select('user_id, role, approval_status, is_protected_admin')
      .eq('user_id', internalUserId)
      .eq('role', 'super_admin')
      .eq('is_protected_admin', true)
      .limit(1)
      .maybeSingle();
    if (!crossSchoolSuperAdminRes.error && crossSchoolSuperAdminRes.data) {
      existing = crossSchoolSuperAdminRes.data;
    }
  }

  const resolved = resolveServerRole({
    email: identity.email,
    emailVerified: identity.emailVerified,
    existingRole: existing?.role as string | undefined,
    existingProtected: Boolean(existing?.is_protected_admin),
  });

  const approvalStatus: ApprovalStatus = resolved.isProtectedAdmin
    ? 'approved'
    : ((existing?.approval_status as ApprovalStatus | undefined) || getNewStaffInitialApprovalStatus());

  return {
    ...identity,
    internalUserId,
    role: resolved.role,
    approvalStatus,
    isProtectedAdmin: resolved.isProtectedAdmin,
  };
}

export async function recordAccountAudit(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    actorUid: string;
    actorEmail?: string | null;
    targetUid: string;
    targetEmail?: string | null;
    action:
      | 'user_created'
      | 'first_authenticated'
      | 'login_succeeded'
      | 'role_assigned'
      | 'role_changed'
      | 'access_status_changed'
      | 'identity_linked'
      | 'admin_action';
    previousValue?: Record<string, unknown>;
    newValue?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    await supabase.from('account_audit_logs').insert({
      school_id: params.schoolId,
      actor_uid: params.actorUid.slice(0, 128),
      actor_email: params.actorEmail ? params.actorEmail.slice(0, 160) : null,
      target_uid: params.targetUid.slice(0, 128),
      target_email: params.targetEmail ? params.targetEmail.slice(0, 160) : null,
      action: params.action,
      previous_value: params.previousValue ?? {},
      new_value: params.newValue ?? {},
    });
  } catch {
    // Non-blocking audit write so auth never breaks if migration 0004 isn't applied yet
  }
}

export function getAuthorizedSchoolId(requestedSchoolId?: string | null): string {
  const trimmed = String(requestedSchoolId || '').trim();
  const fallback = String(process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').trim();
  return (trimmed || fallback || 'success-sarthi').slice(0, 64);
}

/**
 * Strictly requires the real authenticated actor to be the single verified Platform Super Admin.
 * NEVER grants Super Admin privileges from an impersonated session or non-matching email.
 */
export async function requireSuperAdmin(
  supabase: SupabaseClient,
  request: Request,
  schoolId?: string
): Promise<{ user?: AuthorizedUserContext; errorResponse?: NextResponse }> {
  const verified = await verifyFirebaseBearerToken(request);
  if (!verified) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Authentication required. Please sign in with Google.' },
        { status: 401 }
      ),
    };
  }
  const resolvedSchoolId = String(
    schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi'
  ).slice(0, 64);
  const user = await resolveAuthorizedUser(supabase, verified, resolvedSchoolId);
  if (
    user.approvalStatus !== 'approved' ||
    !isSuperAdminRole(user.role) ||
    !isSuperAdminEmail(verified.email, verified.emailVerified)
  ) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Platform Super Admin privileges required.' },
        { status: 403 }
      ),
    };
  }
  return { user };
}

/**
 * Strict Developer Control Plane guard:
 * - Rejects any request carrying an active impersonation token
 * - Enforces single verified Super Admin email + approved super_admin role
 * - Optionally enforces MFA/recent-auth step-up verification
 */
export async function requireDeveloperSuperAdmin(
  supabase: SupabaseClient,
  request: Request,
  opts?: { requireStepUp?: boolean; schoolId?: string }
): Promise<{
  user?: AuthorizedUserContext;
  errorResponse?: NextResponse;
  stepUpMethod?: 'totp' | 'recent_auth';
}> {
  if (readImpersonationTokenFromRequest(request)) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Developer Control Plane endpoints cannot be accessed while impersonating another user.' },
        { status: 403 }
      ),
    };
  }

  const res = await requireSuperAdmin(supabase, request, opts?.schoolId);
  if (res.errorResponse || !res.user) return res;

  if (opts?.requireStepUp) {
    const stepUp = requireDeveloperStepUp(request, res.user);
    if (!stepUp.ok) {
      return { errorResponse: stepUp.errorResponse };
    }
    return { user: res.user, stepUpMethod: stepUp.method };
  }

  return { user: res.user };
}

export async function requireStaffOrAdmin(
  supabase: SupabaseClient,
  request: Request,
  schoolId: string
): Promise<{ user?: AuthorizedUserContext; errorResponse?: NextResponse }> {
  const verified = await verifyFirebaseBearerToken(request);
  if (!verified) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Authentication required. Please sign in with Google.' },
        { status: 401 }
      ),
    };
  }
  const realUser = await resolveAuthorizedUser(supabase, verified, schoolId);
  if (realUser.approvalStatus === 'suspended') {
    return {
      errorResponse: NextResponse.json(
        { error: 'Your account is suspended. Contact the school administrator.' },
        { status: 403 }
      ),
    };
  }
  if (!realUser.isProtectedAdmin && realUser.approvalStatus === 'pending_review') {
    return {
      errorResponse: NextResponse.json(
        { error: 'Your account is awaiting Owner/Admin role assignment.' },
        { status: 403 }
      ),
    };
  }

  // If the real actor is an approved Super Admin with an impersonation token present,
  // enforce the impersonated target's exact role & restrictions and fail closed on invalid/cross-school tokens.
  if (isSuperAdminRole(realUser.role) && readImpersonationTokenFromRequest(request)) {
    const active = await resolveActiveImpersonation(supabase, request, realUser);
    if (!active || active.schoolId !== schoolId) {
      return {
        errorResponse: NextResponse.json(
          { error: 'Impersonation session is invalid, expired, revoked, or targets a different school.' },
          { status: 403 }
        ),
      };
    }
    if (active.targetUserType === 'staff') {
      const targetApproval = (active.targetApprovalStatus as ApprovalStatus | undefined) || 'approved';
      if (targetApproval === 'suspended') {
        return {
          errorResponse: NextResponse.json(
            { error: 'Impersonated account is suspended. Contact the school administrator.' },
            { status: 403 }
          ),
        };
      }
      if (targetApproval === 'pending_review') {
        return {
          errorResponse: NextResponse.json(
            { error: 'Impersonated account is awaiting Owner/Admin role assignment.' },
            { status: 403 }
          ),
        };
      }
      const targetRole: UserRole = isSuperAdminRole(active.targetUserRole)
        ? 'owner'
        : (active.targetUserRole as UserRole);
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        let pathname = '';
        try {
          pathname = new URL(request.url).pathname;
        } catch {
          pathname = '';
        }
        void recordImpersonationAudit(supabase, {
          sessionId: active.sessionId,
          superAdminUid: active.superAdminUid,
          superAdminEmail: active.superAdminEmail || realUser.email || '',
          targetUserId: active.targetUserId,
          targetUserRole: targetRole,
          schoolId,
          action: `api_mutation:${request.method}`,
          details: { path: pathname },
          ipAddress: extractClientIp(request),
        });
      }
      return {
        user: {
          ...realUser,
          internalUserId: active.targetUserId,
          email: active.targetUserEmail ?? realUser.email,
          displayName: active.targetUserName || realUser.displayName,
          role: targetRole,
          approvalStatus: targetApproval,
          isProtectedAdmin: false,
          impersonation: {
            sessionId: active.sessionId,
            superAdminUid: active.superAdminUid,
            superAdminEmail: active.superAdminEmail,
            reason: active.reason,
            targetUserType: 'staff',
            targetUserName: active.targetUserName,
            schoolId: active.schoolId,
            expiresAt: active.expiresAt,
          },
        },
      };
    }

    // Student impersonation on ERP routes is capped at 'parent' restrictions (403 on staff-only routes)
    return {
      user: {
        ...realUser,
        internalUserId: active.targetUserId,
        email: active.targetUserEmail ?? realUser.email,
        displayName: active.targetUserName || realUser.displayName,
        role: 'parent',
        approvalStatus: 'approved',
        isProtectedAdmin: false,
        impersonation: {
          sessionId: active.sessionId,
          superAdminUid: active.superAdminUid,
          superAdminEmail: active.superAdminEmail,
          reason: active.reason,
          targetUserType: 'student',
          targetUserName: active.targetUserName,
          schoolId: active.schoolId,
          expiresAt: active.expiresAt,
        },
      },
    };
  }

  return { user: realUser };
}

export async function requireAdmin(
  supabase: SupabaseClient,
  request: Request,
  schoolId: string
): Promise<{ user?: AuthorizedUserContext; errorResponse?: NextResponse }> {
  const res = await requireStaffOrAdmin(supabase, request, schoolId);
  if (res.errorResponse || !res.user) return res;
  if (!isOwnerRole(res.user.role)) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Owner (Admin) privileges required for this action.' },
        { status: 403 }
      ),
    };
  }
  return { user: res.user };
}

export async function requireOwnerOrExecutive(
  supabase: SupabaseClient,
  request: Request,
  schoolId: string
): Promise<{ user?: AuthorizedUserContext; errorResponse?: NextResponse }> {
  const res = await requireStaffOrAdmin(supabase, request, schoolId);
  if (res.errorResponse || !res.user) return res;
  if (!isOwnerRole(res.user.role) && res.user.role !== 'executive') {
    return {
      errorResponse: NextResponse.json(
        { error: 'Owner or Executive privileges required.' },
        { status: 403 }
      ),
    };
  }
  return { user: res.user };
}
