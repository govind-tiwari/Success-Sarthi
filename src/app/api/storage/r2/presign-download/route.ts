import { NextResponse } from 'next/server';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { verifyFirebaseBearerToken } from '@/lib/server/auth';
import { readStudentSessionFromRequest } from '@/lib/server/studentAuth';

export async function POST(req: Request) {
  try {
    const identity = await verifyFirebaseBearerToken(req);
    const studentSession = identity ? null : readStudentSessionFromRequest(req);
    if (!identity && !studentSession) {
      return NextResponse.json({ error: 'Authentication required to download files.' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const { key } = body ?? {};
    const trimmedKey = typeof key === 'string' ? key.trim() : '';
    const configuredSchool = (process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').trim();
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

    if (studentSession && !trimmedKey.startsWith(`${studentSession.schoolId}/`)) {
      return NextResponse.json({ error: 'Object key does not match student school scope.' }, { status: 403 });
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
