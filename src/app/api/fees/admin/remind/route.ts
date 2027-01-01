import { after, NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import {
  getStudentRecordFromErp,
  isValidBillingPeriod,
  recordBillingAuditLog,
  requireFeeStaff,
  todayDateIso,
} from '@/lib/server/fees';
import { notifyPaymentReminder } from '@/lib/server/notificationTriggers';
import { dispatchResendEmail } from '@/lib/server/policy';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractRecipientEmail(student: unknown): string | null {
  if (!student || typeof student !== 'object') return null;
  const record = student as Record<string, unknown>;
  for (const key of ['guardianEmail', 'parentEmail', 'email']) {
    const candidate = typeof record[key] === 'string' ? record[key].trim() : '';
    if (candidate && EMAIL_RE.test(candidate)) return candidate;
  }
  return null;
}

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

  const rawBillingPeriods = Array.isArray(body.billingPeriods) ? body.billingPeriods : [];
  const requestedPeriods = Array.from(
    new Set(rawBillingPeriods.map((p) => String(p || '').trim()).filter((p) => isValidBillingPeriod(p)))
  );
  if (rawBillingPeriods.length > 0 && requestedPeriods.length === 0) {
    return NextResponse.json(
      { error: 'billingPeriods must contain valid YYYY-MM billing periods.' },
      { status: 400 }
    );
  }

  const customMessage = typeof body.message === 'string' ? body.message.trim().slice(0, 400) : '';

  let invoiceQuery = supabase
    .from('fee_invoices')
    .select('billing_period, amount_due_paise, amount_paid_paise, status')
    .eq('school_id', effectiveSchoolId)
    .eq('student_id', studentId)
    .in('status', ['unpaid', 'partial'])
    .order('billing_period', { ascending: true });

  if (requestedPeriods.length > 0) {
    invoiceQuery = invoiceQuery.in('billing_period', requestedPeriods);
  }

  const [student, invoicesRes] = await Promise.all([
    getStudentRecordFromErp(supabase, effectiveSchoolId, studentId),
    invoiceQuery,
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
      {
        error:
          requestedPeriods.length > 0
            ? 'No pending unpaid fee invoices found for the selected billing periods.'
            : 'This student has no pending unpaid fee invoices.',
      },
      { status: 400 }
    );
  }

  const dedupeBucket = todayDateIso();
  const studentName = student?.name || studentId;
  const recipientEmail = extractRecipientEmail(student);
  const outstandingRupees = Math.round(outstandingPaise / 100);
  const periodsLabel = periods.join(', ');
  const emailBodyText =
    customMessage ||
    `Fee reminder for ${studentName}: ₹${outstandingRupees.toLocaleString('en-IN')} pending for ${periodsLabel}. Please pay via the Student Portal.`;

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

  after(async () => {
    const tasks: Promise<unknown>[] = [
      recordBillingAuditLog(supabase, {
        schoolId: effectiveSchoolId,
        actorId: user.internalUserId,
        actorName,
        actorRole: user.role,
        action: 'payment.reminder_sent',
        entityType: 'student',
        entityId: studentId,
        metadata: {
          outstandingPaise,
          periods,
          dedupeBucket,
          emailQueued: Boolean(recipientEmail),
        },
      }),
    ];

    if (recipientEmail) {
      const safeName = escapeHtml(studentName);
      const safePeriods = escapeHtml(periodsLabel);
      const safeMessage = escapeHtml(emailBodyText);
      const formattedAmount = `₹${outstandingRupees.toLocaleString('en-IN')}`;
      tasks.push(
        dispatchResendEmail({
          to: recipientEmail,
          subject: `Fee Payment Reminder — ${formattedAmount} (${studentName})`,
          text: `${emailBodyText}\n\nStudent: ${studentName}\nPending Periods: ${periodsLabel}\nAmount Due: ${formattedAmount}`,
          html: `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#1e293b">
            <h2 style="margin:0 0 12px;color:#0f172a">Fee Payment Reminder</h2>
            <p>${safeMessage}</p>
            <table style="border-collapse:collapse;margin-top:12px">
              <tr><td style="padding:4px 12px 4px 0;color:#64748b">Student</td><td style="padding:4px 0"><strong>${safeName}</strong></td></tr>
              <tr><td style="padding:4px 12px 4px 0;color:#64748b">Periods</td><td style="padding:4px 0">${safePeriods}</td></tr>
              <tr><td style="padding:4px 12px 4px 0;color:#64748b">Amount Due</td><td style="padding:4px 0"><strong>${formattedAmount}</strong></td></tr>
            </table>
          </div>`,
        })
      );
    }

    await Promise.allSettled(tasks);
  });

  return NextResponse.json({
    ok: true,
    studentId,
    outstandingPaise,
    periods,
    dedupeBucket,
    emailQueued: Boolean(recipientEmail),
  });
}
