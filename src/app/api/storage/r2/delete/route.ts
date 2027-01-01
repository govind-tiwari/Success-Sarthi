import { NextResponse } from 'next/server';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { isSuperAdminRole, normalizeRole } from '@/lib/auth/permissions';
import {
  getServerSupabaseForUat,
  requireStaffOrAdmin,
} from '@/lib/server/auth';
import { getAwsS3StorageClient, getR2StorageClient } from '@/lib/server/storageClient';

const OWNER_ONLY_FOLDERS = new Set(['banners', 'gallery', 'catalog', 'svg-studio', 'logo', 'payment-proofs']);
const STAFF_FOLDERS = new Set(['receipts', 'students', 'staff', 'certificates', 'admissions', 'payment-qr']);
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

    const r2Cfg = getR2StorageClient();
    if (r2Cfg) {
      await r2Cfg.client.send(new DeleteObjectCommand({ Bucket: r2Cfg.bucket, Key: trimmedKey }));
      return NextResponse.json({ ok: true, deleted: true, key: trimmedKey, mode: 'cloudflare-r2' });
    }

    const s3Cfg = getAwsS3StorageClient();
    if (s3Cfg) {
      await s3Cfg.client.send(new DeleteObjectCommand({ Bucket: s3Cfg.bucket, Key: trimmedKey }));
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
