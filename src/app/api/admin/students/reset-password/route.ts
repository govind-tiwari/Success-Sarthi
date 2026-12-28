import { NextResponse } from 'next/server';
import { getServerSupabaseForUat, recordAccountAudit, requireStaffOrAdmin } from '@/lib/server/auth';
import { canWriteCollection } from '@/lib/auth/permissions';
import { DEFAULT_STUDENT_PASSWORD } from '@/lib/server/policy';
import { hashStudentPassword } from '@/lib/server/studentAuth';
import { notifyStudentPasswordEvent } from '@/lib/server/notificationTriggers';

export async function POST(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    studentId?: string;
    loginId?: string;
  } | null;

  const schoolId = String(body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);
  const authCheck = await requireStaffOrAdmin(supabase, request, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  if (!canWriteCollection(authCheck.user.role, authCheck.user.approvalStatus, 'students')) {
    return NextResponse.json({ error: 'Only Owner, Executive, or Staff can reset student passwords.' }, { status: 403 });
  }

  const studentId = String(body?.studentId || '').trim();
  if (!studentId) {
    return NextResponse.json({ error: 'studentId is required.' }, { status: 400 });
  }

  // Verify student exists in erp_records for this school and derive loginId from stored record
  const { data: studentRow, error: studentFetchErr } = await supabase
    .from('erp_records')
    .select('id, data')
    .eq('school_id', schoolId)
    .eq('collection', 'students')
    .eq('id', studentId)
    .maybeSingle();

  if (studentFetchErr) {
    return NextResponse.json({ error: studentFetchErr.message }, { status: 500 });
  }
  if (!studentRow) {
    return NextResponse.json({ error: 'Student record not found for this school.' }, { status: 404 });
  }

  const storedStudent = (studentRow.data as { loginId?: string } | null) ?? {};
  const loginId = String(storedStudent.loginId || studentRow.id || '').trim();
  if (!loginId) {
    return NextResponse.json({ error: 'Student record is missing a valid loginId.' }, { status: 400 });
  }

  // Look up existing token_version so we can invalidate active sessions
  let nextTokenVersion = 2;
  const existingCredRes = await supabase
    .from('student_credentials')
    .select('token_version')
    .eq('school_id', schoolId)
    .eq('student_id', studentId)
    .maybeSingle();

  const hasTokenVersionColumn = !(
    existingCredRes.error && /column .*token_version.* does not exist/i.test(existingCredRes.error.message || '')
  );
  if (hasTokenVersionColumn && typeof existingCredRes.data?.token_version === 'number') {
    nextTokenVersion = existingCredRes.data.token_version + 1;
  }

  const baseCredPayload = {
    school_id: schoolId,
    student_id: studentId,
    login_id: loginId,
    password_hash: hashStudentPassword(DEFAULT_STUDENT_PASSWORD),
    must_change_password: true,
    password_changed_at: null,
  };

  let error: { message: string } | null = null;
  if (hasTokenVersionColumn) {
    const versionedRes = await supabase
      .from('student_credentials')
      .upsert({ ...baseCredPayload, token_version: nextTokenVersion }, { onConflict: 'school_id,student_id' });
    if (versionedRes.error && /column .*token_version.* does not exist/i.test(versionedRes.error.message || '')) {
      const fallbackRes = await supabase
        .from('student_credentials')
        .upsert(baseCredPayload, { onConflict: 'school_id,student_id' });
      error = fallbackRes.error;
    } else {
      error = versionedRes.error;
    }
  } else {
    const fallbackRes = await supabase
      .from('student_credentials')
      .upsert(baseCredPayload, { onConflict: 'school_id,student_id' });
    error = fallbackRes.error;
  }

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await recordAccountAudit(supabase, {
    schoolId,
    actorUid: authCheck.user.internalUserId,
    actorEmail: authCheck.user.email,
    targetUid: studentId,
    targetEmail: loginId,
    action: 'admin_action',
    newValue: { event: 'student_password_reset_to_default', mustChangePassword: true },
  });

  await notifyStudentPasswordEvent(supabase, {
    schoolId,
    studentId,
    loginId,
    kind: 'reset_by_admin',
    actorId: authCheck.user.internalUserId,
    actorName: authCheck.user.displayName || authCheck.user.email || 'Admin',
  }).catch(() => {});

  return NextResponse.json({ ok: true, defaultPassword: DEFAULT_STUDENT_PASSWORD, mustChangePassword: true });
}
