import { NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import { parsePositiveIntPaise, parseNonNegativeIntPaise, requireFeeAdmin, syncLegacyStudentFeeDue, getStudentFinancialSnapshot } from '@/lib/server/fees';
import { parseAllocationInputs } from '@/lib/fees/dto';

/** Compensating refund/reversal. Original payment/receipt rows are preserved. */
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;
  const { id } = await context.params;
  const submissionId = decodeURIComponent(id || '').trim();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const schoolId = getAuthorizedSchoolId(typeof body.schoolId === 'string' ? body.schoolId : undefined);
  const auth = await requireFeeAdmin(supabase, req, schoolId);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;
  const user = auth.user; const effectiveSchoolId = user.impersonation?.schoolId || schoolId;
  const kind = String(body.kind || 'reversal');
  const amountPaise = parsePositiveIntPaise(body.amountPaise);
  const unallocatedPaise = body.unallocatedPaise === undefined ? 0 : parseNonNegativeIntPaise(body.unallocatedPaise);
  const reason = String(body.reason || '').trim().slice(0, 500);
  const allocations = body.allocations === undefined || (Array.isArray(body.allocations) && body.allocations.length === 0)
    ? [] : parseAllocationInputs(body.allocations);
  if (!submissionId || (kind !== 'reversal' && kind !== 'refund') || amountPaise === null || unallocatedPaise === null || !reason || allocations === null) {
    return NextResponse.json({ error: 'kind (reversal|refund), positive amountPaise, reason and explicit allocations/unallocatedPaise are required.' }, { status: 400 });
  }
  const { data, error } = await supabase.rpc('reverse_or_refund_payment', {
    p_school_id: effectiveSchoolId, p_submission_id: submissionId, p_amount_paise: amountPaise, p_kind: kind,
    p_allocations: allocations, p_unallocated_paise: unallocatedPaise, p_reason: reason,
    p_actor_id: user.internalUserId, p_actor_name: user.displayName || user.email || user.role, p_actor_role: user.role,
    p_idempotency_key: typeof body.idempotencyKey === 'string' ? body.idempotencyKey.slice(0,128) : null,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  const result = data as { studentId: string };
  const syncedOutstandingPaise = await syncLegacyStudentFeeDue(supabase, effectiveSchoolId, result.studentId).catch(() => null);
  const snapshot = await getStudentFinancialSnapshot(supabase, effectiveSchoolId, result.studentId).catch(() => null);
  return NextResponse.json({ ...(data as object), syncedOutstandingPaise, feeDto: snapshot?.dto || null });
}
