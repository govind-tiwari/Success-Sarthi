import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { isSuperAdminRole } from '@/lib/auth/permissions';
import {
  getServerSupabaseForUat,
  isSuperAdminEmail,
  recordAccountAudit,
  requireSuperAdmin,
} from '@/lib/server/auth';
import {
  IMPERSONATION_COOKIE,
  MAX_IMPERSONATION_TTL_MS,
  extractClientIp,
  readImpersonationTokenFromRequest,
  recordImpersonationAudit,
  resolveActiveImpersonation,
  signImpersonationToken,
  verifyImpersonationToken,
} from '@/lib/server/impersonation';
import type {
  ImpersonationAuditRecord,
  ImpersonationSessionRecord,
  StudentRecord,
} from '@/types/erp';

function mapSession(row: Record<string, unknown>): ImpersonationSessionRecord {
  return {
    id: String(row.id),
    superAdminUid: String(row.super_admin_uid),
    superAdminEmail: String(row.super_admin_email || ''),
    targetUserId: String(row.target_user_id),
    targetUserEmail: (row.target_user_email as string | null) ?? null,
    targetUserName: String(row.target_user_name || row.target_user_id),
    targetUserRole: String(row.target_user_role || ''),
    targetUserType: row.target_user_type === 'student' ? 'student' : 'staff',
    schoolId: String(row.school_id || ''),
    reason: String(row.reason || ''),
    status: (row.status as ImpersonationSessionRecord['status']) || 'active',
    startedAt: String(row.started_at || row.created_at || ''),
    expiresAt: String(row.expires_at || ''),
    endedAt: (row.ended_at as string | null) ?? null,
    durationSeconds:
      typeof row.duration_seconds === 'number' ? row.duration_seconds : null,
  };
}

function mapAudit(row: Record<string, unknown>): ImpersonationAuditRecord {
  return {
    id: String(row.id),
    sessionId: String(row.session_id || ''),
    superAdminUid: String(row.super_admin_uid || ''),
    superAdminEmail: String(row.super_admin_email || ''),
    targetUserId: String(row.target_user_id || ''),
    targetUserRole: String(row.target_user_role || ''),
    schoolId: String(row.school_id || ''),
    action: String(row.action || ''),
    details: (row.details as Record<string, unknown>) ?? {},
    ipAddress: (row.ip_address as string | null) ?? null,
    createdAt: String(row.created_at || ''),
  };
}

function setImpersonationCookie(res: NextResponse, token: string): void {
  res.cookies.set(IMPERSONATION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production',
    maxAge: Math.floor(MAX_IMPERSONATION_TTL_MS / 1000),
  });
}

function clearImpersonationCookie(res: NextResponse): void {
  res.cookies.set(IMPERSONATION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 0,
  });
}

