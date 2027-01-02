import { after, NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import {
  getStudentRecordFromErp,
  parseNonNegativeIntPaise,
  requireFeeStaff,
  syncLegacyStudentFeeDue,
} from '@/lib/server/fees';
import { notifyPaymentVerified } from '@/lib/server/notificationTriggers';
import { parseAllocationInputs } from '@/lib/fees/dto';

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const { id: rawId } = await context.params;
  const submissionId = decodeURIComponent(rawId || '').trim();
  if (!submissionId) {
    return NextResponse.json({ error: 'Submission id is required.' }, { status: 400 });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const schoolId = getAuthorizedSchoolId(
    typeof body.schoolId === 'string' ? body.schoolId : undefined
  );
  const authCheck = await requireFeeStaff(supabase, req, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const user = authCheck.user;
  const effectiveSchoolId = user.impersonation?.schoolId || schoolId;

  // Fetch submission to default verifiedAmountPaise if omitted
  const { data: subRow, error: subErr } = await supabase
    .from('fee_payment_submissions')
    .select('id, student_id, student_name, submitted_amount_paise, status, requested_allocations, selected_periods, quoted_discount_paise')
    .eq('school_id', effectiveSchoolId)
    .eq('id', submissionId)
    .maybeSingle();

  if (subErr || !subRow) {
    return NextResponse.json({ error: 'Payment submission not found.' }, { status: 404 });
  }

  const verifiedAmountPaise =
    body.verifiedAmountPaise !== undefined && body.verifiedAmountPaise !== null
      ? parseNonNegativeIntPaise(body.verifiedAmountPaise)
      : Math.max(0, Math.trunc(Number(subRow.submitted_amount_paise || 0)));

  if (verifiedAmountPaise === null) {
    return NextResponse.json(
      { error: 'verifiedAmountPaise must be a non-negative integer in paise.' },
      { status: 400 }
    );
  }

  // Explicit per-month allocations: admin-stated, else payer-requested.
  // Never auto-allocate across all unpaid months.
  const allocations = body.allocations !== undefined
    ? parseAllocationInputs(body.allocations)
    : parseAllocationInputs(subRow.requested_allocations);
  const allowUnallocatedOnly = body.allowUnallocatedOnly === true;
  if (body.allocations !== undefined && !allocations) {
    return NextResponse.json({ error: 'allocations must list explicit {period, amountPaise} per month.' }, { status: 400 });
  }
  if (!allocations && !allowUnallocatedOnly) {
    return NextResponse.json({ error: 'Explicit per-month allocation amounts are required to verify (or set allowUnallocatedOnly for advance-only).' }, { status: 400 });
  }
  if (verifiedAmountPaise !== null && verifiedAmountPaise <= 0) {
    return NextResponse.json({ error: 'verifiedAmountPaise must be positive.' }, { status: 400 });
  }
  const actorName = user.displayName || user.email || user.role;
  const { data: rpcResult, error: rpcError } = await supabase.rpc('verify_payment_submission_v2', {
    p_school_id: effectiveSchoolId,
    p_submission_id: submissionId,
    p_verified_amount_paise: verifiedAmountPaise,
    p_allocations: allocations || [],
    p_allow_unallocated_only: allowUnallocatedOnly,
    p_actor_id: user.internalUserId,
    p_actor_name: actorName,
    p_actor_role: user.role,
    p_idempotency_key: typeof body.idempotencyKey === 'string' ? body.idempotencyKey.slice(0,128) : `verify:${submissionId}`,
  });

  if (rpcError) {
    const msg = rpcError.message || 'Failed to verify payment submission.';
    const status = /not found/i.test(msg)
      ? 404
      : /already verified|already rejected/i.test(msg)
        ? 409
        : 400;
    return NextResponse.json({ error: msg }, { status });
  }

  const result = (rpcResult || {}) as {
    submissionId: string;
    studentId: string;
    status: string;
    receiptId: string;
    receiptNumber: string;
    verifiedAmountPaise: number;
    allocatedPaise: number;
    advanceCreditPaise: number;
    allocations: unknown[];
  };

  // Sync legacy feeDue synchronously so UI reads immediately reflect updated balance
  const syncedOutstandingPaise = await syncLegacyStudentFeeDue(
    supabase,
    effectiveSchoolId,
    result.studentId || String(subRow.student_id)
  );

  after(async () => {
    const student = await getStudentRecordFromErp(
      supabase,
      effectiveSchoolId,
      result.studentId || String(subRow.student_id)
    ).catch(() => null);
    await notifyPaymentVerified(supabase, {
      schoolId: effectiveSchoolId,
      submissionId: result.submissionId || submissionId,
      receiptId: result.receiptId,
      receiptNumber: result.receiptNumber,
      studentId: result.studentId || String(subRow.student_id),
      studentName: student?.name || String(subRow.student_name || subRow.student_id),
      verifiedAmountPaise: Number(result.verifiedAmountPaise || verifiedAmountPaise),
      advanceCreditPaise: Number(result.advanceCreditPaise || 0),
      actorId: user.internalUserId,
      actorName,
    }).catch(() => {});
  });

  return NextResponse.json({
    ...result,
    syncedOutstandingPaise,
  });
}
