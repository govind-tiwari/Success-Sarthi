import { NextResponse } from 'next/server';
import {
  getServerSupabaseForUat,
  isProtectedAdminEmail,
  recordAccountAudit,
  requireAdmin,
  requireOwnerOrExecutive,
} from '@/lib/server/auth';
import { ASSIGNABLE_ROLES, isOwnerRole, isSuperAdminRole } from '@/lib/auth/permissions';
import { notifyUserRoleOrStatusChanged } from '@/lib/server/notificationTriggers';
import type { ApprovalStatus } from '@/types/erp';

const ALLOWED_ROLE_VALUES = new Set<string>([...ASSIGNABLE_ROLES, 'admin']);
const VALID_APPROVAL_STATUSES = new Set<ApprovalStatus>(['pending_review', 'approved', 'suspended']);

export async function GET(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const { searchParams } = new URL(request.url);
  const schoolId = String(searchParams.get('schoolId') || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);

  const authCheck = await requireOwnerOrExecutive(supabase, request, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const callerIsSuperAdmin = isSuperAdminRole(authCheck.user.role);

  const [usersRes, auditRes, notifRes] = await Promise.all([
    supabase
      .from('user_profiles')
      .select('user_id, school_id, email, display_name, email_verified, role, approval_status, is_protected_admin, auth_provider, auth_methods, login_count, first_login_at, last_login_at')
      .eq('school_id', schoolId)
      .order('last_login_at', { ascending: false })
      .limit(200),
    supabase
      .from('account_audit_logs')
      .select('id, actor_uid, actor_email, target_uid, target_email, action, previous_value, new_value, created_at')
      .eq('school_id', schoolId)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('notification_outbox')
      .select('id, school_id, channel, event_type, recipient, subject, status, attempts, last_error, created_at, sent_at')
      .eq('school_id', schoolId)
      .order('created_at', { ascending: false })
      .limit(100),
  ]);

  const users = (usersRes.data ?? [])
    // Ordinary school Owners/Executives must never view Platform Super Admin rows
    .filter((u) => callerIsSuperAdmin || !isSuperAdminRole(u.role as string | null))
    .map((u) => ({
    id: String(u.user_id),
    schoolId: String(u.school_id),
    email: (u.email as string | null) ?? null,
    displayName: String(u.display_name || u.email || 'User'),
    emailVerified: Boolean(u.email_verified),
    role: String(u.role || 'staff'),
    approvalStatus: String(u.approval_status || 'approved'),
    isProtectedAdmin: Boolean(u.is_protected_admin),
    authProvider: String(u.auth_provider || 'firebase'),
    authMethods: Array.isArray(u.auth_methods) ? u.auth_methods : [String(u.auth_provider || 'firebase')],
    loginCount: Number(u.login_count ?? 1),
    firstLoginAt: String(u.first_login_at || u.last_login_at || ''),
    lastLoginAt: String(u.last_login_at || ''),
  }));

  const accountAudit = (auditRes.data ?? []).map((a) => ({
    id: String(a.id),
    actorUid: String(a.actor_uid),
    actorEmail: (a.actor_email as string | null) ?? null,
    targetUid: String(a.target_uid),
    targetEmail: (a.target_email as string | null) ?? null,
    action: String(a.action),
    previousValue: (a.previous_value as Record<string, unknown>) ?? {},
    newValue: (a.new_value as Record<string, unknown>) ?? {},
    createdAt: String(a.created_at),
  }));

  const notifications = (notifRes.data ?? []).map((n) => ({
    id: String(n.id),
    schoolId: String(n.school_id),
    channel: String(n.channel),
    eventType: String(n.event_type),
    recipient: String(n.recipient),
    subject: String(n.subject),
    status: String(n.status),
    attempts: Number(n.attempts ?? 0),
    lastError: (n.last_error as string | null) ?? null,
    createdAt: String(n.created_at),
    sentAt: (n.sent_at as string | null) ?? null,
  }));

  return NextResponse.json({
    users,
    accountAudit,
    notifications,
    warnings: [
      usersRes.error?.message,
      auditRes.error?.message,
      notifRes.error?.message,
    ].filter(Boolean),
  });
}

export async function PATCH(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    targetUserId?: string;
    role?: string;
    approvalStatus?: ApprovalStatus;
  } | null;

  const schoolId = String(body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);

  const authCheck = await requireAdmin(supabase, request, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const targetUserId = String(body?.targetUserId || '').trim();
  if (!targetUserId) {
    return NextResponse.json({ error: 'targetUserId is required.' }, { status: 400 });
  }

  if (body?.role !== undefined && !ALLOWED_ROLE_VALUES.has(body.role)) {
    return NextResponse.json(
      { error: 'Role must be one of: owner, executive, staff, teacher, parent.' },
      { status: 400 }
    );
  }
  if (
    body?.role !== undefined &&
    isOwnerRole(body.role) &&
    !authCheck.user.isProtectedAdmin &&
    !isOwnerRole(authCheck.user.role)
  ) {
    return NextResponse.json(
      { error: 'Only an Owner can assign the owner/admin role.' },
      { status: 403 }
    );
  }
  if (body?.approvalStatus !== undefined && !VALID_APPROVAL_STATUSES.has(body.approvalStatus)) {
    return NextResponse.json({ error: 'Invalid approvalStatus.' }, { status: 400 });
  }

  const { data: target, error: fetchErr } = await supabase
    .from('user_profiles')
    .select('user_id, email, role, approval_status, is_protected_admin, email_verified')
    .eq('school_id', schoolId)
    .eq('user_id', targetUserId)
    .maybeSingle();

  if (fetchErr || !target) {
    return NextResponse.json({ error: 'User profile not found.' }, { status: 404 });
  }

  if (isSuperAdminRole(target.role as string | null)) {
    return NextResponse.json(
      { error: 'Platform Super Admin accounts cannot be modified, demoted, or suspended via school user management.' },
      { status: 403 }
    );
  }

  const targetIsProtected =
    Boolean(target.is_protected_admin) ||
    isProtectedAdminEmail(target.email as string | null, Boolean(target.email_verified));

  if (targetIsProtected) {
    if (body?.role && !isOwnerRole(body.role)) {
      return NextResponse.json(
        { error: 'The authorized primary Owner/Admin account is protected and cannot be demoted.' },
        { status: 403 }
      );
    }
    if (body?.approvalStatus && body.approvalStatus !== 'approved') {
      return NextResponse.json(
        { error: 'The authorized primary Owner/Admin account is protected and cannot be suspended.' },
        { status: 403 }
      );
    }
  }

  const nextRole = body?.role ?? String(target.role);
  const nextStatus =
    body?.approvalStatus ?? (body?.role && target.approval_status === 'pending_review' ? 'approved' : String(target.approval_status || 'pending_review'));

  const { data: updated, error: updErr } = await supabase
    .from('user_profiles')
    .update({
      role: nextRole,
      approval_status: nextStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('school_id', schoolId)
    .eq('user_id', targetUserId)
    .eq('role', target.role)
    .eq('approval_status', target.approval_status)
    .select('*')
    .maybeSingle();

  if (updErr) {
    return NextResponse.json({ error: updErr.message }, { status: 500 });
  }
  if (!updated) {
    return NextResponse.json(
      { error: 'Conflict: user role or status was modified by another admin. Please refresh and try again.' },
      { status: 409 }
    );
  }

  // Keep denormalized erp_records users snapshot in sync
  const { error: erpUserErr } = await supabase.from('erp_records').upsert(
    {
      school_id: schoolId,
      collection: 'users',
      id: targetUserId,
      data: {
        id: targetUserId,
        schoolId,
        email: (updated.email as string | null) ?? null,
        displayName: String(updated.display_name || updated.email || 'User'),
        emailVerified: Boolean(updated.email_verified),
        role: nextRole,
        approvalStatus: nextStatus,
        isProtectedAdmin: Boolean(updated.is_protected_admin),
      },
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'school_id,collection,id' }
  );
  if (erpUserErr) {
    return NextResponse.json({ error: erpUserErr.message }, { status: 500 });
  }

  if (nextRole !== target.role) {
    await recordAccountAudit(supabase, {
      schoolId,
      actorUid: authCheck.user.internalUserId,
      actorEmail: authCheck.user.email,
      targetUid: targetUserId,
      targetEmail: target.email as string | null,
      action: 'role_changed',
      previousValue: { role: target.role },
      newValue: { role: nextRole },
    });
  }
  if (nextStatus !== target.approval_status) {
    await recordAccountAudit(supabase, {
      schoolId,
      actorUid: authCheck.user.internalUserId,
      actorEmail: authCheck.user.email,
      targetUid: targetUserId,
      targetEmail: target.email as string | null,
      action: 'access_status_changed',
      previousValue: { approvalStatus: target.approval_status },
      newValue: { approvalStatus: nextStatus },
    });
  }

  if (nextRole !== target.role || nextStatus !== target.approval_status) {
    await notifyUserRoleOrStatusChanged(supabase, {
      schoolId,
      actorId: authCheck.user.internalUserId,
      actorName: authCheck.user.displayName || authCheck.user.email || 'Owner',
      targetUserId,
      targetEmail: (target.email as string | null) ?? null,
      previousRole: String(target.role),
      nextRole,
      previousStatus: String(target.approval_status),
      nextStatus,
    }).catch(() => {});
  }

  return NextResponse.json({ ok: true, user: updated });
}
