import { NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import {
  getStudentFinancialSnapshot,
  mapBillingAuditLog,
  mapFeeOffer,
  requireFeeStaff,
} from '@/lib/server/fees';

export async function GET(
  req: Request,
  context: { params: Promise<{ studentId: string }> }
) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const { studentId: rawStudentId } = await context.params;
  const studentId = decodeURIComponent(rawStudentId || '').trim();
  if (!studentId) {
    return NextResponse.json({ error: 'studentId is required.' }, { status: 400 });
  }

  const url = new URL(req.url);
  const requestedSchool = getAuthorizedSchoolId(url.searchParams.get('schoolId'));
  const authCheck = await requireFeeStaff(supabase, req, requestedSchool);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const schoolId = authCheck.user.impersonation?.schoolId || requestedSchool;

  const [snapshot, offersRes, auditRes] = await Promise.all([
    getStudentFinancialSnapshot(supabase, schoolId, studentId),
    supabase
      .from('fee_offers')
      .select('*')
      .eq('school_id', schoolId)
      .eq('is_active', true)
      .order('expiry_date', { ascending: true }),
    supabase
      .from('billing_audit_logs')
      .select('*')
      .eq('school_id', schoolId)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);

  const studentClass = (snapshot.student?.className || snapshot.enrollment?.className || '')
    .trim()
    .toLowerCase();

  const activeOffers = (offersRes.data || [])
    .map((r) => mapFeeOffer(r as Record<string, unknown>))
    .filter((offer) => {
      if (offer.scope === 'global') return true;
      if (offer.scope === 'class') {
        return (
          Boolean(studentClass) &&
          offer.targetClassNames.some((c) => c.trim().toLowerCase() === studentClass)
        );
      }
      if (offer.scope === 'student') {
        return offer.targetStudentIds.includes(studentId);
      }
      return false;
    });

  const relatedIds = new Set<string>([
    studentId,
    ...snapshot.invoices.map((i) => i.id),
    ...snapshot.submissions.map((s) => s.id),
    ...snapshot.receipts.map((r) => r.id),
  ]);

  const auditLogs = (auditRes.data || [])
    .map((r) => mapBillingAuditLog(r as Record<string, unknown>))
    .filter((log) => relatedIds.has(log.entityId) || log.metadata?.studentId === studentId);

  return NextResponse.json({
    student: snapshot.student
      ? {
          id: snapshot.student.id,
          name: snapshot.student.name,
          className: snapshot.student.className,
          section: snapshot.student.section,
          guardianName: snapshot.student.guardianName,
          guardianPhone: snapshot.student.guardianPhone,
          status: snapshot.student.status,
          feeDue: snapshot.student.feeDue,
        }
      : {
          id: studentId,
          name: snapshot.enrollment?.studentName || studentId,
          className: snapshot.enrollment?.className || '',
          section: snapshot.enrollment?.section || '',
          guardianName: '',
          guardianPhone: '',
          status: 'active',
          feeDue: 0,
        },
    enrollment: snapshot.enrollment,
    summary: snapshot.summary,
    invoices: snapshot.invoices,
    submissions: snapshot.submissions,
    ledgerEntries: snapshot.ledgerEntries,
    receipts: snapshot.receipts,
    allocations: snapshot.allocations,
    activeOffers,
    redeemedOfferIds: snapshot.redeemedOfferIds,
    auditLogs,
  });
}
