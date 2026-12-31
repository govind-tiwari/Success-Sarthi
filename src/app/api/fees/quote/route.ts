import { NextResponse } from 'next/server';
import { calculateFeeQuote } from '@/lib/fees/engine';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import {
  getStudentRecordFromErp,
  getStudentRedeemedOfferIds,
  isValidBillingPeriod,
  mapFeeOffer,
  requireFeeStaff,
  todayDateIso,
} from '@/lib/server/fees';
import { resolveStudentAccessContext } from '@/lib/server/studentAuth';
import type { FeeOffer } from '@/types/erp';

export async function POST(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  let schoolId: string;
  let studentId: string;

  const studentCtx = await resolveStudentAccessContext(supabase, req);
  if (studentCtx) {
    schoolId = studentCtx.schoolId;
    studentId = studentCtx.studentId;
  } else {
    schoolId = getAuthorizedSchoolId(
      typeof body.schoolId === 'string' ? body.schoolId : undefined
    );
    const authCheck = await requireFeeStaff(supabase, req, schoolId);
    if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;
    schoolId = authCheck.user.impersonation?.schoolId || schoolId;
    studentId = String(body.studentId || '').trim();
    if (!studentId) {
      return NextResponse.json({ error: 'studentId is required.' }, { status: 400 });
    }
  }

  const rawPeriods = Array.isArray(body.selectedPeriods) ? body.selectedPeriods : [];
  const selectedPeriods = Array.from(
    new Set(rawPeriods.map((p) => String(p || '').trim()).filter(Boolean))
  ).sort();

  if (selectedPeriods.length === 0) {
    return NextResponse.json({ error: 'At least one billing period must be selected.' }, { status: 400 });
  }
  for (const p of selectedPeriods) {
    if (!isValidBillingPeriod(p)) {
      return NextResponse.json({ error: `Invalid billing period "${p}". Expected YYYY-MM.` }, { status: 400 });
    }
  }

  const offerId = typeof body.offerId === 'string' ? body.offerId.trim() : '';
  const offerCode = typeof body.offerCode === 'string' ? body.offerCode.trim().toUpperCase() : '';

  const [student, enrollmentRes, invoicesRes, redeemedOfferIds] = await Promise.all([
    getStudentRecordFromErp(supabase, schoolId, studentId),
    supabase
      .from('student_fee_enrollments')
      .select('monthly_fee_paise, class_name')
      .eq('school_id', schoolId)
      .eq('student_id', studentId)
      .maybeSingle(),
    supabase
      .from('fee_invoices')
      .select('billing_period, amount_due_paise, amount_paid_paise, status')
      .eq('school_id', schoolId)
      .eq('student_id', studentId)
      .in('billing_period', selectedPeriods),
    getStudentRedeemedOfferIds(supabase, schoolId, studentId),
  ]);

  const monthlyFeePaise = Math.max(0, Math.trunc(Number(enrollmentRes.data?.monthly_fee_paise || 0)));
  const existingDueByPeriod: Record<string, number> = {};
  for (const inv of invoicesRes.data || []) {
    if (inv.status === 'void') continue;
    const due = Math.max(0, Math.trunc(Number(inv.amount_due_paise || 0)));
    const paid = Math.max(0, Math.trunc(Number(inv.amount_paid_paise || 0)));
    existingDueByPeriod[String(inv.billing_period)] = Math.max(0, due - paid);
  }

  let offer: FeeOffer | null = null;
  if (offerId || offerCode) {
    const query = supabase.from('fee_offers').select('*').eq('school_id', schoolId);
    const { data: offerRow } = offerId
      ? await query.eq('id', offerId).maybeSingle()
      : await query.eq('code', offerCode).maybeSingle();
    if (offerRow) {
      offer = mapFeeOffer(offerRow as Record<string, unknown>);
    } else {
      return NextResponse.json({
        quote: calculateFeeQuote({
          monthlyFeePaise,
          selectedPeriods,
          existingDueByPeriod,
          offer: null,
          todayIso: todayDateIso(),
          studentId,
          className: student?.className || String(enrollmentRes.data?.class_name || ''),
          alreadyRedeemedOfferIds: redeemedOfferIds,
        }),
        offerNotFound: true,
      });
    }
  }

  const quote = calculateFeeQuote({
    monthlyFeePaise,
    selectedPeriods,
    existingDueByPeriod,
    offer,
    todayIso: todayDateIso(),
    studentId,
    className: student?.className || String(enrollmentRes.data?.class_name || ''),
    alreadyRedeemedOfferIds: redeemedOfferIds,
  });

  return NextResponse.json({ quote });
}
