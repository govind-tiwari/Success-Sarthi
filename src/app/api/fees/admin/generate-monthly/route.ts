import { after, NextResponse } from 'next/server';
import { listPeriodsBetween } from '@/lib/fees/engine';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import {
  currentBillingPeriodIso,
  isValidBillingPeriod,
  recordBillingAuditLog,
  requireFeeAdmin,
  syncLegacyFeeDueForStudents,
  fetchAllRows,
} from '@/lib/server/fees';
import { notifyMonthlyInvoiceGenerated } from '@/lib/server/notificationTriggers';

export async function POST(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const schoolId = getAuthorizedSchoolId(
    typeof body.schoolId === 'string' ? body.schoolId : undefined
  );
  const authCheck = await requireFeeAdmin(supabase, req, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const user = authCheck.user;
  const effectiveSchoolId = user.impersonation?.schoolId || schoolId;
  const dryRun = Boolean(body.dryRun);

  const defaultPeriod = currentBillingPeriodIso();
  const targetPeriod = body.period ? String(body.period).trim() : defaultPeriod;
  if (!isValidBillingPeriod(targetPeriod)) {
    return NextResponse.json({ error: 'period must be in YYYY-MM format.' }, { status: 400 });
  }

  let periods: string[] = [targetPeriod];
  if (body.startPeriod !== undefined && body.startPeriod !== null && body.startPeriod !== '') {
    const startPeriod = String(body.startPeriod).trim();
    if (!isValidBillingPeriod(startPeriod)) {
      return NextResponse.json({ error: 'startPeriod must be in YYYY-MM format.' }, { status: 400 });
    }
    const endPeriod = body.endPeriod ? String(body.endPeriod).trim() : targetPeriod;
    if (!isValidBillingPeriod(endPeriod)) {
      return NextResponse.json({ error: 'endPeriod must be in YYYY-MM format.' }, { status: 400 });
    }
    periods = listPeriodsBetween(startPeriod, endPeriod);
    if (periods.length === 0) {
      return NextResponse.json({ error: 'startPeriod must be <= endPeriod.' }, { status: 400 });
    }
    if (periods.length > 24) {
      return NextResponse.json({ error: 'Maximum catch-up range is 24 months per request.' }, { status: 400 });
    }
  }

  const results: Array<{
    period: string;
    dryRun: boolean;
    createdCount: number;
    skippedCount: number;
    totalPaise: number;
  }> = [];

  let totalCreated = 0;
  let totalSkipped = 0;
  let totalPaise = 0;

  for (const period of periods) {
    const { data, error } = await supabase.rpc('generate_monthly_invoices', {
      p_school_id: effectiveSchoolId,
      p_period: period,
      p_dry_run: dryRun,
    });

    if (error) {
      return NextResponse.json(
        { error: error.message || `Failed to generate invoices for ${period}.` },
        { status: 500 }
      );
    }

    const r = (data || {}) as Record<string, unknown>;
    const createdCount = Math.max(0, Math.trunc(Number(r.createdCount || 0)));
    const skippedCount = Math.max(0, Math.trunc(Number(r.skippedCount || 0)));
    const periodPaise = Math.max(0, Math.trunc(Number(r.totalPaise || 0)));

    results.push({
      period, dryRun, createdCount, skippedCount, totalPaise: periodPaise,
      wouldCreateCount: Math.max(0, Math.trunc(Number(r.wouldCreateCount || 0))),
      unknownFeeCount: Math.max(0, Math.trunc(Number(r.unknownFeeCount || 0))),
      zeroFeeCount: Math.max(0, Math.trunc(Number(r.zeroFeeCount || 0))),
      voidExistingCount: Math.max(0, Math.trunc(Number(r.voidExistingCount || 0))),
    } as typeof results[number]);

    totalCreated += createdCount;
    totalSkipped += skippedCount;
    totalPaise += periodPaise;
  }

  if (!dryRun) {
    // Re-sync legacy feeDue from the month-wise ledger for EVERY enrolled
    // student (including inactive; no silent cap), even when no invoice
    // was created: a new current month is due whether or not generation
    // produced a row.
    after(async () => {
      const enrollments = await fetchAllRows<{ student_id: string }>('student_fee_enrollments', (from, to) =>
        supabase.from('student_fee_enrollments').select('student_id').eq('school_id', effectiveSchoolId).range(from, to) as any);
      const studentIds = enrollments.map((e) => String(e.student_id || '')).filter(Boolean);

      await Promise.allSettled([
        syncLegacyFeeDueForStudents(supabase, effectiveSchoolId, studentIds),
        recordBillingAuditLog(supabase, {
          schoolId: effectiveSchoolId,
          actorId: user.internalUserId,
          actorName: user.displayName || user.email || user.role,
          actorRole: user.role,
          action: 'invoices.monthly_generated_manual',
          entityType: 'fee_invoice_batch',
          entityId: periods.join(','),
          metadata: { totalCreated, totalSkipped, totalPaise },
        }),
        ...results
          .filter((r) => r.createdCount > 0)
          .map((r) =>
            notifyMonthlyInvoiceGenerated(supabase, {
              schoolId: effectiveSchoolId,
              period: r.period,
              createdCount: r.createdCount,
              totalPaise: r.totalPaise,
              studentIds,
              actorId: user.internalUserId,
              actorName: user.displayName || user.email || user.role,
            })
          ),
      ]);
    });
  }

  return NextResponse.json({
    schoolId: effectiveSchoolId,
    dryRun,
    periods,
    totalCreated,
    totalSkipped,
    totalPaise,
    results,
  });
}
