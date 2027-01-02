import { NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import { requireFeeAdmin, syncLegacyStudentFeeDue, getStudentFinancialSnapshot } from '@/lib/server/fees';
import { parseAllocationInputs } from '@/lib/fees/dto';

/** Admin explicitly applies identifiable unallocated advance to month(s). */
export async function POST(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const schoolId = getAuthorizedSchoolId(typeof body.schoolId === 'string' ? body.schoolId : undefined);
  const auth = await requireFeeAdmin(supabase, req, schoolId);
  if (auth.errorResponse || !auth.user) return auth.errorResponse!;
  const user = auth.user; const effectiveSchoolId = user.impersonation?.schoolId || schoolId;
  const studentId = String(body.studentId || '').trim();
  const sourceSubmissionId = String(body.sourceSubmissionId || '').trim();
  const reason = String(body.reason || '').trim().slice(0, 500);
  const allocations = parseAllocationInputs(body.allocations);
  if (!studentId || !sourceSubmissionId || !reason || !allocations) {
    return NextResponse.json({ error: 'studentId, sourceSubmissionId, reason and explicit allocations[] are required.' }, { status: 400 });
  }
  const { data, error } = await supabase.rpc('apply_advance_payment', {
    p_school_id: effectiveSchoolId, p_student_id: studentId, p_source_submission_id: sourceSubmissionId,
    p_allocations: allocations, p_reason: reason, p_actor_id: user.internalUserId,
    p_actor_name: user.displayName || user.email || user.role, p_actor_role: user.role,
    p_idempotency_key: typeof body.idempotencyKey === 'string' ? body.idempotencyKey.slice(0,128) : null,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  const syncedOutstandingPaise = await syncLegacyStudentFeeDue(supabase, effectiveSchoolId, studentId).catch(() => null);
  const snapshot = await getStudentFinancialSnapshot(supabase, effectiveSchoolId, studentId).catch(() => null);
  return NextResponse.json({ ...(data as object), syncedOutstandingPaise, feeDto: snapshot?.dto || null });
}
