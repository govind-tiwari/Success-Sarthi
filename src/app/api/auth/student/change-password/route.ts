import { NextResponse } from 'next/server';
import { getServerSupabaseForUat, recordAccountAudit } from '@/lib/server/auth';
import { validateNewStudentPassword } from '@/lib/server/policy';
import {
  STUDENT_SESSION_COOKIE,
  hashStudentPassword,
  readStudentSessionFromRequest,
  signStudentSessionToken,
  verifyStudentPassword,
} from '@/lib/server/studentAuth';
import { notifyStudentPasswordEvent } from '@/lib/server/notificationTriggers';

export async function POST(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const session = readStudentSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'Student sign-in session required.' }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    currentPassword?: string;
    newPassword?: string;
  } | null;

  const currentPassword = String(body?.currentPassword || '');
  const newPassword = String(body?.newPassword || '');

  const validationError = validateNewStudentPassword(newPassword, session.loginId);
  if (validationError) {
    return NextResponse.json({ error: validationError }, { status: 400 });
  }

  const { data: cred, error: fetchErr } = await supabase
    .from('student_credentials')
    .select('*')
    .eq('school_id', session.schoolId)
    .eq('student_id', session.studentId)
    .maybeSingle();

  if (fetchErr || !cred) {
    return NextResponse.json({ error: 'Student credential record not found.' }, { status: 404 });
  }

  // Require current password verification unless user is forced to change default password
  if (!cred.must_change_password) {
    if (!currentPassword || !verifyStudentPassword(currentPassword, String(cred.password_hash))) {
      return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 403 });
    }
  }

  const now = new Date().toISOString();
  const { error: updErr } = await supabase
    .from('student_credentials')
    .update({
      password_hash: hashStudentPassword(newPassword),
      must_change_password: false,
      password_changed_at: now,
    })
    .eq('school_id', session.schoolId)
    .eq('student_id', session.studentId);

  if (updErr) {
    return NextResponse.json({ error: updErr.message }, { status: 500 });
  }

  await recordAccountAudit(supabase, {
    schoolId: session.schoolId,
    actorUid: session.studentId,
    actorEmail: session.loginId,
    targetUid: session.studentId,
    targetEmail: session.loginId,
    action: 'admin_action',
    newValue: { event: 'student_password_changed', mustChangePassword: false },
  });

  await notifyStudentPasswordEvent(supabase, {
    schoolId: session.schoolId,
    studentId: session.studentId,
    loginId: session.loginId,
    kind: 'changed_by_student',
    actorId: session.studentId,
    actorName: session.loginId,
  }).catch(() => {});

  const refreshed = signStudentSessionToken({
    schoolId: session.schoolId,
    studentId: session.studentId,
    loginId: session.loginId,
    mustChangePassword: false,
  });

  const res = NextResponse.json({
    ok: true,
    token: refreshed,
    mustChangePassword: false,
    passwordChangedAt: now,
  });
  res.cookies.set(STUDENT_SESSION_COOKIE, refreshed, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });

  return res;
}
