import { NextResponse } from 'next/server';
import { getServerSupabaseForUat } from '@/lib/server/auth';
import { readStudentSessionFromRequest } from '@/lib/server/studentAuth';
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

  const session = readStudentSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  // Strictly block access to student portal data until default password is changed!
  if (session.mustChangePassword) {
    return NextResponse.json({
      authenticated: true,
      mustChangePassword: true,
      loginId: session.loginId,
      studentId: session.studentId,
    });
  }

  const { data: rows, error } = await supabase
    .from('erp_records')
    .select('collection, id, data')
    .eq('school_id', session.schoolId)
    .in('collection', ['students', 'attendance', 'bills', 'notices', 'academics', 'holidays']);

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
    (s) => s.id === session.studentId || s.loginId.toUpperCase() === session.loginId.toUpperCase()
  );

  if (!student) {
    return NextResponse.json({ error: 'Student profile not found.' }, { status: 404 });
  }

  // Return strictly data belonging to THIS student or their class/section/everyone
  const classTag = `${student.className}-${student.section}`.toLowerCase();
  const attendance = ((grouped.attendance ?? []) as AttendanceEvent[]).filter(
    (a) => a.personId === student.id || a.cardCode === student.cardCode
  );
  const bills = ((grouped.bills ?? []) as FeeBill[]).filter(
    (b) => b.studentId === student.id || b.studentName === student.name
  );
  const notices = ((grouped.notices ?? []) as NoticeRecord[]).filter((n) => {
    if (n.audience === 'everyone') return true;
    const t = (n.targetValue || '').toLowerCase();
    if (n.audience === 'class') return t === student.className.toLowerCase();
    if (n.audience === 'section') return t === classTag || t === student.section.toLowerCase();
    if (n.audience === 'student') return t === student.id.toLowerCase() || t === student.loginId.toLowerCase();
    return false;
  });
  const academics = ((grouped.academics ?? []) as AcademicItem[]).filter(
    (ac) =>
      ac.published !== false &&
      ac.className.toLowerCase() === student.className.toLowerCase() &&
      (!ac.section || ac.section.toLowerCase() === student.section.toLowerCase())
  );
  const holidays = (grouped.holidays ?? []) as HolidayEvent[];

  return NextResponse.json({
    authenticated: true,
    mustChangePassword: false,
    student,
    attendance,
    bills,
    notices,
    academics,
    holidays,
  });
}
