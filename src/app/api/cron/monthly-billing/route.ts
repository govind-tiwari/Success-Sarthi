import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { listPeriodsBetween } from '@/lib/fees/engine';
import { getServerSupabaseForUat } from '@/lib/server/auth';
import {
  currentBillingPeriodIso,
  getBillingSettings,
  listAllSchoolIds,
  syncLegacyFeeDueForStudents,
  fetchAllRows,
} from '@/lib/server/fees';
import { notifyMonthlyInvoiceGenerated } from '@/lib/server/notificationTriggers';

function isAuthorizedCronRequest(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return false;
  const provided = authHeader.slice(7).trim();
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function runMonthlyBillingCron(req: Request) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized cron request.' }, { status: 401 });
  }

  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const targetPeriod = currentBillingPeriodIso();
  const schoolIds = await listAllSchoolIds(supabase);

  const summary: Array<{
    schoolId: string;
    skipped: boolean;
    reason?: string;
    periodsProcessed: string[];
    totalCreated: number;
    totalSkipped: number;
    totalPaise: number;
  }> = [];

  for (const schoolId of schoolIds) {
    const settings = await getBillingSettings(supabase, schoolId);
    if (!settings.autoGenerateMonthly) {
      summary.push({
        schoolId,
        skipped: true,
        reason: 'auto_generate_monthly disabled',
        periodsProcessed: [],
        totalCreated: 0,
        totalSkipped: 0,
        totalPaise: 0,
      });
      continue;
    }

    // Determine earliest active enrollment start_period to catch up any missed months
    const { data: earliestRows } = await supabase
      .from('student_fee_enrollments')
      .select('start_period')
      .eq('school_id', schoolId)
      .eq('is_active', true)
      .eq('status', 'active')
      .order('start_period', { ascending: true })
      .limit(1);

    const earliest = earliestRows?.[0]?.start_period
      ? String(earliestRows[0].start_period)
      : targetPeriod;

    const periods = listPeriodsBetween(earliest, targetPeriod); // all missed months, no silent cap
    const periodErrors: Array<{ period: string; error: string }> = [];

    let totalCreated = 0;
    let totalSkipped = 0;
    let totalPaise = 0;

    for (const period of periods) {
      const { data, error } = await supabase.rpc('generate_monthly_invoices', {
        p_school_id: schoolId,
        p_period: period,
        p_dry_run: false,
      });

      if (error) { periodErrors.push({ period, error: error.message }); continue; }

      const r = (data || {}) as Record<string, unknown>;
      const createdCount = Math.max(0, Math.trunc(Number(r.createdCount || 0)));
      const skippedCount = Math.max(0, Math.trunc(Number(r.skippedCount || 0)));
      const periodPaise = Math.max(0, Math.trunc(Number(r.totalPaise || 0)));

      totalCreated += createdCount;
      totalSkipped += skippedCount;
      totalPaise += periodPaise;

      if (createdCount > 0) {
        await notifyMonthlyInvoiceGenerated(supabase, {
          schoolId,
          period,
          createdCount,
          totalPaise: periodPaise,
          actorId: 'system:monthly-billing-cron',
          actorName: 'Monthly Billing Cron',
        }).catch(() => {});
      }
    }

    // Month rollover makes the new current month due for every active
    // student and keeps inactive balances visible: re-sync legacy feeDue
    // from the ledger for all enrolled students, with no silent cap,
    // whether or not invoice generation created rows.
    {
      const enrollments = await fetchAllRows<{ student_id: string }>('student_fee_enrollments', (from, to) =>
        supabase.from('student_fee_enrollments').select('student_id').eq('school_id', schoolId).range(from, to) as any);
      const studentIds = enrollments.map((e) => String(e.student_id || '')).filter(Boolean);
      await syncLegacyFeeDueForStudents(supabase, schoolId, studentIds);
    }

    summary.push({
      schoolId,
      skipped: false,
      periodsProcessed: periods,
      totalCreated,
      totalSkipped,
      totalPaise,
      periodErrors,
    } as typeof summary[number]);
  }

  return NextResponse.json({
    ok: true,
    targetPeriod,
    schoolsProcessed: summary.length,
    summary,
  });
}

export async function GET(req: Request) {
  return runMonthlyBillingCron(req);
}

export async function POST(req: Request) {
  return runMonthlyBillingCron(req);
}
