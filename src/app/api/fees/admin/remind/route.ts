import { createHash } from 'node:crypto';
import { after, NextResponse } from 'next/server';
import { normalizeAndDedupePhones } from '@/lib/fees/engine';
import {
  dispatchSmsWithOutbox,
  resolveSmsConfig,
  type SmsLifecycle,
} from '@/lib/server/sms';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import {
  getStudentFinancialSnapshot,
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

function extractStudentPhones(student: unknown): string[] {
  if (!student || typeof student !== 'object') return [];
  const record = student as Record<string, unknown>;
  const raw: string[] = [];
  if (Array.isArray(record.guardianPhones)) {
    for (const p of record.guardianPhones) {
      if (typeof p === 'string') raw.push(p);
    }
  }
  if (typeof record.guardianPhone === 'string') {
    raw.push(record.guardianPhone);
  }
  return normalizeAndDedupePhones(raw);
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

  const rawCustomMessage =
    typeof body.customMessage === 'string'
      ? body.customMessage
      : typeof body.message === 'string'
        ? body.message
        : '';
  const customMessage = rawCustomMessage.trim().slice(0, 1000);

  const channelsObj =
    body.channels && typeof body.channels === 'object'
      ? (body.channels as Record<string, unknown>)
      : {};
  const channels = {
    sms: channelsObj.sms === true,
    email: channelsObj.email !== undefined ? Boolean(channelsObj.email) : true,
    portal: channelsObj.portal !== undefined ? Boolean(channelsObj.portal) : true,
  };

  if (!channels.sms && !channels.email && !channels.portal) {
    return NextResponse.json(
      { error: 'At least one reminder channel (sms, email, or portal) must be enabled.' },
      { status: 400 }
    );
  }

  let selectedEmailOverride: string | null = null;
  if (body.selectedEmail !== undefined && body.selectedEmail !== null && String(body.selectedEmail).trim() !== '') {
    const candidate = String(body.selectedEmail).trim();
    if (!EMAIL_RE.test(candidate)) {
      return NextResponse.json({ error: 'selectedEmail must be a valid email address.' }, { status: 400 });
    }
    selectedEmailOverride = candidate;
  }

  // Outstanding from the authoritative month-wise ledger (including
  // months with no invoice), identical to portal/dashboard/APK.
  const [student, snapshot] = await Promise.all([
    getStudentRecordFromErp(supabase, effectiveSchoolId, studentId),
    getStudentFinancialSnapshot(supabase, effectiveSchoolId, studentId),
  ]);
  let outstandingPaise = 0;
  const periods: string[] = [];
  for (const row of snapshot.monthlyLedger?.rows || []) {
    if (requestedPeriods.length > 0 && !requestedPeriods.includes(row.period)) continue;
    if ((row.outstandingPaise ?? 0) > 0) {
      outstandingPaise += row.outstandingPaise || 0;
      periods.push(row.period);
    }
  }
  if (requestedPeriods.length === 0 && snapshot.monthlyLedger) {
    outstandingPaise = snapshot.summary.outstandingPaise;
  }
  const unknownRequested = (snapshot.monthlyLedger?.unknownFeePeriods || []).filter(
    (period) => requestedPeriods.length === 0 || requestedPeriods.includes(period)
  );
  if (unknownRequested.length > 0 && outstandingPaise <= 0) {
    return NextResponse.json(
      {
        error: `Historical fee for ${unknownRequested.join(', ')} is unknown; admin reconciliation is required before sending a reminder for that month.`,
        unknownFeePeriods: unknownRequested,
      },
      { status: 409 }
    );
  }

  if (outstandingPaise <= 0) {
    return NextResponse.json(
      {
        error:
          requestedPeriods.length > 0
            ? 'No pending unpaid fee found for the selected billing periods.'
            : 'This student has no pending unpaid fee.',
      },
      { status: 400 }
    );
  }

  const dedupeBucket = todayDateIso();
  const studentName = student?.name || studentId;
  const recipientEmail = selectedEmailOverride || extractRecipientEmail(student);
  const targetPhones =
    Array.isArray(body.selectedPhones) && body.selectedPhones.length > 0
      ? normalizeAndDedupePhones(body.selectedPhones.map((p) => String(p ?? '')))
      : extractStudentPhones(student);

  const outstandingRupees = Math.round(outstandingPaise / 100);
  const periodsLabel = periods.join(', ');
  const finalMessage =
    customMessage ||
    `Fee reminder for ${studentName}: ₹${outstandingRupees.toLocaleString('en-IN')} pending for ${periodsLabel}. Please pay via the Student Portal.`;

  // Dispatch portal/FCM notification when enabled
  let portalSent = false;
  if (channels.portal) {
    await notifyPaymentReminder(supabase, {
      schoolId: effectiveSchoolId,
      studentId,
      studentName,
      outstandingPaise,
      periods,
      customMessage: finalMessage,
      actorId: user.internalUserId,
      actorName,
      dedupeBucket,
    });
    portalSent = true;
  }

  // Send real HTML-escaped Resend email when enabled & valid email exists
  let emailStatus: 'sent' | 'failed' | 'skipped_unconfigured' | 'skipped_no_recipient' | 'disabled' =
    channels.email ? 'skipped_no_recipient' : 'disabled';
  let emailError: string | undefined;

  if (channels.email && recipientEmail) {
    const safeName = escapeHtml(studentName);
    const safePeriods = escapeHtml(periodsLabel);
    const safeMessage = escapeHtml(finalMessage);
    const formattedAmount = `₹${outstandingRupees.toLocaleString('en-IN')}`;
    const delivery = await dispatchResendEmail({
      to: recipientEmail,
      subject: `Fee Payment Reminder — ${formattedAmount} (${studentName})`,
      text: `${finalMessage}\n\nStudent: ${studentName}\nPending Periods: ${periodsLabel}\nAmount Due: ${formattedAmount}`,
      html: `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#1e293b">
        <h2 style="margin:0 0 12px;color:#0f172a">Fee Payment Reminder</h2>
        <p>${safeMessage}</p>
        <table style="border-collapse:collapse;margin-top:12px">
          <tr><td style="padding:4px 12px 4px 0;color:#64748b">Student</td><td style="padding:4px 0"><strong>${safeName}</strong></td></tr>
          <tr><td style="padding:4px 12px 4px 0;color:#64748b">Periods</td><td style="padding:4px 0">${safePeriods}</td></tr>
          <tr><td style="padding:4px 12px 4px 0;color:#64748b">Amount Due</td><td style="padding:4px 0"><strong>${formattedAmount}</strong></td></tr>
        </table>
      </div>`,
    });
    emailStatus = delivery.status;
    emailError = delivery.error;
  }

  // SMS goes through the gated provider layer. OFF/unconfigured by default:
  // recorded honestly as skipped_unconfigured, never faked as sent.
  // Acceptance by a provider is queued/accepted, not delivered.
  let smsResult: {
    status: SmsLifecycle | 'disabled';
    /** False when staff did not select SMS; status disabled then means not selected. */
    selected: boolean;
    recipients: string[];
    error?: string;
    /** Names of missing server settings when off/unconfigured (never values). */
    missing: string[];
    outboxRecorded: boolean;
    results?: Array<{
      recipient: string;
      status: SmsLifecycle;
      duplicate?: boolean;
      missing: string[];
    }>;
  } = {
    status: 'disabled',
    selected: false,
    recipients: targetPhones,
    // Channel not selected: no configuration diagnosis is claimed.
    missing: [],
    outboxRecorded: false,
  };

  if (channels.sms) {
    const smsRecipients = targetPhones.length > 0 ? targetPhones : [studentId];
    const results = [];
    for (const recipient of smsRecipients) {
      // Deterministic per day/student/recipient/message: a repeat reminder
      // the same day is deduplicated instead of double-sent or double-logged.
      const messageHash = createHash('sha256').update(finalMessage).digest('hex').slice(0, 16);
      results.push(
        await dispatchSmsWithOutbox(supabase, {
          schoolId: effectiveSchoolId,
          to: recipient,
          content: finalMessage,
          idempotencyKey: `fee_remind:${effectiveSchoolId}:${studentId}:${dedupeBucket}:${recipient}:${messageHash}`,
          eventType: 'billing.payment_reminder_sms',
          subject: 'Fee Payment Reminder (SMS)',
          payload: { studentId, studentName, periods, outstandingPaise },
        })
      );
    }
    const statuses = results.map((r) => r.status);
    const aggregate: SmsLifecycle = statuses.includes('delivered')
      ? 'delivered'
      : statuses.includes('sent')
        ? 'sent'
        : statuses.some((st) => ['accepted', 'queued', 'processing', 'pending'].includes(st))
          ? 'queued'
          : statuses.includes('failed')
            ? 'failed'
            : statuses.includes('expired')
              ? 'expired'
              : statuses[0] ?? 'skipped_unconfigured';
    const missing = Array.from(
      new Set(results.flatMap((r) => r.missing ?? []))
    );
    smsResult = {
      status: aggregate,
      selected: true,
      recipients: targetPhones,
      error: results.find((r) => r.error)?.error,
      // Fall back to the live config names if a duplicate/outbox path
      // reported disabled/skipped_unconfigured without them.
      missing:
        missing.length > 0 ||
        (aggregate !== 'disabled' && aggregate !== 'skipped_unconfigured')
          ? missing
          : [...resolveSmsConfig().missing],
      outboxRecorded: results.some((r) => r.outboxRecorded),
      results: results.map((r) => ({
        recipient: r.recipient ?? '',
        status: r.status,
        duplicate: r.duplicate,
        missing: [...(r.missing ?? [])],
      })),
    };
  }

  after(async () => {
    await recordBillingAuditLog(supabase, {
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
        channels,
        customMessage: finalMessage,
        recipientEmail: channels.email ? recipientEmail : null,
        emailStatus,
        emailError: emailError || null,
        portalSent,
        unknownFeePeriods: unknownRequested,
        sms: smsResult,
      },
    });
  });

  return NextResponse.json({
    ok: true,
    studentId,
    outstandingPaise,
    periods,
    dedupeBucket,
    message: finalMessage,
    channels,
    portalSent,
    emailQueued: emailStatus === 'sent',
    emailStatus,
    emailError: emailError || null,
    selectedEmail: channels.email ? recipientEmail : null,
    selectedPhones: targetPhones,
    // Warn-and-send-known: unknown historical months are excluded from
    // outstandingPaise/periods above and named here so web + Android can
    // banner them; fee rules themselves are unchanged.
    unknownFeePeriods: unknownRequested,
    sms: smsResult,
  });
}
