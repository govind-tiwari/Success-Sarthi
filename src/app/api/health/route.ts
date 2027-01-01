import { NextResponse } from 'next/server';
import { assertEnvironmentIsolation, getPublicEnvironment } from '@/lib/config/environment';
import { getServerSupabaseForUat } from '@/lib/server/auth';

export async function GET(request: Request) {
  try {
    const isolation = assertEnvironmentIsolation();
    const pub = getPublicEnvironment();
    const { searchParams } = new URL(request.url);
    const shouldProbeDb = searchParams.get('probe') === 'db';

    let dbProbe: { ok: boolean; latencyMs: number; error?: string } | undefined;
    if (shouldProbeDb) {
      const dbStart = Date.now();
      try {
        const { supabase, errorResponse } = getServerSupabaseForUat();
        if (errorResponse || !supabase) {
          dbProbe = {
            ok: false,
            latencyMs: Date.now() - dbStart,
            error: 'Database client is not configured.',
          };
        } else {
          const { error } = await supabase
            .from('school_settings')
            .select('school_id')
            .limit(1);
          dbProbe = error
            ? { ok: false, latencyMs: Date.now() - dbStart, error: error.message }
            : { ok: true, latencyMs: Date.now() - dbStart };
        }
      } catch (err) {
        dbProbe = {
          ok: false,
          latencyMs: Date.now() - dbStart,
          error: err instanceof Error ? err.message : 'Database probe failed.',
        };
      }
    }

    return NextResponse.json(
      {
        ok: dbProbe ? dbProbe.ok : true,
        appEnv: isolation.appEnv,
        backendProvider: isolation.backendProvider,
        authProvider: pub.authProvider,
        storageProvider: pub.storageProvider,
        schoolId: pub.schoolId,
        region: pub.awsRegion ?? null,
        warnings: isolation.warnings,
        ...(dbProbe ? { dbProbe } : {}),
        timestamp: new Date().toISOString(),
      },
      {
        status: dbProbe && !dbProbe.ok ? 503 : 200,
        headers: dbProbe ? { 'Server-Timing': `db;dur=${dbProbe.latencyMs}` } : undefined,
      }
    );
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
