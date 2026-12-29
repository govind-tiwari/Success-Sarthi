import { NextResponse } from 'next/server';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { isSuperAdminRole, normalizeRole } from '@/lib/auth/permissions';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { getServerSupabaseForUat, requireStaffOrAdmin, verifyFirebaseBearerToken } from '@/lib/server/auth';
import { isPublicR2Key, signPublicR2UrlServer } from '@/lib/server/publicMedia';
import { readStudentSessionFromRequest } from '@/lib/server/studentAuth';

const STUDENT_SAFE_FOLDERS = new Set([
  'homework',
  'gallery',
  'banners',
  'catalog',
  'logo',
  'notices',
  'academics',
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

      const appEnv = resolveAppEnvironment();
      const s3Bucket = process.env.AWS_S3_BUCKET?.trim();
      if (appEnv === 'production' && s3Bucket) {
        const s3 = new S3Client({ region: process.env.AWS_REGION || 'ap-south-1' });
        const command = new GetObjectCommand({
          Bucket: s3Bucket,
          Key: trimmedKey,
          ResponseCacheControl: 'public, max-age=300, stale-while-revalidate=3600',
        });
        const downloadUrl = await getSignedUrl(s3, command, { expiresIn: 3600 });
        return NextResponse.json(
          { downloadUrl, expiresIn: 3600, mode: 'aws-s3' },
          { headers: { 'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600' } }
        );
      }

      return NextResponse.json({ error: 'Object storage credentials are not configured.' }, { status: 503 });
    }

    const identity = await verifyFirebaseBearerToken(req);
    const studentSession = identity ? null : readStudentSessionFromRequest(req);
    if (!identity && !studentSession) {
      return NextResponse.json({ error: 'Authentication required to download files.' }, { status: 401 });
    }

    const { supabase, errorResponse } = getServerSupabaseForUat();
    if (errorResponse || !supabase) return errorResponse!;

    if (identity) {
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
    } else if (studentSession) {
      if (studentSession.schoolId !== keySchoolId) {
        return NextResponse.json({ error: 'Object key does not match student school scope.' }, { status: 403 });
      }

      let credRow: { must_change_password?: boolean; token_version?: number } | null = null;
      const credRes = await supabase
        .from('student_credentials')
        .select('must_change_password, token_version')
        .eq('school_id', studentSession.schoolId)
        .eq('student_id', studentSession.studentId)
        .maybeSingle();

      if (credRes.error && /column .*token_version.* does not exist/i.test(credRes.error.message || '')) {
        const fallbackRes = await supabase
          .from('student_credentials')
          .select('must_change_password')
          .eq('school_id', studentSession.schoolId)
          .eq('student_id', studentSession.studentId)
          .maybeSingle();
        if (fallbackRes.error) {
          return NextResponse.json({ error: 'Unable to verify student session.' }, { status: 500 });
        }
        credRow = fallbackRes.data;
      } else if (credRes.error) {
        return NextResponse.json({ error: 'Unable to verify student session.' }, { status: 500 });
      } else {
        credRow = credRes.data;
      }

      if (!credRow) {
        return NextResponse.json({ error: 'Student credential record not found.' }, { status: 403 });
      }
      if (credRow.must_change_password !== false) {
        return NextResponse.json(
          { error: 'Please change your default password before downloading files.' },
          { status: 403 }
        );
      }
      const tokenVer = (studentSession as { tokenVersion?: number }).tokenVersion;
      if (
        typeof credRow.token_version === 'number' &&
        typeof tokenVer === 'number' &&
        credRow.token_version !== tokenVer
      ) {
        return NextResponse.json({ error: 'Student session has been revoked. Please sign in again.' }, { status: 401 });
      }

      const isOwnStudentFolder = folder === 'students' && segments[2] === studentSession.studentId;
      if (!STUDENT_SAFE_FOLDERS.has(folder) && !isOwnStudentFolder) {
        return NextResponse.json(
          { error: 'You are not authorized to download files from this folder.' },
          { status: 403 }
        );
      }
    } else {
      return NextResponse.json({ error: 'Authentication required to download files.' }, { status: 401 });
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
      const command = new GetObjectCommand({
        Bucket: r2Bucket,
        Key: trimmedKey,
        ResponseCacheControl: 'private, max-age=300',
      });
      const downloadUrl = await getSignedUrl(client, command, { expiresIn: 300 });
      return NextResponse.json(
        { downloadUrl, expiresIn: 300, mode: 'cloudflare-r2' },
        { headers: { 'Cache-Control': 'private, max-age=240' } }
      );
    }

    const appEnv = resolveAppEnvironment();
    const s3Bucket = process.env.AWS_S3_BUCKET?.trim();
    if (appEnv === 'production' && s3Bucket) {
      const s3 = new S3Client({ region: process.env.AWS_REGION || 'ap-south-1' });
      const command = new GetObjectCommand({
        Bucket: s3Bucket,
        Key: trimmedKey,
        ResponseCacheControl: 'private, max-age=300',
      });
      const downloadUrl = await getSignedUrl(s3, command, { expiresIn: 300 });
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
