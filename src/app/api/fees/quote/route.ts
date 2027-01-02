import { NextResponse } from 'next/server';
import { calculateFeeQuote } from '@/lib/fees/engine';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import {
  getStudentFinancialSnapshot,
  outstandingByPeriodForSnapshot,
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

  const rawPeriods = Array.isArray(body.selectedPeriods) ? body.selectedPeriods : Array.isArray(body.billingPeriods) ? body.billingPeriods : [];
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

  // Authoritative month-wise ledger: historical/current months quote
  // exactly their ledger outstanding (never today's fee for a past month);
  // future months quote the fee applicable then minus exact-month
  // allocations already verified for that month.
  const snapshot = await getStudentFinancialSnapshot(supabase, schoolId, studentId);
  const student = snapshot.student;
  const redeemedOfferIds = snapshot.redeemedOfferIds;
  const monthlyFeePaise = snapshot.enrollment?.monthlyFeePaise ?? 0;
  const startPeriod = snapshot.monthlyLedger?.startPeriod;
  for (const period of selectedPeriods) {
    if (startPeriod && period < startPeriod) {
      return NextResponse.json(
        { error: `Billing period ${period} is before the student's joining/start month ${startPeriod}.` },
        { status: 400 }
      );
    }
  }
  const outstandingByPeriod = outstandingByPeriodForSnapshot(snapshot, studentId, selectedPeriods);

  let offer: FeeOffer | null = null;
  if (offerId || offerCode) {
    const query = supabase.from('fee_offers').select('*').eq('school_id', schoolId);
    const { data: offerRow } = offerId
      ? await query.eq('id', offerId).maybeSingle()
      : await query.eq('code', offerCode).maybeSingle();
    if (offerRow) {
      offer = mapFeeOffer(offerRow as Record<string, unknown>);
    } else {
      try {
        return NextResponse.json({
          quote: calculateFeeQuote({
          monthlyFeePaise,
          selectedPeriods,
          outstandingByPeriod,
          offer: null,
          todayIso: todayDateIso(),
          studentId,
          className: student?.className || snapshot.enrollment?.className || '',
            alreadyRedeemedOfferIds: redeemedOfferIds,
          }),
          offerNotFound: true,
        });
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : 'Unable to quote the selected month(s).' },
          { status: 409 }
        );
      }
    }
  }

  try {
    const quote = calculateFeeQuote({
      monthlyFeePaise,
      selectedPeriods,
      outstandingByPeriod,
      offer,
      todayIso: todayDateIso(),
      studentId,
      className: student?.className || snapshot.enrollment?.className || '',
      alreadyRedeemedOfferIds: redeemedOfferIds,
    });
    return NextResponse.json({ quote, monthlyLedger: snapshot.monthlyLedger, feeDto: snapshot.dto });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to quote the selected month(s).' },
      { status: 409 }
    );
  }
}
