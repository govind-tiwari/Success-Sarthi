import { NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import { requireFeeStaff } from '@/lib/server/fees';
import { smsStatusDiagnostics } from '@/lib/server/sms';

export const dynamic = 'force-dynamic';

/**
 * Staff-only SMS configuration diagnosis for the fee-reminder modal
 * (web + Android parity). Returns booleans and the NAMES of missing
 * server settings only — never the API key, from number, signing key,
 * webhook URL, or any other value.
 */
export async function GET(req: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const url = new URL(req.url);
  const schoolId = getAuthorizedSchoolId(url.searchParams.get('schoolId'));
  const authCheck = await requireFeeStaff(supabase, req, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  return NextResponse.json(
    { ok: true, ...smsStatusDiagnostics() },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
