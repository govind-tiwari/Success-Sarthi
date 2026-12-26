import { NextResponse } from 'next/server';
import { getServerSupabaseForUat, recordAccountAudit } from '@/lib/server/auth';
import {
  STUDENT_SESSION_COOKIE,
  ensureStudentCredentialInSupabase,
  signStudentSessionToken,
  verifyStudentPassword,
} from '@/lib/server/studentAuth';
import type { StudentRecord } from '@/types/erp';

export async function POST(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    loginId?: string;
    password?: string;
  } | null;

  const schoolId = String(body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);
  const loginId = String(body?.loginId || '').trim();
  const password = String(body?.password || '');

  if (!loginId || !password) {
    return NextResponse.json({ error: 'Student ID and password are required.' }, { status: 400 });
  }

  // Locate student record in erp_records by loginId (case-insensitive)
  const { data: studentRows } = await supabase
    .from('erp_records')
    .select('id, data')
    .eq('school_id', schoolId)
    .eq('collection', 'students');

  const matchedRow = (studentRows ?? []).find((r) => {
    const d = r.data as Partial<StudentRecord> | null;
    return String(d?.loginId || '').trim().toUpperCase() === loginId.toUpperCase();
  });

  if (!matchedRow) {
    return NextResponse.json({ error: 'Invalid Student ID or password.' }, { status: 401 });
  }

  const student = matchedRow.data as StudentRecord;
  const studentId = String(matchedRow.id);

  // Check credential row; auto-initialize default password if this student predates migration 0005
  let { data: cred } = await supabase
    .from('student_credentials')
    .select('*')
    .eq('school_id', schoolId)
    .eq('student_id', studentId)
    .maybeSingle();

  if (!cred) {
    await ensureStudentCredentialInSupabase(supabase, schoolId, studentId, student.loginId);
    const reloaded = await supabase
      .from('student_credentials')
      .select('*')
      .eq('school_id', schoolId)
      .eq('student_id', studentId)
      .maybeSingle();
    cred = reloaded.data;
  }

  if (!cred || !verifyStudentPassword(password, String(cred.password_hash))) {
    return NextResponse.json({ error: 'Invalid Student ID or password.' }, { status: 401 });
  }

  const mustChangePassword = Boolean(cred.must_change_password);
  const now = new Date().toISOString();

  await supabase
    .from('student_credentials')
    .update({ last_login_at: now })
    .eq('school_id', schoolId)
    .eq('student_id', studentId)
    .then(() => {});

  await recordAccountAudit(supabase, {
    schoolId,
    actorUid: studentId,
    actorEmail: student.loginId,
    targetUid: studentId,
    targetEmail: student.loginId,
    action: 'login_succeeded',
    newValue: { authMethod: 'student_id', mustChangePassword },
  });

  const token = signStudentSessionToken({
    schoolId,
    studentId,
    loginId: student.loginId,
    mustChangePassword,
  });

  const res = NextResponse.json({
    ok: true,
    token,
    mustChangePassword,
    student: {
      id: student.id,
      loginId: student.loginId,
      name: student.name,
      className: student.className,
      section: student.section,
    },
  });

  res.cookies.set(STUDENT_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });

  return res;
}
