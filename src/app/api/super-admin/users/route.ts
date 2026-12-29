import { NextResponse } from 'next/server';
import { ASSIGNABLE_ROLES, isSuperAdminRole } from '@/lib/auth/permissions';
import {
  getServerSupabaseForUat,
  recordAccountAudit,
  requireSuperAdmin,
} from '@/lib/server/auth';
import { notifyUserRoleOrStatusChanged } from '@/lib/server/notificationTriggers';
import type { ApprovalStatus, StudentRecord } from '@/types/erp';

const ALLOWED_SCHOOL_ROLES = new Set<string>(ASSIGNABLE_ROLES);
const VALID_APPROVAL_STATUSES = new Set<ApprovalStatus>([
  'pending_review',
  'approved',
  'suspended',
]);

function sanitizeSearchTerm(raw: string | null): string {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9 .@_:/-]/g, '')
    .trim()
    .slice(0, 80);
}

function parsePagination(searchParams: URLSearchParams) {
  const rawLimit = Number(searchParams.get('limit') ?? '25');
  const rawOffset = Number(searchParams.get('offset') ?? '0');
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.floor(rawLimit), 100)) : 25;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;
  return { limit, offset };
}

export async function GET(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireSuperAdmin(supabase, request);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const { searchParams } = new URL(request.url);
  const { limit, offset } = parsePagination(searchParams);
  const safeQ = sanitizeSearchTerm(searchParams.get('q'));
  const roleFilter = String(searchParams.get('role') || '').trim().toLowerCase();
  const schoolFilter = String(searchParams.get('schoolId') || '').trim();
  const statusFilter = String(searchParams.get('status') || '').trim().toLowerCase();
  const includeStudents = searchParams.get('includeStudents') !== 'false';

  const shouldLoadUsers = roleFilter !== 'student';
  const shouldLoadStudents =
    includeStudents && (!roleFilter || roleFilter === 'student' || roleFilter === 'parent');

  // Fetch limit + 1 rows to compute hasMore without expensive count: 'exact'
  let profilesQuery = shouldLoadUsers
    ? supabase
        .from('user_profiles')
        .select(
          'user_id, school_id, email, display_name, email_verified, role, approval_status, is_protected_admin, auth_provider, auth_methods, login_count, first_login_at, last_login_at'
        )
        .order('last_login_at', { ascending: false })
        .range(offset, offset + limit)
    : null;

  if (profilesQuery) {
    if (schoolFilter) profilesQuery = profilesQuery.eq('school_id', schoolFilter);
    if (roleFilter) profilesQuery = profilesQuery.eq('role', roleFilter);
    if (statusFilter) profilesQuery = profilesQuery.eq('approval_status', statusFilter);
    if (safeQ) {
      profilesQuery = profilesQuery.or(
        [
          `display_name.ilike.%${safeQ}%`,
          `email.ilike.%${safeQ}%`,
          `user_id.ilike.%${safeQ}%`,
          `school_id.ilike.%${safeQ}%`,
        ].join(',')
      );
    }
  }

  let studentsQuery = shouldLoadStudents
    ? supabase
        .from('erp_records')
        .select('school_id, id, data, updated_at')
        .eq('collection', 'students')
        .order('updated_at', { ascending: false })
        .range(offset, offset + limit)
    : null;

  if (studentsQuery) {
    if (schoolFilter) studentsQuery = studentsQuery.eq('school_id', schoolFilter);
    if (safeQ) {
      studentsQuery = studentsQuery.or(
        [
          `id.ilike.%${safeQ}%`,
          `school_id.ilike.%${safeQ}%`,
          `data->>name.ilike.%${safeQ}%`,
          `data->>loginId.ilike.%${safeQ}%`,
          `data->>rollNo.ilike.%${safeQ}%`,
          `data->>guardianName.ilike.%${safeQ}%`,
          `data->>guardianPhone.ilike.%${safeQ}%`,
        ].join(',')
      );
    }
  }

  const [profilesRes, studentsRes] = await Promise.all([
    profilesQuery ?? Promise.resolve({ data: [], error: null }),
    studentsQuery ?? Promise.resolve({ data: [], error: null }),
  ]);

  const rawProfiles = profilesRes.data ?? [];
  const rawStudents = studentsRes.data ?? [];
  const usersHasMore = rawProfiles.length > limit;
  const studentsHasMore = rawStudents.length > limit;
  const hasMore = usersHasMore || studentsHasMore;
  const nextOffset = hasMore ? offset + limit : null;

  const users = (usersHasMore ? rawProfiles.slice(0, limit) : rawProfiles).map((u) => ({
    id: String(u.user_id),
    schoolId: String(u.school_id),
    email: (u.email as string | null) ?? null,
    displayName: String(u.display_name || u.email || 'User'),
    emailVerified: Boolean(u.email_verified),
    role: String(u.role || 'visitor'),
    approvalStatus: String(u.approval_status || 'pending_review'),
    isProtectedAdmin: Boolean(u.is_protected_admin),
    isSuperAdmin: isSuperAdminRole(u.role as string | null),
    authProvider: String(u.auth_provider || 'firebase'),
    authMethods: Array.isArray(u.auth_methods)
      ? u.auth_methods
      : [String(u.auth_provider || 'firebase')],
    loginCount: Number(u.login_count ?? 1),
    firstLoginAt: String(u.first_login_at || u.last_login_at || ''),
    lastLoginAt: String(u.last_login_at || ''),
  }));

  const students = (studentsHasMore ? rawStudents.slice(0, limit) : rawStudents).map((row) => {
    const s = (row.data as Partial<StudentRecord> | null) ?? {};
    return {
      id: String(s.id || row.id),
      schoolId: String(row.school_id),
      loginId: String(s.loginId || s.id || row.id),
      name: String(s.name || 'Student'),
      className: String(s.className || ''),
      section: String(s.section || ''),
      rollNo: String(s.rollNo || ''),
      guardianName: String(s.guardianName || ''),
      guardianPhone: String(s.guardianPhone || ''),
      status: String(s.status || 'active'),
      updatedAt: row.updated_at ? String(row.updated_at) : null,
    };
  });

  return NextResponse.json({
    users,
    students,
    totalUsers: users.length,
    totalStudents: students.length,
    page: { limit, offset, hasMore, nextOffset },
    warnings: [profilesRes.error?.message, studentsRes.error?.message].filter(Boolean),
  });
}

