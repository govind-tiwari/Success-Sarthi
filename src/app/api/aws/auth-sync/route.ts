import { NextResponse } from 'next/server';
import { resolveAppEnvironment } from '@/lib/config/environment';

export async function POST(request: Request) {
  if (resolveAppEnvironment() === 'uat') {
    return NextResponse.json({ error: 'AWS auth-sync route is disabled in UAT.' }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as { kind?: string } | null;
  if (!body || (body.kind !== 'profile' && body.kind !== 'activity')) {
    return NextResponse.json({ error: 'Invalid auth-sync payload.' }, { status: 400 });
  }
  const endpoint = process.env.AWS_APPSYNC_ENDPOINT || process.env.NEXT_PUBLIC_AWS_APPSYNC_ENDPOINT;
  if (!endpoint) {
    return NextResponse.json(
      { error: 'AWS Production backend is not configured yet. Configure AWS_APPSYNC_ENDPOINT.' },
      { status: 503 }
    );
  }
  return NextResponse.json(
    { ok: true, syncedTo: ['aws-amplify'], message: 'Pending Amplify Data UserProfile/ActivityLog mutation wiring.' },
    { status: 202 }
  );
}