export async function GET(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireSuperAdmin(supabase, request);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const activeSession = await resolveActiveImpersonation(
    supabase,
    request,
    authCheck.user
  );

  const [sessionsRes, auditsRes, staffTargetsRes, studentTargetsRes] =
    await Promise.all([
      supabase
        .from('impersonation_sessions')
        .select('*')
        .order('started_at', { ascending: false })
        .limit(50),
      supabase
        .from('impersonation_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('user_profiles')
        .select('user_id, school_id, email, display_name, role, approval_status')
        .neq('role', 'super_admin')
        .order('last_login_at', { ascending: false })
        .limit(300),
      supabase
        .from('erp_records')
        .select('school_id, id, data')
        .eq('collection', 'students')
        .limit(300),
    ]);

  const staffTargets = (staffTargetsRes.data ?? [])
    .filter((u) => !isSuperAdminRole(u.role as string | null))
    .map((u) => ({
      targetUserId: String(u.user_id),
      targetUserType: 'staff' as const,
      schoolId: String(u.school_id),
      name: String(u.display_name || u.email || u.user_id),
      email: (u.email as string | null) ?? null,
      role: String(u.role || 'visitor'),
      approvalStatus: String(u.approval_status || 'pending_review'),
    }));

  const studentTargets = (studentTargetsRes.data ?? []).map((row) => {
    const s = (row.data as Partial<StudentRecord> | null) ?? {};
    return {
      targetUserId: String(s.id || row.id),
      targetUserType: 'student' as const,
      schoolId: String(row.school_id),
      name: String(s.name || 'Student'),
      loginId: String(s.loginId || s.id || row.id),
      className: String(s.className || ''),
      section: String(s.section || ''),
      role: 'student',
      status: String(s.status || 'active'),
    };
  });

  return NextResponse.json({
    activeSession,
    sessions: (sessionsRes.data ?? []).map((r) =>
      mapSession(r as Record<string, unknown>)
    ),
    auditLogs: (auditsRes.data ?? []).map((r) =>
      mapAudit(r as Record<string, unknown>)
    ),
    targets: {
      staff: staffTargets,
      students: studentTargets,
    },
    warnings: [
      sessionsRes.error?.message,
      auditsRes.error?.message,
      staffTargetsRes.error?.message,
      studentTargetsRes.error?.message,
    ].filter(Boolean),
  });
}

export async function POST(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireSuperAdmin(supabase, request);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const realSuperAdmin = authCheck.user;
  const ipAddress = extractClientIp(request);

  const body = (await request.json().catch(() => null)) as {
    action?: 'start' | 'exit' | 'revoke';
    targetUserId?: string;
    targetUserType?: 'staff' | 'student';
    schoolId?: string;
    reason?: string;
    sessionId?: string;
  } | null;

  const action = body?.action;
  if (action !== 'start' && action !== 'exit' && action !== 'revoke') {
    return NextResponse.json(
      { error: 'action must be one of: start, exit, revoke.' },
      { status: 400 }
    );
  }

  if (action === 'start') {
    const targetUserIdInput = String(body?.targetUserId || '').trim();
    const targetUserType = body?.targetUserType;
    const schoolId = String(body?.schoolId || '').trim().slice(0, 64);
    const reason = String(body?.reason || '').trim().slice(0, 300);

    if (
      !targetUserIdInput ||
      (targetUserType !== 'staff' && targetUserType !== 'student') ||
      !schoolId
    ) {
      return NextResponse.json(
        {
          error:
            'targetUserId, targetUserType ("staff" | "student"), and schoolId are required.',
        },
        { status: 400 }
      );
    }

    if (reason.length < 5) {
      return NextResponse.json(
        { error: 'Impersonation reason must be at least 5 characters.' },
        { status: 400 }
      );
    }

    let resolvedTargetUserId = targetUserIdInput;
    let targetUserName = targetUserIdInput;
    let targetUserEmail: string | null = null;
    let targetUserRole = '';

    if (targetUserType === 'staff') {
      const { data: targetProfile, error: profileErr } = await supabase
        .from('user_profiles')
        .select(
          'user_id, email, display_name, role, approval_status, email_verified'
        )
        .eq('school_id', schoolId)
        .eq('user_id', targetUserIdInput)
        .maybeSingle();

      if (profileErr) {
        return NextResponse.json({ error: profileErr.message }, { status: 500 });
      }
      if (!targetProfile) {
        return NextResponse.json(
          { error: 'Target user not found in this school.' },
          { status: 404 }
        );
      }

      if (
        isSuperAdminRole(targetProfile.role as string | null) ||
        isSuperAdminEmail(
          targetProfile.email as string | null,
          Boolean(targetProfile.email_verified)
        )
      ) {
        return NextResponse.json(
          { error: 'Impersonating a Super Admin account is strictly forbidden.' },
          { status: 403 }
        );
      }

      resolvedTargetUserId = String(targetProfile.user_id);
      targetUserName = String(
        targetProfile.display_name || targetProfile.email || resolvedTargetUserId
      );
      targetUserEmail = (targetProfile.email as string | null) ?? null;
      targetUserRole = String(targetProfile.role || 'visitor');
    } else {
      // Student target in erp_records
      const { data: studentRows, error: studentErr } = await supabase
        .from('erp_records')
        .select('id, data')
        .eq('school_id', schoolId)
        .eq('collection', 'students');

      if (studentErr) {
        return NextResponse.json({ error: studentErr.message }, { status: 500 });
      }

      const matched = (studentRows ?? []).find((row) => {
        const s = (row.data as Partial<StudentRecord> | null) ?? {};
        return (
          String(row.id) === targetUserIdInput ||
          String(s.id || '') === targetUserIdInput ||
          String(s.loginId || '').toUpperCase() ===
            targetUserIdInput.toUpperCase()
        );
      });

      if (!matched) {
        return NextResponse.json(
          { error: 'Target student not found in this school.' },
          { status: 404 }
        );
      }

      const stuData = (matched.data as Partial<StudentRecord> | null) ?? {};
      resolvedTargetUserId = String(stuData.id || matched.id);
      targetUserName = String(stuData.name || resolvedTargetUserId);
      targetUserEmail = stuData.loginId ? String(stuData.loginId) : null;
      targetUserRole = 'student';
    }

    const sessionId = `imp_${crypto.randomBytes(10).toString('hex')}`;
    const startedAt = new Date();
    const expiresAt = new Date(startedAt.getTime() + MAX_IMPERSONATION_TTL_MS);
    const superAdminEmail = realSuperAdmin.email || '';

    const { data: insertedSession, error: insertErr } = await supabase
      .from('impersonation_sessions')
      .insert({
        id: sessionId,
        super_admin_uid: realSuperAdmin.internalUserId,
        super_admin_email: superAdminEmail,
        target_user_id: resolvedTargetUserId,
        target_user_email: targetUserEmail,
        target_user_name: targetUserName,
        target_user_role: targetUserRole,
        target_user_type: targetUserType,
        school_id: schoolId,
        reason,
        status: 'active',
        started_at: startedAt.toISOString(),
        expires_at: expiresAt.toISOString(),
      })
      .select('*')
      .single();

    if (insertErr) {
      return NextResponse.json({ error: insertErr.message }, { status: 500 });
    }

    await Promise.all([
      recordImpersonationAudit(supabase, {
        sessionId,
        superAdminUid: realSuperAdmin.internalUserId,
        superAdminEmail,
        targetUserId: resolvedTargetUserId,
        targetUserRole,
        schoolId,
        action: 'impersonation_started',
        details: {
          targetUserType,
          targetUserName,
          reason,
          expiresAt: expiresAt.toISOString(),
        },
        ipAddress,
      }),
      recordAccountAudit(supabase, {
        schoolId,
        actorUid: realSuperAdmin.internalUserId,
        actorEmail: superAdminEmail || null,
        targetUid: resolvedTargetUserId,
        targetEmail: targetUserEmail,
        action: 'admin_action',
        newValue: {
          event: 'impersonation_started',
          sessionId,
          targetUserType,
          targetUserRole,
          reason,
        },
      }),
    ]);

    const impersonationToken = signImpersonationToken({
      sessionId,
      superAdminUid: realSuperAdmin.internalUserId,
      superAdminEmail,
      targetUserId: resolvedTargetUserId,
      targetUserEmail,
      targetUserName,
      targetUserRole,
      targetUserType,
      schoolId,
      reason,
      exp: expiresAt.getTime(),
    });

    const response = NextResponse.json({
      ok: true,
      session: mapSession(insertedSession as Record<string, unknown>),
      impersonationToken,
    });
    setImpersonationCookie(response, impersonationToken);
    return response;
  }

  // action === 'exit' | 'revoke'
  let sessionId = String(body?.sessionId || '').trim();
  if (!sessionId) {
    const rawToken = readImpersonationTokenFromRequest(request);
    const verifiedToken = verifyImpersonationToken(rawToken);
    if (verifiedToken && verifiedToken.superAdminUid === realSuperAdmin.internalUserId) {
      sessionId = verifiedToken.sessionId;
    }
  }

  if (!sessionId) {
    const response = NextResponse.json({
      ok: true,
      status: action === 'revoke' ? 'revoked' : 'ended',
      sessionId: null,
      durationSeconds: 0,
    });
    clearImpersonationCookie(response);
    return response;
  }

  const { data: existingRow, error: fetchErr } = await supabase
    .from('impersonation_sessions')
    .select('*')
    .eq('id', sessionId)
    .maybeSingle();

  if (fetchErr) {
    return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  }
  if (!existingRow) {
    const response = NextResponse.json(
      { error: 'Impersonation session not found.' },
      { status: 404 }
    );
    clearImpersonationCookie(response);
    return response;
  }

  const nextStatus = action === 'revoke' ? 'revoked' : 'ended';
  const endedAt = new Date();
  const startedMs = new Date(String(existingRow.started_at)).getTime();
  const durationSeconds = Number.isFinite(startedMs)
    ? Math.max(0, Math.round((endedAt.getTime() - startedMs) / 1000))
    : 0;

  let updatedSession = existingRow as Record<string, unknown>;
  if (existingRow.status === 'active') {
    const { data: updatedRow, error: updErr } = await supabase
      .from('impersonation_sessions')
      .update({
        status: nextStatus,
        ended_at: endedAt.toISOString(),
        duration_seconds: durationSeconds,
      })
      .eq('id', sessionId)
      .select('*')
      .single();

    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 500 });
    }
    updatedSession = updatedRow as Record<string, unknown>;

    await Promise.all([
      recordImpersonationAudit(supabase, {
        sessionId,
        superAdminUid: realSuperAdmin.internalUserId,
        superAdminEmail: realSuperAdmin.email || '',
        targetUserId: String(existingRow.target_user_id),
        targetUserRole: String(existingRow.target_user_role),
        schoolId: String(existingRow.school_id),
        action:
          action === 'revoke' ? 'impersonation_revoked' : 'impersonation_ended',
        details: {
          durationSeconds,
          previousStatus: existingRow.status,
        },
        ipAddress,
      }),
      recordAccountAudit(supabase, {
        schoolId: String(existingRow.school_id),
        actorUid: realSuperAdmin.internalUserId,
        actorEmail: realSuperAdmin.email,
        targetUid: String(existingRow.target_user_id),
        targetEmail: (existingRow.target_user_email as string | null) ?? null,
        action: 'admin_action',
        newValue: {
          event:
            action === 'revoke' ? 'impersonation_revoked' : 'impersonation_ended',
          sessionId,
          durationSeconds,
        },
      }),
    ]);
  }

  const response = NextResponse.json({
    ok: true,
    status: String(updatedSession.status || nextStatus),
    sessionId,
    durationSeconds:
      typeof updatedSession.duration_seconds === 'number'
        ? updatedSession.duration_seconds
        : durationSeconds,
    session: mapSession(updatedSession),
  });
  clearImpersonationCookie(response);
  return response;
}