export async function PATCH(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireSuperAdmin(supabase, request);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    targetUserId?: string;
    role?: string;
    approvalStatus?: ApprovalStatus;
    reason?: string;
  } | null;

  const schoolId = String(body?.schoolId || '').trim().slice(0, 64);
  const targetUserId = String(body?.targetUserId || '').trim();

  if (!schoolId || !targetUserId) {
    return NextResponse.json(
      { error: 'schoolId and targetUserId are required.' },
      { status: 400 }
    );
  }

  if (body?.role !== undefined && !ALLOWED_SCHOOL_ROLES.has(body.role)) {
    return NextResponse.json(
      {
        error:
          'Role must be one of the school roles: owner, executive, staff, teacher, parent.',
      },
      { status: 400 }
    );
  }

  if (
    body?.approvalStatus !== undefined &&
    !VALID_APPROVAL_STATUSES.has(body.approvalStatus)
  ) {
    return NextResponse.json({ error: 'Invalid approvalStatus.' }, { status: 400 });
  }

  const { data: target, error: fetchErr } = await supabase
    .from('user_profiles')
    .select(
      'user_id, school_id, email, display_name, email_verified, role, approval_status, is_protected_admin'
    )
    .eq('school_id', schoolId)
    .eq('user_id', targetUserId)
    .maybeSingle();

  if (fetchErr || !target) {
    return NextResponse.json({ error: 'User profile not found.' }, { status: 404 });
  }

  if (isSuperAdminRole(target.role as string | null)) {
    return NextResponse.json(
      { error: 'Cannot demote, modify, or suspend a Platform Super Admin account.' },
      { status: 403 }
    );
  }

  const nextRole = body?.role ?? String(target.role);
  const nextStatus =
    body?.approvalStatus ??
    (body?.role && target.approval_status === 'pending_review'
      ? 'approved'
      : String(target.approval_status || 'pending_review'));

  const now = new Date().toISOString();
  const { data: updated, error: updErr } = await supabase
    .from('user_profiles')
    .update({
      role: nextRole,
      approval_status: nextStatus,
      updated_at: now,
    })
    .eq('school_id', schoolId)
    .eq('user_id', targetUserId)
    .select('*')
    .single();

  if (updErr) {
    return NextResponse.json({ error: updErr.message }, { status: 500 });
  }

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
      updated_at: now,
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
      previousValue: { role: target.role, actorRole: 'super_admin' },
      newValue: {
        role: nextRole,
        reason: body?.reason ? String(body.reason).slice(0, 200) : undefined,
      },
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
      previousValue: { approvalStatus: target.approval_status, actorRole: 'super_admin' },
      newValue: {
        approvalStatus: nextStatus,
        reason: body?.reason ? String(body.reason).slice(0, 200) : undefined,
      },
    });
  }

  if (nextRole !== target.role || nextStatus !== target.approval_status) {
    await notifyUserRoleOrStatusChanged(supabase, {
      schoolId,
      actorId: authCheck.user.internalUserId,
      actorName: authCheck.user.displayName || authCheck.user.email || 'Super Admin',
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
