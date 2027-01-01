import { NextResponse } from 'next/server';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { isSuperAdminRole, normalizeRole } from '@/lib/auth/permissions';
import { getServerSupabaseForUat, requireStaffOrAdmin, verifyFirebaseBearerToken } from '@/lib/server/auth';
import { isPublicR2Key, signPublicR2UrlServer } from '@/lib/server/publicMedia';
import { getAwsS3StorageClient, getR2StorageClient } from '@/lib/server/storageClient';
import { resolveStudentAccessContext } from '@/lib/server/studentAuth';

const STUDENT_SAFE_FOLDERS = new Set([
  'homework',
  'gallery',
  'banners',
  'catalog',
  'logo',
  'notices',
  'academics',
  'payment-qr',
]);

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

    // Public school website folders (banners, gallery, catalog, logo) are intentionally readable
    // by anonymous visitors so logged-out and logged-in users see identical media.
    if (isPublicR2Key(trimmedKey)) {
      const publicUrl = await signPublicR2UrlServer(trimmedKey, 3600);
      if (publicUrl) {
        return NextResponse.json(
          { downloadUrl: publicUrl, expiresIn: 3600, mode: 'cloudflare-r2' },
          { headers: { 'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600' } }
        );
      }

      const s3Cfg = getAwsS3StorageClient();
      if (s3Cfg) {
        const command = new GetObjectCommand({
          Bucket: s3Cfg.bucket,
          Key: trimmedKey,
          ResponseCacheControl: 'public, max-age=300, stale-while-revalidate=3600',
        });
        const downloadUrl = await getSignedUrl(s3Cfg.client, command, { expiresIn: 3600 });
        return NextResponse.json(
          { downloadUrl, expiresIn: 3600, mode: 'aws-s3' },
          { headers: { 'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600' } }
        );
      }

      return NextResponse.json({ error: 'Object storage credentials are not configured.' }, { status: 503 });
    }

    const { supabase, errorResponse } = getServerSupabaseForUat();
    if (errorResponse || !supabase) return errorResponse!;

    const identity = await verifyFirebaseBearerToken(req);
    const studentCtx = await resolveStudentAccessContext(supabase, req);
    if (!identity && !studentCtx) {
      return NextResponse.json({ error: 'Authentication required to download files.' }, { status: 401 });
    }

    if (studentCtx && (!identity || studentCtx.mode === 'impersonation')) {
      if (studentCtx.schoolId !== keySchoolId) {
        return NextResponse.json({ error: 'Object key does not match student school scope.' }, { status: 403 });
      }
      if (studentCtx.mustChangePassword) {
        return NextResponse.json(
          { error: 'Please change your default password before downloading files.' },
          { status: 403 }
        );
      }

      const isOwnStudentFolder = folder === 'students' && segments[2] === studentCtx.studentId;
      const isOwnPaymentProof = folder === 'payment-proofs' && segments[2] === studentCtx.studentId;
      const isOwnReceipt = folder === 'receipts' && segments[2] === studentCtx.studentId;
      if (
        !STUDENT_SAFE_FOLDERS.has(folder) &&
        !isOwnStudentFolder &&
        !isOwnPaymentProof &&
        !isOwnReceipt
      ) {
        return NextResponse.json(
          { error: 'You are not authorized to download files from this folder.' },
          { status: 403 }
        );
      }
    } else if (identity) {
      const authCheck = await requireStaffOrAdmin(supabase, req, keySchoolId);
      if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;
      const user = authCheck.user;
      const isSuper = isSuperAdminRole(user.role);
      if (!isSuper && user.impersonation?.schoolId && user.impersonation.schoolId !== keySchoolId) {
        return NextResponse.json({ error: 'Object key does not match school scope.' }, { status: 403 });
      }
      const normRole = normalizeRole(user.role);
      if (!normRole || normRole === 'parent') {
        return NextResponse.json(
          { error: 'Approved staff or administrator privileges are required to download school files.' },
          { status: 403 }
        );
      }
    } else {
      return NextResponse.json({ error: 'Authentication required to download files.' }, { status: 401 });
    }

    const r2Cfg = getR2StorageClient();
    if (r2Cfg) {
      const command = new GetObjectCommand({
        Bucket: r2Cfg.bucket,
        Key: trimmedKey,
        ResponseCacheControl: 'private, max-age=300',
      });
      const downloadUrl = await getSignedUrl(r2Cfg.client, command, { expiresIn: 300 });
      return NextResponse.json(
        { downloadUrl, expiresIn: 300, mode: 'cloudflare-r2' },
        { headers: { 'Cache-Control': 'private, max-age=240' } }
      );
    }

    const s3Cfg = getAwsS3StorageClient();
    if (s3Cfg) {
      const command = new GetObjectCommand({
        Bucket: s3Cfg.bucket,
        Key: trimmedKey,
        ResponseCacheControl: 'private, max-age=300',
      });
      const downloadUrl = await getSignedUrl(s3Cfg.client, command, { expiresIn: 300 });
      return NextResponse.json(
        { downloadUrl, expiresIn: 300, mode: 'aws-s3' },
        { headers: { 'Cache-Control': 'private, max-age=240' } }
      );
    }

    return NextResponse.json({ error: 'Object storage credentials are not configured.' }, { status: 503 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create download URL.' },
      { status: 500 }
    );
  }
}
