import { NextResponse } from 'next/server';
import { assertEnvironmentIsolation, getPublicEnvironment } from '@/lib/config/environment';

export async function GET() {
  try {
    const isolation = assertEnvironmentIsolation();
    const pub = getPublicEnvironment();
    return NextResponse.json({
      ok: true,
      appEnv: isolation.appEnv,
      backendProvider: isolation.backendProvider,
      authProvider: pub.authProvider,
      storageProvider: pub.storageProvider,
      schoolId: pub.schoolId,
      region: pub.awsRegion ?? null,
      warnings: isolation.warnings,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : 'Environment isolation check failed.';
    const safeError = rawMsg
      .replace(/forbidden Supabase variables:\s*[^.]+/i, 'forbidden cross-environment configuration detected')
      .replace(/AWS production credentials:\s*[^.]+/i, 'unexpected cross-environment credentials detected');
    return NextResponse.json(
      {
        ok: false,
        error: safeError,
      },
      { status: 500 }
    );
  }
}
