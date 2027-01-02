import { NextResponse } from 'next/server';
import { computeOpeningAndAdjustmentBalancePaise } from '@/lib/fees/engine';
import { getServerSupabaseForUat } from '@/lib/server/auth';
import {
  getBillingSettings,
  getStudentFinancialSnapshot,
  mapFeeOffer,
  sanitizeOfferForStudentOrPublic,
  todayDateIso,
} from '@/lib/server/fees';
import { resolveStudentAccessContext } from '@/lib/server/studentAuth';

export async function GET(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const studentCtx = await resolveStudentAccessContext(supabase, req);
  if (!studentCtx) {
    return NextResponse.json({ error: 'Student authentication required.' }, { status: 401 });
  }
  if (studentCtx.mustChangePassword) {
    return NextResponse.json(
      { error: 'Please change your default password before viewing fees.' },
      { status: 403 }
    );
  }

  const today = todayDateIso();
  const [snapshot, settings, offersRes] = await Promise.all([
    getStudentFinancialSnapshot(supabase, studentCtx.schoolId, studentCtx.studentId),
    getBillingSettings(supabase, studentCtx.schoolId),
    supabase
      .from('fee_offers')
      .select('*')
      .eq('school_id', studentCtx.schoolId)
      .eq('is_active', true)
      .gte('expiry_date', today)
      .order('expiry_date', { ascending: true }),
  ]);

  const redeemedSet = new Set(snapshot.redeemedOfferIds);
  const studentClass = (snapshot.student?.className || snapshot.enrollment?.className || '')
    .trim()
    .toLowerCase();

  const eligibleOffers = (offersRes.data || [])
    .map((r) => mapFeeOffer(r as Record<string, unknown>))
    .filter((offer) => {
      if (offer.startDate && offer.startDate > today) return false;
      if (offer.maxRedemptions !== null && offer.redemptionsCount >= offer.maxRedemptions) {
        return false;
      }
      if (redeemedSet.has(offer.id)) return false;
      if (offer.scope === 'global') return true;
      if (offer.scope === 'class') {
        return (
          Boolean(studentClass) &&
          offer.targetClassNames.some((c) => c.trim().toLowerCase() === studentClass)
        );
      }
      if (offer.scope === 'student') {
        return offer.targetStudentIds.includes(studentCtx.studentId);
      }
      return false;
    })
    .map(sanitizeOfferForStudentOrPublic);

  const adjustmentBalancePaise = computeOpeningAndAdjustmentBalancePaise(snapshot.ledgerEntries);
  const openingBalancePaise =
    typeof snapshot.student?.openingBalancePaise === 'number' && snapshot.student.openingBalancePaise >= 0
      ? snapshot.student.openingBalancePaise
      : Math.max(0, adjustmentBalancePaise);

  return NextResponse.json({
    student: snapshot.student
      ? {
          id: snapshot.student.id,
          name: snapshot.student.name,
          className: snapshot.student.className,
          section: snapshot.student.section,
          guardianName: snapshot.student.guardianName,
          admissionType: snapshot.student.admissionType || 'new',
          joiningDate: snapshot.student.joiningDate || snapshot.enrollment?.enrollmentDate || '',
          pendingFromMonth: snapshot.student.pendingFromMonth || snapshot.enrollment?.startPeriod || '',
          openingBalancePaise,
        }
      : {
          id: studentCtx.studentId,
          name: snapshot.enrollment?.studentName || studentCtx.loginId,
          className: snapshot.enrollment?.className || '',
          section: snapshot.enrollment?.section || '',
          guardianName: '',
          admissionType: 'new' as const,
          joiningDate: snapshot.enrollment?.enrollmentDate || '',
          pendingFromMonth: snapshot.enrollment?.startPeriod || '',
          openingBalancePaise,
        },
    openingBalancePaise,
    adjustmentBalancePaise,
    enrollment: snapshot.enrollment,
    summary: snapshot.dto.summary,
    feeDto: snapshot.dto,
    monthlyLedger: snapshot.monthlyLedger,
    reconciliation: snapshot.reconciliation,
    invoices: snapshot.invoices,
    submissions: snapshot.submissions,
    ledgerEntries: snapshot.ledgerEntries,
    receipts: snapshot.receipts,
    allocations: snapshot.allocations,
    offers: eligibleOffers,
    paymentSettings: {
      schoolId: settings.schoolId,
      currency: settings.currency,
      // Confirmed rule: months after joining are due on the 1st.
      dueDayOfMonth: 1,
      lateFeePaise: settings.lateFeePaise,
      upiId: settings.upiId,
      upiPayeeName: settings.upiPayeeName,
      bankAccountName: settings.bankAccountName,
      bankAccountNumber: settings.bankAccountNumber,
      bankIfsc: settings.bankIfsc,
      bankName: settings.bankName,
      qrCodeUrl: settings.qrCodeUrl,
      paymentInstructions: settings.paymentInstructions,
    },
  });
}
