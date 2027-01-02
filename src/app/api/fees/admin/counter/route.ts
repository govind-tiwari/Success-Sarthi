import { NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import { ensureInvoiceForPeriod, getStudentFinancialSnapshot, parsePositiveIntPaise, requireFeeStaff, syncLegacyStudentFeeDue } from '@/lib/server/fees';
import { parseAllocationInputs, validateAllocationsAgainstLedger } from '@/lib/fees/dto';
import { outstandingByPeriodForSnapshot } from '@/lib/server/fees';

/** Counter tuition payment with explicit month allocations (no lump feeDue bypass). */
export async function POST(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const schoolId = getAuthorizedSchoolId(typeof body.schoolId === 'string' ? body.schoolId : undefined);
  const auth = await requireFeeStaff(supabase, req, schoolId);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;
  const user = auth.user; const effectiveSchoolId = user.impersonation?.schoolId || schoolId;
  const studentId = String(body.studentId || '').trim();
  const amountPaise = parsePositiveIntPaise(body.amountPaise);
  const allocations = parseAllocationInputs(body.allocations);
  const allowUnallocatedOnly = body.allowUnallocatedOnly === true;
  const idempotencyKey = String(body.idempotencyKey || '').trim().slice(0, 128);
  if (!studentId || amountPaise === null || !idempotencyKey || (!allocations && !allowUnallocatedOnly)) {
    return NextResponse.json({ error: 'studentId, positive amountPaise, idempotencyKey and explicit allocations[] are required.' }, { status: 400 });
  }
  const snapshot = await getStudentFinancialSnapshot(supabase, effectiveSchoolId, studentId);
  if (allocations) {
    const outstanding = outstandingByPeriodForSnapshot(snapshot, studentId, allocations.map((a) => a.period));
    const err = validateAllocationsAgainstLedger(allocations, snapshot.monthlyLedger, {
      currentPeriod: snapshot.currentPeriod, startPeriod: snapshot.monthlyLedger?.startPeriod || null,
      outstandingByPeriod: outstanding, allowFuture: allowUnallocatedOnly,
    });
    if (err) return NextResponse.json({ error: err }, { status: 400 });
    for (const a of allocations) {
      const row = snapshot.monthlyLedger?.rows.find((r) => r.period === a.period);
      if (!snapshot.invoices.some((i) => i.billingPeriod === a.period && (i.invoiceKind === 'monthly' || !i.invoiceKind) && i.status !== 'void')) {
        if (!row || row.feePaise === null) return NextResponse.json({ error: `Fee for ${a.period} is unknown; reconciliation required.` }, { status: 409 });
        await ensureInvoiceForPeriod(supabase, {
          schoolId: effectiveSchoolId, studentId, studentName: snapshot.student?.name || studentId,
          className: snapshot.student?.className || snapshot.enrollment?.className || '',
          section: snapshot.student?.section || snapshot.enrollment?.section || '',
          billingPeriod: a.period, monthlyFeePaise: row.feePaise, dueDate: row.dueDate, actorId: user.internalUserId,
        });
      }
    }
  }
  const { data, error } = await supabase.rpc('record_counter_payment_v2', {
    p_school_id: effectiveSchoolId, p_student_id: studentId,
    p_student_name: snapshot.student?.name || studentId,
    p_class_name: snapshot.student?.className || snapshot.enrollment?.className || '',
    p_amount_paise: amountPaise, p_allocations: allocations || [], p_allow_unallocated_only: allowUnallocatedOnly,
    p_payment_mode: String(body.paymentMode || 'cash'), p_reference_utr: String(body.referenceUtr || '').slice(0,120),
    p_idempotency_key: idempotencyKey, p_actor_id: user.internalUserId,
    p_actor_name: user.displayName || user.email || user.role, p_actor_role: user.role,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  const syncedOutstandingPaise = await syncLegacyStudentFeeDue(supabase, effectiveSchoolId, studentId).catch(() => null);
  const after = await getStudentFinancialSnapshot(supabase, effectiveSchoolId, studentId).catch(() => null);
  return NextResponse.json({ ...(data as object), syncedOutstandingPaise, feeDto: after?.dto || null }, { status: 201 });
}
