import { NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import {
  getBillingSettings,
  mapFeePaymentAllocation,
  mapFeeReceipt,
  requireFeeStaff,
} from '@/lib/server/fees';
import { resolveStudentAccessContext } from '@/lib/server/studentAuth';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const { id: rawId } = await context.params;
  const receiptId = decodeURIComponent(rawId || '').trim();
  if (!receiptId) {
    return NextResponse.json({ error: 'Receipt id is required.' }, { status: 400 });
  }

  const url = new URL(req.url);
  const requestedSchool = getAuthorizedSchoolId(url.searchParams.get('schoolId'));

  let schoolId: string;
  let restrictToStudentId: string | null = null;

  const studentCtx = await resolveStudentAccessContext(supabase, req);
  if (studentCtx) {
    if (studentCtx.mustChangePassword) {
      return NextResponse.json(
        { error: 'Please change your default password before viewing receipts.' },
        { status: 403 }
      );
    }
    schoolId = studentCtx.schoolId;
    restrictToStudentId = studentCtx.studentId;
  } else {
    const authCheck = await requireFeeStaff(supabase, req, requestedSchool);
    if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;
    schoolId = authCheck.user.impersonation?.schoolId || requestedSchool;
  }

  const { data: receiptRow, error: receiptErr } = await supabase
    .from('fee_receipts')
    .select('*')
    .eq('school_id', schoolId)
    .eq('id', receiptId)
    .maybeSingle();

  if (receiptErr || !receiptRow) {
    return NextResponse.json({ error: 'Receipt not found.' }, { status: 404 });
  }

  const receipt = mapFeeReceipt(receiptRow as Record<string, unknown>);
  if (restrictToStudentId && receipt.studentId !== restrictToStudentId) {
    return NextResponse.json({ error: 'You are not authorized to view this receipt.' }, { status: 403 });
  }

  const [allocRes, settings] = await Promise.all([
    supabase
      .from('fee_payment_allocations')
      .select('*')
      .eq('school_id', schoolId)
      .eq('submission_id', receipt.submissionId)
      .order('billing_period', { ascending: true }),
    getBillingSettings(supabase, schoolId),
  ]);

  const allocations = (allocRes.data || []).map((r) =>
    mapFeePaymentAllocation(r as Record<string, unknown>)
  );

  return NextResponse.json({
    receipt,
    allocations,
    schoolSettings: {
      schoolId: settings.schoolId,
      currency: settings.currency,
      upiId: settings.upiId,
      upiPayeeName: settings.upiPayeeName,
      bankName: settings.bankName,
    },
  });
}
