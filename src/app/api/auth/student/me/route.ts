import { NextResponse } from 'next/server';
import { isHomeworkPastDue } from '@/lib/fees/engine';
import { getServerSupabaseForUat } from '@/lib/server/auth';
import { todayDateIso } from '@/lib/server/fees';
import { resolveStudentAccessContext } from '@/lib/server/studentAuth';
import type {
  AcademicItem,
  AttendanceEvent,
  FeeBill,
  HolidayEvent,
  NoticeRecord,
  StudentRecord,
} from '@/types/erp';

export async function GET(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const session = await resolveStudentAccessContext(supabase, request);
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  // Check live DB flag so admin password resets take effect immediately
  const { data: credRow, error: credErr } = await supabase
    .from('student_credentials')
    .select('must_change_password')
    .eq('school_id', session.schoolId)
    .eq('student_id', session.studentId)
    .maybeSingle();

  if (credErr) {
    return NextResponse.json({ error: credErr.message }, { status: 500 });
  }

  // Strictly block normal student login until default password is changed;
  // Super Admin impersonation can inspect the exact Student Portal view read-only without changing their password.
  if (session.mode === 'student' && (session.mustChangePassword || credRow?.must_change_password)) {
    return NextResponse.json({
      authenticated: true,
      mustChangePassword: true,
      loginId: session.loginId,
      studentId: session.studentId,
    });
  }

  const [{ data: rows, error }, { data: settingsRow }, { data: brandingRow }] = await Promise.all([
    supabase
      .from('erp_records')
      .select('collection, id, data')
      .eq('school_id', session.schoolId)
      .in('collection', ['students', 'attendance', 'bills', 'notices', 'academics', 'holidays']),
    supabase
      .from('school_settings')
      .select('school_name')
      .eq('school_id', session.schoolId)
      .maybeSingle(),
    supabase
      .from('erp_records')
      .select('data')
      .eq('school_id', session.schoolId)
      .eq('collection', 'settings')
      .eq('id', 'branding')
      .maybeSingle(),
  ]);
  const sectionsEnabled = (brandingRow?.data as { sectionsEnabled?: boolean } | null)?.sectionsEnabled !== false;

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const grouped: Record<string, unknown[]> = {};
  for (const r of rows ?? []) {
    const key = String(r.collection);
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(r.data);
  }

  const student = ((grouped.students ?? []) as StudentRecord[]).find(
    (s) => s.id === session.studentId || (s.loginId || '').toUpperCase() === session.loginId.toUpperCase()
  );

  if (!student) {
    return NextResponse.json({ error: 'Student profile not found.' }, { status: 404 });
  }

  // Return strictly data belonging to THIS student or their class/section/everyone
  const studentClass = (student.className || '').trim().toLowerCase();
  const studentSection = (student.section || '').trim().toLowerCase();
  const classTag = `${studentClass}-${studentSection}`;
  const studentCard = (student.cardCode || '').trim().toUpperCase();
  const studentUid = (student.cardUid || '').replace(/[:\-\s]+/g, '').toUpperCase();

  const attendance = ((grouped.attendance ?? []) as AttendanceEvent[])
    .filter((a) => {
      if (a.personId && (a.personId === student.id || a.personId === student.loginId)) return true;
      const evtCode = (a.cardCode || '').trim().toUpperCase();
      const evtUid = evtCode.replace(/[:\-\s]+/g, '');
      if (studentCard && evtCode === studentCard) return true;
      if (studentUid.length >= 4 && evtUid === studentUid) return true;
      return false;
    })
    .sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0));

  const validTapDays = new Set<string>();
  let presentCount = 0;
  let lateCount = 0;
  let tapOutCount = 0;
  let duplicateCount = 0;
  let rejectedCount = 0;

  for (const evt of attendance) {
    const status = (evt.attendanceStatus || '').toUpperCase();
    if (evt.eventType === 'duplicate_ignored' || status === 'DUPLICATE') {
      duplicateCount += 1;
    } else if (
      evt.eventType === 'rejected_unknown' ||
      evt.eventType === 'rejected_blocked' ||
      status === 'REJECTED'
    ) {
      rejectedCount += 1;
    } else if (evt.eventType === 'tap_out' || status === 'TAP_OUT') {
      tapOutCount += 1;
      if (evt.dateKey) validTapDays.add(evt.dateKey);
    } else if (status === 'LATE') {
      lateCount += 1;
      if (evt.dateKey) validTapDays.add(evt.dateKey);
    } else if (evt.eventType === 'tap_in' || evt.eventType === 'manual_correction' || status === 'PRESENT') {
      presentCount += 1;
      if (evt.dateKey) validTapDays.add(evt.dateKey);
    }
  }

  const bills = ((grouped.bills ?? []) as FeeBill[])
    .filter((b) => b.studentId === student.id)
    .toSorted((a, b) => `${b.dateKey || ''}${b.createdAt || ''}`.localeCompare(`${a.dateKey || ''}${a.createdAt || ''}`));

  const notices = ((grouped.notices ?? []) as NoticeRecord[])
    .filter((n) => {
      if (n.status && n.status !== 'sent') return false;
      if (n.audience === 'everyone') return true;
      const t = (n.targetValue || '').trim().toLowerCase();
      if (n.audience === 'class') return t === studentClass || (sectionsEnabled && t === classTag);
      if (n.audience === 'section') {
        return sectionsEnabled ? t === classTag : t === studentClass || t.startsWith(`${studentClass}-`);
      }
      if (n.audience === 'student') {
        return t === student.id.toLowerCase() || t === (student.loginId || '').trim().toLowerCase();
      }
      return false;
    })
    .sort((a, b) => (b.scheduledAt || '').localeCompare(a.scheduledAt || ''));

  const todayIso = todayDateIso();
  // Never auto-hide or auto-delete past-due homework; only hide unpublished drafts.
  const academics = ((grouped.academics ?? []) as AcademicItem[])
    .filter(
      (ac) =>
        ac.published !== false &&
        (ac.className || '').trim().toLowerCase() === studentClass &&
        (!sectionsEnabled || !ac.section || ac.section.trim().toLowerCase() === studentSection)
    )
    .map((ac) => ({
      ...ac,
      ...(ac.kind === 'homework' ? { pastDue: isHomeworkPastDue(ac, todayIso) } : {}),
    }));

  const holidays = ((grouped.holidays ?? []) as HolidayEvent[]).toSorted((a, b) =>
    (a.date || '').localeCompare(b.date || '')
  );

  return NextResponse.json({
    authenticated: true,
    mustChangePassword: false,
    studentMustChangePassword: Boolean(credRow?.must_change_password),
    impersonation: session.mode === 'impersonation' ? session.impersonation : undefined,
    schoolName: settingsRow?.school_name ? String(settingsRow.school_name) : undefined,
    sectionsEnabled,
    student,
    attendance,
    attendanceSummary: {
      totalRecords: attendance.length,
      distinctDays: validTapDays.size,
      presentCount,
      lateCount,
      tapOutCount,
      duplicateCount,
      rejectedCount,
    },
    bills,
    notices,
    academics,
    holidays,
  });
}
