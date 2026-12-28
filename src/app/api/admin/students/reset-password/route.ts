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
  const loginId = String(body?.loginId || '').trim();
  if (!studentId || !loginId) {
    return NextResponse.json({ error: 'studentId and loginId are required.' }, { status: 400 });
  }

  const { error } = await supabase.from('student_credentials').upsert(
    {
      school_id: schoolId,
      student_id: studentId,
      login_id: loginId,
      password_hash: hashStudentPassword(DEFAULT_STUDENT_PASSWORD),
      must_change_password: true,
      password_changed_at: null,
    },
    { onConflict: 'school_id,student_id' }
  );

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
