import { NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import {
  getStudentRecordFromErp,
  recordBillingAuditLog,
  requireFeeStaff,
  todayDateIso,
} from '@/lib/server/fees';
import { notifyPaymentReminder } from '@/lib/server/notificationTriggers';

export async function POST(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const schoolId = getAuthorizedSchoolId(
    typeof body.schoolId === 'string' ? body.schoolId : undefined
  );
  const authCheck = await requireFeeStaff(supabase, req, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const user = authCheck.user;
  const effectiveSchoolId = user.impersonation?.schoolId || schoolId;
  const actorName = user.displayName || user.email || user.role;

  const studentId = String(body.studentId || '').trim();
  if (!studentId) {
    return NextResponse.json({ error: 'studentId is required.' }, { status: 400 });
  }

  const customMessage = typeof body.message === 'string' ? body.message.trim().slice(0, 400) : '';

  const [student, invoicesRes] = await Promise.all([
    getStudentRecordFromErp(supabase, effectiveSchoolId, studentId),
    supabase
      .from('fee_invoices')
      .select('billing_period, amount_due_paise, amount_paid_paise, status')
      .eq('school_id', effectiveSchoolId)
      .eq('student_id', studentId)
      .in('status', ['unpaid', 'partial'])
      .order('billing_period', { ascending: true }),
  ]);

  let outstandingPaise = 0;
  const periods: string[] = [];
  for (const inv of invoicesRes.data || []) {
    const due = Math.max(0, Math.trunc(Number(inv.amount_due_paise || 0)));
    const paid = Math.max(0, Math.trunc(Number(inv.amount_paid_paise || 0)));
    if (due > paid) {
      outstandingPaise += due - paid;
      periods.push(String(inv.billing_period));
    }
  }

  if (outstandingPaise <= 0) {
    return NextResponse.json(
      { error: 'This student has no pending unpaid fee invoices.' },
      { status: 400 }
    );
  }

  const dedupeBucket = todayDateIso();
  const studentName = student?.name || studentId;

  await notifyPaymentReminder(supabase, {
    schoolId: effectiveSchoolId,
    studentId,
    studentName,
    outstandingPaise,
    periods,
    customMessage: customMessage || undefined,
    actorId: user.internalUserId,
    actorName,
    dedupeBucket,
  });

  await recordBillingAuditLog(supabase, {
    schoolId: effectiveSchoolId,
    actorId: user.internalUserId,
    actorName,
    actorRole: user.role,
    action: 'payment.reminder_sent',
    entityType: 'student',
    entityId: studentId,
    metadata: { outstandingPaise, periods, dedupeBucket },
  });

  return NextResponse.json({
    ok: true,
    studentId,
    outstandingPaise,
    periods,
    dedupeBucket,
  });
}
