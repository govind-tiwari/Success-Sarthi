import { NextResponse } from 'next/server';
import { resolveAppEnvironment } from '@/lib/config/environment';

export async function POST(req: Request) {
  const appEnv = resolveAppEnvironment();
  if (appEnv === 'uat') {
    return NextResponse.json(
      { error: 'AWS backend route is disabled in UAT. Use Supabase.' },
      { status: 403 }
    );
  }
  const endpoint = process.env.AWS_APPSYNC_ENDPOINT || process.env.NEXT_PUBLIC_AWS_APPSYNC_ENDPOINT;
  if (!endpoint) {
    return NextResponse.json(
      {
        error:
          'AWS Production backend is not deployed yet. Complete AWS project activation and deploy amplify/backend.ts first.',
      },
      { status: 503 }
    );
  }
  return NextResponse.json(
    {
      ok: false,
      error: 'AWS Amplify Data admission mutation is not implemented yet.',
    },
    { status: 501 }
  );
}
