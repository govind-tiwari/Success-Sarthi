import { NextResponse } from 'next/server';
import { getServerSupabaseForUat, recordAccountAudit } from '@/lib/server/auth';
import {
  STUDENT_SESSION_COOKIE,
  ensureStudentCredentialInSupabase,
  signStudentSessionToken,
  verifyStudentPassword,
} from '@/lib/server/studentAuth';
import type { StudentRecord } from '@/types/erp';

const LOGIN_RATE_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_RATE_MAX = 10;
const loginAttemptsByKey = new Map<string, number[]>();

function getClientIp(request: Request): string {
  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

function checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const cutoff = now - LOGIN_RATE_WINDOW_MS;
  if (loginAttemptsByKey.size > 1000) {
    for (const [k, ts] of loginAttemptsByKey.entries()) {
      const active = ts.filter((t) => t > cutoff);
      if (active.length === 0) loginAttemptsByKey.delete(k);
      else loginAttemptsByKey.set(k, active);
    }
  }
  const recent = (loginAttemptsByKey.get(key) ?? []).filter((t) => t > cutoff);
  if (recent.length >= LOGIN_RATE_MAX) {
    const oldest = recent[0] ?? now;
    loginAttemptsByKey.set(key, recent);
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((oldest + LOGIN_RATE_WINDOW_MS - now) / 1000)),
    };
  }
  recent.push(now);
  loginAttemptsByKey.set(key, recent);
  return { allowed: true };
}

export async function POST(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    loginId?: string;
    password?: string;
  } | null;

  const schoolId = String(body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);
  const loginId = String(body?.loginId || '').trim().toUpperCase();
  const password = String(body?.password || '');

  if (!loginId || !password) {
    return NextResponse.json({ error: 'Student ID and password are required.' }, { status: 400 });
  }

  const clientIp = getClientIp(request);
  const rateCheck = checkLoginRateLimit(`${clientIp}:${schoolId}:${loginId}`);
  if (!rateCheck.allowed) {
    return NextResponse.json(
      { error: 'Too many login attempts. Please wait a few minutes and try again.' },
      { status: 429, headers: { 'Retry-After': String(rateCheck.retryAfterSec ?? 60) } }
    );
  }
  const ipRateCheck = checkLoginRateLimit(`ip:${clientIp}`);
  if (!ipRateCheck.allowed) {
    return NextResponse.json(
      { error: 'Too many login attempts from this network. Please wait and try again.' },
      { status: 429, headers: { 'Retry-After': String(ipRateCheck.retryAfterSec ?? 60) } }
    );
  }

  const escapedLoginId = loginId.replace(/[\\%_]/g, '\\$&');

  // Look up indexed student_credentials row first (case-insensitive login_id)
  let { data: cred, error: credError } = await supabase
    .from('student_credentials')
    .select('*')
    .eq('school_id', schoolId)
    .ilike('login_id', escapedLoginId)
    .maybeSingle();

  if (credError) {
    if (credError.code === 'PGRST116') {
      return NextResponse.json(
        { error: 'Duplicate Student ID records detected. Please contact the school administrator.' },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: 'Unable to verify credentials right now. Please retry.' }, { status: 500 });
  }

  let matchedRow: { id: string; data: unknown } | null = null;
  if (cred?.student_id) {
    const stuRes = await supabase
      .from('erp_records')
      .select('id, data')
      .eq('school_id', schoolId)
      .eq('collection', 'students')
      .eq('id', String(cred.student_id))
      .maybeSingle();
    if (stuRes.error) {
      return NextResponse.json({ error: 'Unable to verify credentials right now. Please retry.' }, { status: 500 });
    }
    matchedRow = stuRes.data;
  } else {
    // Fallback for students predating migration 0005: targeted JSONB lookup
    const stuRes = await supabase
      .from('erp_records')
      .select('id, data')
      .eq('school_id', schoolId)
      .eq('collection', 'students')
      .ilike('data->>loginId', escapedLoginId)
      .limit(2);
    if (stuRes.error) {
      return NextResponse.json({ error: 'Unable to verify credentials right now. Please retry.' }, { status: 500 });
    }
    if ((stuRes.data?.length ?? 0) > 1) {
      return NextResponse.json(
        { error: 'Duplicate Student ID records detected. Please contact the school administrator.' },
        { status: 409 }
      );
    }
    matchedRow = stuRes.data?.[0] ?? null;
  }

  if (!matchedRow) {
    return NextResponse.json({ error: 'Invalid Student ID or password.' }, { status: 401 });
  }

  const student = matchedRow.data as StudentRecord;
  const studentId = String(matchedRow.id);

  // Auto-initialize default password if this student predates migration 0005
  if (!cred) {
    await ensureStudentCredentialInSupabase(supabase, schoolId, studentId, student.loginId);
    const reloaded = await supabase
      .from('student_credentials')
      .select('*')
      .eq('school_id', schoolId)
      .eq('student_id', studentId)
      .maybeSingle();
    if (reloaded.error) {
      return NextResponse.json({ error: 'Unable to verify credentials right now. Please retry.' }, { status: 500 });
    }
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

  const tokenVersion =
    typeof cred.token_version === 'number' && Number.isFinite(cred.token_version) && cred.token_version > 0
      ? Math.floor(cred.token_version)
      : 1;

  const token = signStudentSessionToken({
    schoolId,
    studentId,
    loginId: student.loginId,
    mustChangePassword,
    tokenVersion,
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
