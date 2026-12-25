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
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : 'Environment isolation check failed.',
      },
      { status: 500 }
    );
  }
}
