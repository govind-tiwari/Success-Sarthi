import 'server-only';
import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isSuperAdminRole } from '@/lib/auth/permissions';

export const IMPERSONATION_COOKIE = 'ss_impersonation_session';
export const IMPERSONATION_HEADER = 'x-impersonation-token';
export const MAX_IMPERSONATION_TTL_MS = 30 * 60 * 1000; // 30 minutes
const IMPERSONATION_CACHE_TTL_MS = 10_000; // 10 seconds
const IMPERSONATION_CACHE_MAX_ENTRIES = 200;

interface CachedImpersonationEntry {
  context: ActiveImpersonationContext;
  cachedAt: number;
  expiresAtMs: number;
}

const impersonationSessionCache = new Map<string, CachedImpersonationEntry>();

export function invalidateImpersonationCache(sessionId?: string): void {
  if (sessionId) {
    impersonationSessionCache.delete(sessionId);
    return;
  }
  impersonationSessionCache.clear();
}

function getCachedImpersonation(sessionId: string): CachedImpersonationEntry | null {
  const entry = impersonationSessionCache.get(sessionId);
  if (!entry) return null;
  const now = Date.now();
  if (now - entry.cachedAt > IMPERSONATION_CACHE_TTL_MS || now >= entry.expiresAtMs) {
    impersonationSessionCache.delete(sessionId);
    return null;
  }
  return entry;
}

function setCachedImpersonation(
  sessionId: string,
  context: ActiveImpersonationContext,
  expiresAtMs: number
): void {
  if (impersonationSessionCache.has(sessionId)) {
    impersonationSessionCache.delete(sessionId);
  } else if (impersonationSessionCache.size >= IMPERSONATION_CACHE_MAX_ENTRIES) {
    const oldestKey = impersonationSessionCache.keys().next().value;
    if (oldestKey !== undefined) impersonationSessionCache.delete(oldestKey);
  }
  impersonationSessionCache.set(sessionId, {
    context,
    cachedAt: Date.now(),
    expiresAtMs,
  });
}

let ephemeralDevSecret: Buffer | null = null;

