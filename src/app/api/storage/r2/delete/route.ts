import { NextResponse } from 'next/server';
import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { isSuperAdminRole, normalizeRole } from '@/lib/auth/permissions';
import { resolveAppEnvironment } from '@/lib/config/environment';
import {
  getServerSupabaseForUat,
  requireStaffOrAdmin,
} from '@/lib/server/auth';

const OWNER_ONLY_FOLDERS = new Set(['banners', 'gallery', 'catalog', 'svg-studio', 'logo']);
const STAFF_FOLDERS = new Set(['receipts', 'students', 'certificates', 'admissions']);
const HOMEWORK_FOLDERS = new Set(['homework']);

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const { key } = body ?? {};
    const trimmedKey = typeof key === 'string' ? key.trim() : '';
    const segments = trimmedKey.split('/');
    const keySchoolId = segments[0]?.trim() || '';
    const folder = segments[1]?.trim() || '';
    if (
      !trimmedKey ||
      trimmedKey.includes('..') ||
      trimmedKey.includes('\\') ||
      trimmedKey.includes('\0') ||
      trimmedKey.startsWith('/') ||
      segments.length < 3 ||
      !keySchoolId ||
      !folder
    ) {
      return NextResponse.json({ error: 'Valid scoped object key is required.' }, { status: 400 });
    }

    const { supabase, errorResponse } = getServerSupabaseForUat();
    if (errorResponse || !supabase) return errorResponse!;

    const authCheck = await requireStaffOrAdmin(supabase, req, keySchoolId);
    if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

    const user = authCheck.user;
    const isSuper = isSuperAdminRole(user.role);
    const userSchoolId = user.impersonation?.schoolId || keySchoolId;
    if (!isSuper && userSchoolId !== keySchoolId) {
      return NextResponse.json({ error: 'Object key does not match your school scope.' }, { status: 403 });
    }

    const normRole = normalizeRole(user.role);
    if (!normRole || normRole === 'parent') {
      return NextResponse.json(
        { error: 'Staff or administrator privileges are required to delete storage objects.' },
        { status: 403 }
      );
    }

    if (OWNER_ONLY_FOLDERS.has(folder)) {
      if (!isSuper && normRole !== 'owner') {
        return NextResponse.json(
          { error: `Only Owner or Super Admin can delete files from "${folder}".` },
          { status: 403 }
        );
      }
    } else if (STAFF_FOLDERS.has(folder)) {
      if (!isSuper && normRole !== 'owner' && normRole !== 'executive' && normRole !== 'staff') {
        return NextResponse.json(
          { error: `Your role (${user.role}) cannot delete files from "${folder}".` },
          { status: 403 }
        );
      }
    } else if (HOMEWORK_FOLDERS.has(folder)) {
      if (
        !isSuper &&
        normRole !== 'owner' &&
        normRole !== 'executive' &&
        normRole !== 'staff' &&
        normRole !== 'teacher'
      ) {
        return NextResponse.json(
          { error: `Your role (${user.role}) cannot delete files from "${folder}".` },
          { status: 403 }
        );
      }
    } else {
      return NextResponse.json({ error: `Deleting from folder "${folder}" is not permitted.` }, { status: 403 });
    }

    const appEnv = resolveAppEnvironment();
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
