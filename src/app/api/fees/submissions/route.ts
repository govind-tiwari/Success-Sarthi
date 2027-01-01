import { randomBytes } from 'node:crypto';
import { after, NextResponse } from 'next/server';
import { calculateFeeQuote } from '@/lib/fees/engine';
import { getServerSupabaseForUat } from '@/lib/server/auth';
import {
  getStudentRecordFromErp,
  getStudentRedeemedOfferIds,
  isValidBillingPeriod,
  mapFeeOffer,
  mapFeePaymentSubmission,
  parsePositiveIntPaise,
  recordBillingAuditLog,
  todayDateIso,
} from '@/lib/server/fees';
import { notifyPaymentSubmitted } from '@/lib/server/notificationTriggers';
import { resolveStudentAccessContext } from '@/lib/server/studentAuth';
import type { FeeOffer, FeePaymentSubmission } from '@/types/erp';

const VALID_PAYMENT_MODES = new Set<FeePaymentSubmission['paymentMode']>([
  'upi',
  'bank_transfer',
  'cash',
  'cheque',
  'card',
  'online',
]);

export async function POST(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const studentCtx = await resolveStudentAccessContext(supabase, req);
  if (!studentCtx) {
    return NextResponse.json({ error: 'Student authentication required.' }, { status: 401 });
  }
  if (studentCtx.mustChangePassword) {
    return NextResponse.json(
      { error: 'Please change your default password before submitting a payment.' },
      { status: 403 }
    );
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const idempotencyKey = String(body.idempotencyKey || '').trim().slice(0, 128);
  if (!idempotencyKey) {
    return NextResponse.json({ error: 'idempotencyKey is required.' }, { status: 400 });
  }

  const schoolId = studentCtx.schoolId;
  const studentId = studentCtx.studentId;

  // Idempotency check: return existing submission if already created
  const { data: existingSub } = await supabase
    .from('fee_payment_submissions')
    .select('*')
    .eq('school_id', schoolId)
    .eq('idempotency_key', idempotencyKey)
    .maybeSingle();

  if (existingSub) {
    return NextResponse.json({
      submission: mapFeePaymentSubmission(existingSub as Record<string, unknown>),
      idempotentReplay: true,
    });
  }

  const rawPeriods = Array.isArray(body.selectedPeriods) ? body.selectedPeriods : [];
  const selectedPeriods = Array.from(
    new Set(rawPeriods.map((p) => String(p || '').trim()).filter(Boolean))
  ).sort();

  const rawInvoiceIds = Array.isArray(body.selectedInvoiceIds) ? body.selectedInvoiceIds : [];
  const selectedInvoiceIds = Array.from(
    new Set(rawInvoiceIds.map((id) => String(id || '').trim()).filter(Boolean))
  );

  for (const p of selectedPeriods) {
    if (!isValidBillingPeriod(p)) {
      return NextResponse.json({ error: `Invalid billing period "${p}".` }, { status: 400 });
    }
  }

  const paymentMode = String(body.paymentMode || 'upi').trim() as FeePaymentSubmission['paymentMode'];
  if (!VALID_PAYMENT_MODES.has(paymentMode)) {
    return NextResponse.json({ error: 'Invalid paymentMode.' }, { status: 400 });
  }

  const referenceUtr = String(body.referenceUtr || '').trim().slice(0, 120);
  const proofUrl = String(body.proofUrl || '').trim().slice(0, 600);
  const proofR2Key = String(body.proofR2Key || '').trim().slice(0, 400);
  const notes = String(body.notes || '').trim().slice(0, 600);

  // If proofR2Key is provided, ensure it strictly belongs to this student
  if (proofR2Key) {
    const expectedPrefix = `${schoolId}/payment-proofs/${studentId}/`;
    if (proofR2Key.includes('..') || !proofR2Key.startsWith(expectedPrefix)) {
      return NextResponse.json(
        { error: 'Invalid payment proof object key for this student.' },
        { status: 403 }
      );
    }
  }

  // Optional custom submitted amount (e.g. partial payment or advance overpayment).
  // Must be positive integer paise when provided; otherwise defaults to server-computed payablePaise.
  let requestedAmountPaise: number | null = null;
  if (body.submittedAmountPaise !== undefined && body.submittedAmountPaise !== null) {
    requestedAmountPaise = parsePositiveIntPaise(body.submittedAmountPaise);
    if (requestedAmountPaise === null) {
      return NextResponse.json(
        { error: 'submittedAmountPaise must be a positive integer in paise.' },
        { status: 400 }
      );
    }
  }

  const offerId = typeof body.offerId === 'string' && body.offerId.trim() ? body.offerId.trim() : null;

  const [student, enrollmentRes, invoicesRes, redeemedOfferIds] = await Promise.all([
    getStudentRecordFromErp(supabase, schoolId, studentId),
    supabase
      .from('student_fee_enrollments')
      .select('monthly_fee_paise, student_name, class_name')
      .eq('school_id', schoolId)
      .eq('student_id', studentId)
      .maybeSingle(),
    selectedPeriods.length > 0
      ? supabase
          .from('fee_invoices')
          .select('id, billing_period, amount_due_paise, amount_paid_paise, status')
          .eq('school_id', schoolId)
          .eq('student_id', studentId)
          .in('billing_period', selectedPeriods)
      : selectedInvoiceIds.length > 0
        ? supabase
            .from('fee_invoices')
            .select('id, billing_period, amount_due_paise, amount_paid_paise, status')
            .eq('school_id', schoolId)
            .eq('student_id', studentId)
            .in('id', selectedInvoiceIds)
        : supabase
            .from('fee_invoices')
            .select('id, billing_period, amount_due_paise, amount_paid_paise, status')
            .eq('school_id', schoolId)
            .eq('student_id', studentId)
            .in('status', ['unpaid', 'partial']),
    getStudentRedeemedOfferIds(supabase, schoolId, studentId),
  ]);

  const studentName = student?.name || String(enrollmentRes.data?.student_name || studentCtx.loginId);
  const className = student?.className || String(enrollmentRes.data?.class_name || '');
  const monthlyFeePaise = Math.max(0, Math.trunc(Number(enrollmentRes.data?.monthly_fee_paise || 0)));

  const matchedInvoices = (invoicesRes.data || []).filter((inv) => inv.status !== 'void');
  const resolvedInvoiceIds =
    selectedInvoiceIds.length > 0
      ? matchedInvoices.filter((i) => selectedInvoiceIds.includes(String(i.id))).map((i) => String(i.id))
      : matchedInvoices.map((i) => String(i.id));

  const effectivePeriods =
    selectedPeriods.length > 0
      ? selectedPeriods
      : Array.from(new Set(matchedInvoices.map((i) => String(i.billing_period)))).sort();

  if (effectivePeriods.length === 0 && !requestedAmountPaise) {
    return NextResponse.json(
      { error: 'Please select at least one billing period or specify a payment amount.' },
      { status: 400 }
    );
  }

  const existingDueByPeriod: Record<string, number> = {};
  for (const inv of matchedInvoices) {
    const due = Math.max(0, Math.trunc(Number(inv.amount_due_paise || 0)));
    const paid = Math.max(0, Math.trunc(Number(inv.amount_paid_paise || 0)));
    existingDueByPeriod[String(inv.billing_period)] = Math.max(0, due - paid);
  }

  // Strictly validate offer server-side
  let offer: FeeOffer | null = null;
  if (offerId) {
    const { data: offerRow } = await supabase
      .from('fee_offers')
      .select('*')
      .eq('school_id', schoolId)
      .eq('id', offerId)
      .maybeSingle();

    if (!offerRow) {
      return NextResponse.json({ error: 'Selected offer does not exist.' }, { status: 400 });
    }
    offer = mapFeeOffer(offerRow as Record<string, unknown>);
  }

  // Authoritative server-side quote (NEVER trusts client totals/discounts)
  const quote =
    effectivePeriods.length > 0
      ? calculateFeeQuote({
          monthlyFeePaise,
          selectedPeriods: effectivePeriods,
          existingDueByPeriod,
          offer,
          todayIso: todayDateIso(),
          studentId,
          className,
          alreadyRedeemedOfferIds: redeemedOfferIds,
        })
      : {
          basePaise: requestedAmountPaise || 0,
          discountPaise: 0,
          payablePaise: requestedAmountPaise || 0,
          lineItems: [],
          appliedOffer: null,
          rejectionReason: offer ? 'Billing periods are required to apply an offer.' : null,
        };

  if (offer && quote.rejectionReason) {
    return NextResponse.json(
      { error: quote.rejectionReason },
      { status: 400 }
    );
  }

  const finalSubmittedAmountPaise = requestedAmountPaise ?? quote.payablePaise;
  if (finalSubmittedAmountPaise <= 0) {
    return NextResponse.json(
      { error: 'Submitted payment amount must be greater than zero.' },
      { status: 400 }
    );
  }

  const { data: inserted, error: insertError } = await supabase
    .from('fee_payment_submissions')
    .insert({
      id: `pay_${randomBytes(8).toString('hex')}`,
      school_id: schoolId,
      student_id: studentId,
      student_name: studentName,
      class_name: className,
      idempotency_key: idempotencyKey,
      selected_invoice_ids: resolvedInvoiceIds,
      selected_periods: effectivePeriods,
      offer_id: quote.appliedOffer ? quote.appliedOffer.id : null,
      quoted_base_paise: quote.basePaise,
      quoted_discount_paise: quote.discountPaise,
      submitted_amount_paise: finalSubmittedAmountPaise,
      payment_mode: paymentMode,
      reference_utr: referenceUtr,
      proof_url: proofUrl,
      proof_r2_key: proofR2Key,
      notes,
      status: 'pending_verification', // NEVER mark invoice paid on submission!
      submitted_by_id: studentCtx.studentId,
      submitted_by_name: studentName,
    })
    .select('*')
    .single();

  if (insertError) {
    if (insertError.code === '23505') {
      const { data: replay } = await supabase
        .from('fee_payment_submissions')
        .select('*')
        .eq('school_id', schoolId)
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();
      if (replay) {
        return NextResponse.json({
          submission: mapFeePaymentSubmission(replay as Record<string, unknown>),
          idempotentReplay: true,
        });
      }
    }
    return NextResponse.json(
      { error: insertError.message || 'Failed to submit payment proof.' },
      { status: 500 }
    );
  }

  const submission = mapFeePaymentSubmission(inserted as Record<string, unknown>);

  after(async () => {
    await Promise.allSettled([
      recordBillingAuditLog(supabase, {
        schoolId,
        actorId: studentCtx.studentId,
        actorName: studentName,
        actorRole: studentCtx.mode === 'impersonation' ? 'super_admin_impersonation' : 'student',
        action: 'payment.submitted',
        entityType: 'fee_payment_submission',
        entityId: submission.id,
        metadata: {
          submittedAmountPaise: submission.submittedAmountPaise,
          quotedBasePaise: submission.quotedBasePaise,
          quotedDiscountPaise: submission.quotedDiscountPaise,
          offerId: submission.offerId,
          paymentMode: submission.paymentMode,
        },
      }),
      notifyPaymentSubmitted(supabase, {
        schoolId,
        submissionId: submission.id,
        studentId,
        studentName,
        className,
        submittedAmountPaise: submission.submittedAmountPaise,
        paymentMode: submission.paymentMode,
        referenceUtr: submission.referenceUtr,
        actorId: studentCtx.studentId,
        actorName: studentName,
      }),
    ]);
  });

  return NextResponse.json({ submission, quote }, { status: 201 });
}
