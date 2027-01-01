import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getServerSupabaseForUat } from '@/lib/server/auth';
import { listAllSchoolIds } from '@/lib/server/fees';
import { isNoticeSchedulerEnabled, processDueScheduledNotices } from '@/lib/server/noticeDispatch';

/**
 * Due scheduled-notice dispatcher.
 *
 * Safety (phase 4):
 * - Protected by CRON_SECRET bearer auth, fails closed when unset.
 * - Default-off kill switch: real dispatch only when
 *   NOTICE_SCHEDULER_ENABLED=true. Until then every call is a dry-run
 *   backlog report, so a scheduler can be wired and reviewed safely.
 * - GET is always a dry-run backlog report. POST ?dryRun=true is also a
 *   report. Only POST without dryRun can dispatch, and only when enabled.
 * - No production schedule is enabled by this code.
 */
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

async function run(req: Request, dryRun: boolean) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized cron request.' }, { status: 401 });
  }
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const enabled = isNoticeSchedulerEnabled();
  const schoolIds = await listAllSchoolIds(supabase);
  const results = [];
  for (const schoolId of schoolIds) {
    const summary = await processDueScheduledNotices(supabase, { schoolId, dryRun });
    results.push({ schoolId, ...summary });
  }
  return NextResponse.json(
    { ok: true, enabled, dryRun: dryRun || !enabled, results },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: Request) {
  const dryRun = new URL(req.url).searchParams.get('dryRun') === 'true';
  return run(req, dryRun);
}

export async function GET(req: Request) {
  return run(req, true);
}
