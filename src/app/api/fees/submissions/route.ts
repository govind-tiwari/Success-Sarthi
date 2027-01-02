import { randomBytes } from 'node:crypto';
import { after, NextResponse } from 'next/server';
import { calculateFeeQuote, planExactMonthAllocations } from '@/lib/fees/engine';
import { parseAllocationInputs, validateAllocationsAgainstLedger } from '@/lib/fees/dto';
import { getServerSupabaseForUat } from '@/lib/server/auth';
import {
  ensureInvoiceForPeriod,
  getStudentFinancialSnapshot,
  isValidBillingPeriod,
  mapFeeOffer,
  mapFeePaymentSubmission,
  outstandingByPeriodForSnapshot,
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
    .eq('student_id', studentId)
    .eq('idempotency_key', idempotencyKey)
    .maybeSingle();

  if (existingSub) {
    return NextResponse.json({
      submission: mapFeePaymentSubmission(existingSub as Record<string, unknown>),
      idempotentReplay: true,
    });
  }

  const rawPeriods = Array.isArray(body.selectedPeriods) ? body.selectedPeriods : Array.isArray(body.billingPeriods) ? body.billingPeriods : [];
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

  const referenceUtr = String(body.referenceUtr || body.utrRef || '').trim().slice(0, 120);
  const proofUrl = String(body.proofUrl || body.proofDownloadUrl || '').trim().slice(0, 600);
  const proofR2Key = String(body.proofR2Key || body.proofStorageKey || '').trim().slice(0, 400);
  const notes = String(body.notes || body.remarks || '').trim().slice(0, 600);
  const paymentDate = String(body.paymentDate || '').trim().slice(0, 10);
  if (paymentDate && (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate) || Number.isNaN(Date.parse(`${paymentDate}T00:00:00Z`)) || paymentDate > todayDateIso())) {
    return NextResponse.json({ error: 'paymentDate must be a real date not after today (Asia/Kolkata).' }, { status: 400 });
  }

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
  const rawAmount = body.submittedAmountPaise ?? body.claimedAmountPaise;
  if (rawAmount !== undefined && rawAmount !== null) {
    requestedAmountPaise = parsePositiveIntPaise(rawAmount);
    if (requestedAmountPaise === null) {
      return NextResponse.json(
        { error: 'submittedAmountPaise must be a positive integer in paise.' },
        { status: 400 }
      );
    }
  }

  const offerId = typeof body.offerId === 'string' && body.offerId.trim() ? body.offerId.trim() : null;

  // Authoritative month-wise ledger for pricing and exact-month allocation.
  const snapshot = await getStudentFinancialSnapshot(supabase, schoolId, studentId);
  const student = snapshot.student;
  const redeemedOfferIds = snapshot.redeemedOfferIds;
  const studentName = student?.name || snapshot.enrollment?.studentName || studentCtx.loginId;
  const className = student?.className || snapshot.enrollment?.className || '';
  const monthlyFeePaise = snapshot.enrollment?.monthlyFeePaise ?? 0;

  const matchedInvoices = snapshot.invoices.filter((inv) => inv.status !== 'void');
  const periodsFromInvoiceIds = matchedInvoices
    .filter((inv) => selectedInvoiceIds.includes(inv.id))
    .map((inv) => inv.billingPeriod);
  const requestedAllocations = body.allocations !== undefined ? parseAllocationInputs(body.allocations) : null;
  if (body.allocations !== undefined && !requestedAllocations) {
    return NextResponse.json({ error: 'allocations must list explicit {period, amountPaise} positive integer paise per month.' }, { status: 400 });
  }
  const allowUnallocatedOnly = body.allowUnallocatedOnly === true || body.isAdvance === true;
  const effectivePeriods = requestedAllocations
    ? requestedAllocations.map((a) => a.period)
    : selectedPeriods.length > 0
      ? selectedPeriods
      : selectedInvoiceIds.length > 0
        ? Array.from(new Set(periodsFromInvoiceIds)).sort()
        : [];
  if (effectivePeriods.length === 0 && !allowUnallocatedOnly) {
    return NextResponse.json(
      { error: 'Select month(s) with explicit per-month allocation amounts. Empty selection never auto-selects all unpaid months. For advance-only, set allowUnallocatedOnly.' },
      { status: 400 }
    );
  }
  if (allowUnallocatedOnly && effectivePeriods.length === 0 && !requestedAmountPaise) {
    return NextResponse.json({ error: 'Advance-only payment requires submittedAmountPaise.' }, { status: 400 });
  }
  // Duplicate UTR guard (other student/submission never leaks details)
  if (referenceUtr) {
    const { data: dupUtr } = await supabase.from('fee_payment_submissions').select('id')
      .eq('school_id', schoolId).ilike('reference_utr', referenceUtr)
      .in('status', ['pending_verification','verified','partially_refunded','partially_reversed']).limit(1);
    if (dupUtr && dupUtr.length > 0) {
      return NextResponse.json({ error: 'This UTR/reference is already recorded on another payment submission.' }, { status: 409 });
    }
  }

  const startPeriod = snapshot.monthlyLedger?.startPeriod;
  for (const period of effectivePeriods) {
    if (startPeriod && period < startPeriod) {
      return NextResponse.json(
        { error: `Billing period ${period} is before the student's joining/start month ${startPeriod}.` },
        { status: 400 }
      );
    }
  }
  const outstandingByPeriod = outstandingByPeriodForSnapshot(
    snapshot,
    studentId,
    effectivePeriods
  );
  const unknownPeriods = effectivePeriods.filter((p) => outstandingByPeriod[p] === null);
  if (unknownPeriods.length > 0) {
    return NextResponse.json(
      {
        error: `Historical fee for ${unknownPeriods.join(', ')} is unknown; admin reconciliation is required before payment for that month.`,
        unknownFeePeriods: unknownPeriods,
      },
      { status: 409 }
    );
  }

  if (requestedAllocations) {
    const allocError = validateAllocationsAgainstLedger(requestedAllocations, snapshot.monthlyLedger, {
      currentPeriod: snapshot.currentPeriod, startPeriod: startPeriod || null, outstandingByPeriod, allowFuture: allowUnallocatedOnly,
    });
    if (allocError) return NextResponse.json({ error: allocError }, { status: 400 });
    if (requestedAmountPaise !== null) {
      try { planExactMonthAllocations({ paymentPaise: requestedAmountPaise, allocations: requestedAllocations }); }
      catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'Invalid allocations.' }, { status: 400 }); }
    }
  }
  // Materialise an invoice cache row for a selected month that has none
  // (e.g. generation was missed) at exactly that month's applicable fee,
  // so verification allocates to that month only. Existing invoices and
  // payment transactions are untouched.
  const resolvedInvoiceIds: string[] = [];
  for (const period of effectivePeriods) {
    const existing = matchedInvoices.find((inv) => inv.billingPeriod === period);
    if (existing) {
      resolvedInvoiceIds.push(existing.id);
      continue;
    }
    const row = snapshot.monthlyLedger?.rows.find((r) => r.period === period);
    const feePaise = row?.feePaise ?? null; // never fabricate base from outstanding/paid cache
    if (feePaise === null || feePaise <= 0) continue;
    const ensured = await ensureInvoiceForPeriod(supabase, {
      schoolId,
      studentId,
      studentName,
      className,
      section: student?.section || snapshot.enrollment?.section || '',
      billingPeriod: period,
      monthlyFeePaise: feePaise,
      dueDate: row?.dueDate || `${period}-01`,
      notes: 'Materialised from month-wise fee ledger for exact-month payment allocation.',
      actorId: studentCtx.studentId,
    });
    if (ensured.invoice) resolvedInvoiceIds.push(ensured.invoice.id);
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
          outstandingByPeriod,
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

  const finalAllocations = requestedAllocations ?? effectivePeriods
    .map((period) => ({ period, amountPaise: Math.min(outstandingByPeriod[period] || 0, requestedAmountPaise ?? quote.payablePaise) }))
    .filter((a) => a.amountPaise > 0);
  // If payer amount is less than total outstanding and no per-month amounts
  // were stated, do not guess the split across months.
  if (!requestedAllocations && effectivePeriods.length > 1 && requestedAmountPaise !== null && requestedAmountPaise < quote.payablePaise) {
    return NextResponse.json({ error: 'State explicit per-month allocation amounts for a partial payment across multiple months.' }, { status: 400 });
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
      requested_allocations: finalAllocations,
      source: 'portal',
      offer_id: quote.appliedOffer ? quote.appliedOffer.id : null,
      quoted_base_paise: quote.basePaise,
      quoted_discount_paise: quote.discountPaise,
      submitted_amount_paise: finalSubmittedAmountPaise,
      payment_mode: paymentMode,
      payment_date: paymentDate || todayDateIso(),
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
