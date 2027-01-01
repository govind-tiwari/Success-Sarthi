import { NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import {
  getStudentMapFromErp,
  mapFeePaymentSubmission,
  mapFeeReceipt,
  requireFeeStaff,
} from '@/lib/server/fees';

const VALID_STATUSES = new Set(['pending_verification', 'verified', 'rejected', 'all']);

export async function GET(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const url = new URL(req.url);
  const requestedSchool = getAuthorizedSchoolId(url.searchParams.get('schoolId'));
  const authCheck = await requireFeeStaff(supabase, req, requestedSchool);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const schoolId = authCheck.user.impersonation?.schoolId || requestedSchool;
  const statusParam = (url.searchParams.get('status') || 'all').trim();
  const statusFilter = VALID_STATUSES.has(statusParam) ? statusParam : 'all';

  let query = supabase
    .from('fee_payment_submissions')
    .select('*')
    .eq('school_id', schoolId)
    .order('submitted_at', { ascending: false })
    .limit(200);

  if (statusFilter !== 'all') {
    query = query.eq('status', statusFilter);
  }

  const [subRes, studentMap] = await Promise.all([
    query,
    getStudentMapFromErp(supabase, schoolId),
  ]);

  if (subRes.error) {
    return NextResponse.json(
      { error: subRes.error.message || 'Failed to load payment submissions.' },
      { status: 500 }
    );
  }

  const subIds = (subRes.data || []).map((r) => String(r.id || '')).filter(Boolean);
  const receiptBySubmissionId = new Map<string, ReturnType<typeof mapFeeReceipt>>();
  if (subIds.length > 0) {
    const receiptsRes = await supabase
      .from('fee_receipts')
      .select('*')
      .eq('school_id', schoolId)
      .in('submission_id', subIds);
    for (const r of receiptsRes.data || []) {
      const mapped = mapFeeReceipt(r as Record<string, unknown>);
      receiptBySubmissionId.set(mapped.submissionId, mapped);
    }
  }

  const submissions = (subRes.data || []).map((row) => {
    const sub = mapFeePaymentSubmission(row as Record<string, unknown>);
    const student = studentMap.get(sub.studentId);
    const receipt = receiptBySubmissionId.get(sub.id) || null;
    return {
      ...sub,
      studentName: student?.name || sub.studentName || sub.studentId,
      parentName: student?.guardianName || '',
      guardianPhone: student?.guardianPhone || '',
      className: student?.className || sub.className || '',
      section: student?.section || '',
      receipt,
    };
  });

  return NextResponse.json({ submissions });
}
