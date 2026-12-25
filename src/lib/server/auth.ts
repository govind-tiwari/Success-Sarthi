import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import firebaseConfig from '../../../firebase-applet-config.json';
import { resolveAppEnvironment } from '@/lib/config/environment';
import type { ApprovalStatus, UserRole } from '@/types/erp';
import {
  DEFAULT_ADMIN_EMAIL,
  getAdminNotificationPolicy,
  getAuthorizedAdminEmail,
  getNewStaffInitialApprovalStatus,
  isProtectedAdminEmail,
  resolveServerRole,
} from './policy';

export {
  DEFAULT_ADMIN_EMAIL,
  getAdminNotificationPolicy,
  getAuthorizedAdminEmail,
  getNewStaffInitialApprovalStatus,
  isProtectedAdminEmail,
  resolveServerRole,
};

export interface VerifiedIdentity {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  provider: 'firebase';
}

export interface AuthorizedUserContext extends VerifiedIdentity {
  internalUserId: string;
  role: UserRole;
  approvalStatus: ApprovalStatus;
  isProtectedAdmin: boolean;
}

export function getServerSupabaseForUat(): {
  supabase?: SupabaseClient;
  errorResponse?: NextResponse;
} {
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
  return {
    supabase: createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  };
}

export async function verifyFirebaseBearerToken(request: Request): Promise<VerifiedIdentity | null> {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || !firebaseConfig?.apiKey) return null;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        cache: 'no-store',
      }
    );
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      users?: { localId?: string; email?: string; displayName?: string; emailVerified?: boolean }[];
    } | null;
    const u = data?.users?.[0];
    if (!u?.localId) return null;
    return {
      uid: u.localId,
      email: u.email ?? null,
      displayName: u.displayName ?? null,
      emailVerified: Boolean(u.emailVerified),
      provider: 'firebase',
    };
  } catch {
    return null;
  }
}

export async function resolveAuthorizedUser(
  supabase: SupabaseClient,
  identity: VerifiedIdentity,
  schoolId: string
): Promise<AuthorizedUserContext> {
  // 1. Check linked auth identity first (single internal user identity across login methods)
  let internalUserId = identity.uid;
  const identityRes = await supabase
    .from('user_auth_identities')
    .select('user_id')
    .eq('school_id', schoolId)
    .eq('provider', identity.provider)
    .eq('provider_subject', identity.uid)
    .maybeSingle();

  if (!identityRes.error && identityRes.data?.user_id) {
    internalUserId = String(identityRes.data.user_id);
  }

  // 2. Load authoritative profile from DB
  const profileRes = await supabase
    .from('user_profiles')
    .select('user_id, role, approval_status, is_protected_admin')
    .eq('school_id', schoolId)
    .eq('user_id', internalUserId)
    .maybeSingle();

  const existing = !profileRes.error ? profileRes.data : null;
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
  const user = await resolveAuthorizedUser(supabase, verified, schoolId);
  if (user.approvalStatus === 'suspended') {
    return {
      errorResponse: NextResponse.json(
        { error: 'Your account is suspended. Contact the school administrator.' },
        { status: 403 }
      ),
    };
  }
  if (!user.isProtectedAdmin && user.approvalStatus === 'pending_review') {
    return {
      errorResponse: NextResponse.json(
        { error: 'Your account is awaiting Owner/Admin role assignment.' },
        { status: 403 }
      ),
    };
  }
  return { user };
}

export async function requireAdmin(
  supabase: SupabaseClient,
  request: Request,
  schoolId: string
): Promise<{ user?: AuthorizedUserContext; errorResponse?: NextResponse }> {
  const res = await requireStaffOrAdmin(supabase, request, schoolId);
  if (res.errorResponse || !res.user) return res;
  if (res.user.role !== 'owner' && res.user.role !== 'admin') {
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
  if (res.user.role !== 'owner' && res.user.role !== 'admin' && res.user.role !== 'executive') {
    return {
      errorResponse: NextResponse.json(
        { error: 'Owner or Executive privileges required.' },
        { status: 403 }
      ),
    };
  }
  return { user: res.user };
}