function getImpersonationSecret(): Buffer {
  const configured =
    process.env.IMPERSONATION_SESSION_SECRET?.trim() ||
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

export interface ImpersonationTokenPayload {
  sessionId: string;
  superAdminUid: string;
  superAdminEmail: string;
  targetUserId: string;
  targetUserEmail?: string | null;
  targetUserName: string;
  targetUserRole: string;
  targetUserType: 'staff' | 'student';
  schoolId: string;
  reason: string;
  iat: number;
  exp: number;
}

export interface ActiveImpersonationContext {
  sessionId: string;
  superAdminUid: string;
  superAdminEmail: string | null;
  targetUserId: string;
  targetUserEmail?: string | null;
  targetUserName: string;
  targetUserRole: string;
  targetUserType: 'staff' | 'student';
  schoolId: string;
  reason: string;
  expiresAt: string;
  targetApprovalStatus?: string;
}

export function extractClientIp(request: Request): string | null {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  return realIp ? realIp.slice(0, 64) : null;
}

export function signImpersonationToken(
  payload: Omit<ImpersonationTokenPayload, 'iat' | 'exp'> & { exp?: number }
): string {
  const now = Date.now();
  const maxExp = now + MAX_IMPERSONATION_TTL_MS;
  const exp = typeof payload.exp === 'number' && payload.exp > now ? Math.min(payload.exp, maxExp) : maxExp;
  const full: ImpersonationTokenPayload = {
    ...payload,
    iat: now,
    exp,
  };
  const body = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', getImpersonationSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyImpersonationToken(token: string | null | undefined): ImpersonationTokenPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', getImpersonationSecret()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as ImpersonationTokenPayload;
    if (
      !parsed?.sessionId ||
      !parsed?.superAdminUid ||
      !parsed?.targetUserId ||
      !parsed?.schoolId ||
      (parsed.targetUserType !== 'staff' && parsed.targetUserType !== 'student') ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function readImpersonationTokenFromRequest(request: Request): string | null {
  const headerToken = request.headers.get(IMPERSONATION_HEADER)?.trim();
  if (headerToken) return headerToken;

  const cookieHeader = request.headers.get('cookie') || '';
  const match = cookieHeader
    .split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${IMPERSONATION_COOKIE}=`));
  if (!match) return null;
  try {
    const value = decodeURIComponent(match.slice(IMPERSONATION_COOKIE.length + 1)).trim();
    return value || null;
  } catch {
    return null;
  }
}

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const msg = String(error.message || '');
  return error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(msg);
}

export async function resolveActiveImpersonation(
  supabase: SupabaseClient | null,
  request: Request,
  realSuperAdmin: { internalUserId: string; role: string; approvalStatus: string }
): Promise<ActiveImpersonationContext | null> {
  if (!isSuperAdminRole(realSuperAdmin.role) || realSuperAdmin.approvalStatus !== 'approved') {
    return null;
  }

  const rawToken = readImpersonationTokenFromRequest(request);
  if (!rawToken) return null;

  const verified = verifyImpersonationToken(rawToken);
  if (!verified || verified.superAdminUid !== realSuperAdmin.internalUserId) {
    return null;
  }

  if (!supabase) {
    return {
      sessionId: verified.sessionId,
      superAdminUid: verified.superAdminUid,
      superAdminEmail: verified.superAdminEmail || null,
      targetUserId: verified.targetUserId,
      targetUserEmail: verified.targetUserEmail ?? null,
      targetUserName: verified.targetUserName,
      targetUserRole: verified.targetUserRole,
      targetUserType: verified.targetUserType,
      schoolId: verified.schoolId,
      reason: verified.reason,
      expiresAt: new Date(verified.exp).toISOString(),
    };
  }

  const cached = getCachedImpersonation(verified.sessionId);
  if (cached) {
    if (
      cached.context.superAdminUid !== realSuperAdmin.internalUserId ||
      cached.context.targetUserId !== verified.targetUserId ||
      cached.context.schoolId !== verified.schoolId ||
      cached.context.targetUserType !== verified.targetUserType
    ) {
      return null;
    }
    return cached.context;
  }

  const sessionQuery = supabase
    .from('impersonation_sessions')
    .select(
      'id, super_admin_uid, super_admin_email, target_user_id, target_user_email, target_user_name, target_user_role, target_user_type, school_id, reason, status, expires_at'
    )
    .eq('id', verified.sessionId)
    .maybeSingle();

  const profileQuery =
    verified.targetUserType === 'staff'
      ? supabase
          .from('user_profiles')
          .select('role, approval_status')
          .eq('school_id', verified.schoolId)
          .eq('user_id', verified.targetUserId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null });

  const [{ data: row, error }, profileRes] = await Promise.all([sessionQuery, profileQuery]);

  if (error) {
    // Fail closed on missing table or DB lookup errors so impersonation can never bypass revocation checks
    return null;
  }

  if (!row) {
    invalidateImpersonationCache(verified.sessionId);
    return null;
  }
  if (
    row.super_admin_uid !== realSuperAdmin.internalUserId ||
    row.target_user_id !== verified.targetUserId ||
    row.school_id !== verified.schoolId ||
    row.target_user_type !== verified.targetUserType
  ) {
    invalidateImpersonationCache(verified.sessionId);
    return null;
  }

  const expiresMs = new Date(String(row.expires_at)).getTime();
  if (row.status !== 'active' || !Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    invalidateImpersonationCache(verified.sessionId);
    if (row.status === 'active' && Number.isFinite(expiresMs) && expiresMs <= Date.now()) {
      void supabase
        .from('impersonation_sessions')
        .update({ status: 'expired', ended_at: new Date().toISOString() })
        .eq('id', verified.sessionId);
    }
    return null;
  }

  let liveRole = String(row.target_user_role || verified.targetUserRole);
  let targetApprovalStatus = 'approved';

  if (row.target_user_type === 'staff' && profileRes.data) {
    liveRole = String(profileRes.data.role || liveRole);
    targetApprovalStatus = String(profileRes.data.approval_status || 'approved');
    // Never allow impersonating a super_admin even if target was promoted mid-session
    if (isSuperAdminRole(liveRole)) {
      invalidateImpersonationCache(verified.sessionId);
      return null;
    }
  }

  const context: ActiveImpersonationContext = {
    sessionId: String(row.id),
    superAdminUid: String(row.super_admin_uid),
    superAdminEmail: (row.super_admin_email as string | null) ?? null,
    targetUserId: String(row.target_user_id),
    targetUserEmail: (row.target_user_email as string | null) ?? null,
    targetUserName: String(row.target_user_name || verified.targetUserName),
    targetUserRole: liveRole,
    targetUserType: row.target_user_type as 'staff' | 'student',
    schoolId: String(row.school_id),
    reason: String(row.reason || verified.reason),
    expiresAt: String(row.expires_at),
    targetApprovalStatus,
  };

  setCachedImpersonation(
    verified.sessionId,
    context,
    Math.min(verified.exp, expiresMs)
  );

  return context;
}

export async function recordImpersonationAudit(
  supabase: SupabaseClient,
  entry: {
    sessionId: string;
    superAdminUid: string;
    superAdminEmail: string;
    targetUserId: string;
    targetUserRole: string;
    schoolId: string;
    action: string;
    details?: Record<string, unknown>;
    ipAddress?: string | null;
  }
): Promise<void> {
  try {
    const { error } = await supabase.from('impersonation_audit_logs').insert({
      session_id: entry.sessionId.slice(0, 128),
      super_admin_uid: entry.superAdminUid.slice(0, 128),
      super_admin_email: entry.superAdminEmail.slice(0, 160),
      target_user_id: entry.targetUserId.slice(0, 128),
      target_user_role: entry.targetUserRole.slice(0, 64),
      school_id: entry.schoolId.slice(0, 64),
      action: entry.action.slice(0, 100),
      details: entry.details ?? {},
      ip_address: entry.ipAddress ? entry.ipAddress.slice(0, 64) : null,
    });
    if (error && !isMissingTableError(error)) {
      console.error('[impersonation] audit insert error:', error.message);
    }
  } catch (err) {
    console.error('[impersonation] audit exception:', err instanceof Error ? err.message : err);
  }
}
