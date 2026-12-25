import { NextResponse } from 'next/server';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { resolveAppEnvironment } from '@/lib/config/environment';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { key } = body ?? {};
    if (typeof key !== 'string' || !key.trim() || key.includes('..') || key.startsWith('/')) {
      return NextResponse.json({ error: 'Valid object key is required.' }, { status: 400 });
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
      const command = new GetObjectCommand({ Bucket: r2Bucket, Key: key.trim() });
      const downloadUrl = await getSignedUrl(client, command, { expiresIn: 300 });
      return NextResponse.json({ downloadUrl, expiresIn: 300, mode: 'cloudflare-r2' });
    }

    const appEnv = resolveAppEnvironment();
    const s3Bucket = process.env.AWS_S3_BUCKET?.trim();
    if (appEnv === 'production' && s3Bucket) {
      const s3 = new S3Client({ region: process.env.AWS_REGION || 'ap-south-1' });
      const command = new GetObjectCommand({ Bucket: s3Bucket, Key: key.trim() });
      const downloadUrl = await getSignedUrl(s3, command, { expiresIn: 300 });
      return NextResponse.json({ downloadUrl, expiresIn: 300, mode: 'aws-s3' });
    }

    return NextResponse.json({ error: 'Object storage credentials are not configured.' }, { status: 503 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create download URL.' },
      { status: 500 }
    );
  }
}
