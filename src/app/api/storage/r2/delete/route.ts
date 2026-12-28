import { NextResponse } from 'next/server';
import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { normalizeRole } from '@/lib/auth/permissions';
import { resolveAppEnvironment } from '@/lib/config/environment';
import {
  getServerSupabaseForUat,
  requireStaffOrAdmin,
  resolveAuthorizedUser,
  verifyFirebaseBearerToken,
} from '@/lib/server/auth';

export async function POST(req: Request) {
  try {
    const identity = await verifyFirebaseBearerToken(req);
    if (!identity) {
      return NextResponse.json({ error: 'Authentication required to delete files.' }, { status: 401 });
    }

    const configuredSchool = (process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').trim();
    const appEnv = resolveAppEnvironment();

    if (appEnv !== 'production') {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
      const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (supabaseUrl && serviceRoleKey) {
        const { supabase, errorResponse } = getServerSupabaseForUat();
        if (errorResponse || !supabase) return errorResponse!;
        const authCheck = await requireStaffOrAdmin(supabase, req, configuredSchool);
        if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;
        const authorized = await resolveAuthorizedUser(supabase, identity, configuredSchool);
        const normalizedRole = normalizeRole(authorized.role);
        if (!normalizedRole || normalizedRole === 'parent') {
          return NextResponse.json(
            { error: 'Staff or administrator privileges are required to delete storage objects.' },
            { status: 403 }
          );
        }
      }
    }

    const body = await req.json().catch(() => null);
    const { key } = body ?? {};
    const trimmedKey = typeof key === 'string' ? key.trim() : '';
    const schoolPrefix = `${configuredSchool}/`;
    if (
      !trimmedKey ||
      trimmedKey.includes('..') ||
      trimmedKey.includes('\\') ||
      trimmedKey.includes('\0') ||
      trimmedKey.startsWith('/') ||
      !trimmedKey.startsWith(schoolPrefix)
    ) {
      return NextResponse.json({ error: 'Valid scoped object key is required.' }, { status: 400 });
    }

    const accountId = process.env.R2_ACCOUNT_ID?.trim();
    const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
    const r2Bucket = process.env.R2_BUCKET_NAME?.trim() || 'success-sarthi-media';

    if (accountId && accessKeyId && secretAccessKey) {
      const client = new S3Client({
        region: 'auto',
        endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
        credentials: { accessKeyId, secretAccessKey },
      });
      await client.send(new DeleteObjectCommand({ Bucket: r2Bucket, Key: trimmedKey }));
      return NextResponse.json({ ok: true, deleted: true, key: trimmedKey, mode: 'cloudflare-r2' });
    }

    const s3Bucket = process.env.AWS_S3_BUCKET?.trim();
    if (appEnv === 'production' && s3Bucket) {
      const s3 = new S3Client({ region: process.env.AWS_REGION || 'ap-south-1' });
      await s3.send(new DeleteObjectCommand({ Bucket: s3Bucket, Key: trimmedKey }));
      return NextResponse.json({ ok: true, deleted: true, key: trimmedKey, mode: 'aws-s3' });
    }

    return NextResponse.json({
      ok: true,
      deleted: false,
      key: trimmedKey,
      mode: 'prototype-local',
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to delete storage object.' },
      { status: 500 }
    );
  }
}
