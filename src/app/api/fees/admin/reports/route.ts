import { NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import { fetchAllRows, getStudentFinancialSnapshot, requireFeeStaff } from '@/lib/server/fees';
import { feeReportRows } from '@/lib/fees/dto';

/** Month-wise report from central DTO for every enrolled student (paginated, no silent cap). */
export async function GET(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;
  const url = new URL(req.url);
  const schoolId = getAuthorizedSchoolId(url.searchParams.get('schoolId') || undefined);
  const auth = await requireFeeStaff(supabase, req, schoolId);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;
  const effectiveSchoolId = auth.user.impersonation?.schoolId || schoolId;
  const period = url.searchParams.get('period') || undefined;
  const enrollments = await fetchAllRows<Record<string, unknown>>('student_fee_enrollments', (from, to) =>
    supabase.from('student_fee_enrollments').select('student_id, student_name, class_name')
      .eq('school_id', effectiveSchoolId).range(from, to) as any);
  const rows: unknown[] = []; const failures: Array<{ studentId: string; error: string }> = [];
  for (let i = 0; i < enrollments.length; i += 10) {
    const batch = enrollments.slice(i, i + 10);
    const results = await Promise.allSettled(batch.map(async (e) => {
      const sid = String(e.student_id);
      const snap = await getStudentFinancialSnapshot(supabase, effectiveSchoolId, sid);
      return feeReportRows(snap.dto, { id: sid, name: String(e.student_name || snap.student?.name || sid), className: String(e.class_name || '') })
        .filter((r) => !period || r.period === period);
    }));
    results.forEach((r, idx) => {
      if (r.status === 'fulfilled') rows.push(...r.value);
      else failures.push({ studentId: String(batch[idx].student_id), error: r.reason instanceof Error ? r.reason.message : 'failed' });
    });
  }
  return NextResponse.json({ schoolId: effectiveSchoolId, period: period || null, studentCount: enrollments.length, rows, failures });
}
