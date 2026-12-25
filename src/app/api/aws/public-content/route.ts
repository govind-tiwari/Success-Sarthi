import { NextResponse } from 'next/server';
import { resolveAppEnvironment } from '@/lib/config/environment';

export async function GET() {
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
      { items: [], configured: false, message: 'AWS AppSync endpoint is not configured yet.' },
      { status: 200 }
    );
  }
  return NextResponse.json({
    items: [],
    configured: true,
    endpoint,
    region: process.env.AWS_REGION || 'ap-south-1',
  });
}
