import crypto from 'crypto';
import path from 'path';
import { NextResponse } from 'next/server';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { verifyFirebaseBearerToken } from '@/lib/server/auth';

const ALLOWED_FOLDERS = new Set([
  'banners',
  'gallery',
  'catalog',
  'admissions',
  'students',
  'receipts',
  'certificates',
  'svg-studio',
]);

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/svg+xml',
  'application/pdf',
]);

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

function sanitizeSegment(input: string, fallback: string, maxLen = 64): string {
  const cleaned = input.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.{2,}/g, '_').slice(0, maxLen);
  return cleaned || fallback;
}

export async function POST(req: Request) {
  try {
    const identity = await verifyFirebaseBearerToken(req);
    if (!identity) {
      return NextResponse.json({ error: 'Authentication required to upload files.' }, { status: 401 });
    }

    const configuredSchool = (process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').trim();
    const body = await req.json().catch(() => null);
    const { schoolId = configuredSchool, folder = 'gallery', fileName, contentType, fileSize } = body ?? {};

    if (typeof fileName !== 'string' || typeof contentType !== 'string') {
      return NextResponse.json({ error: 'fileName and contentType are required.' }, { status: 400 });
    }
    if (!ALLOWED_MIME_TYPES.has(contentType)) {
      return NextResponse.json(
        { error: `Unsupported file type: ${contentType}. Allowed: JPEG, PNG, WebP, SVG, PDF.` },
        { status: 400 }
      );
    }
    if (typeof fileSize !== 'number' || !Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: 'fileSize must be between 1 byte and 15 MB.' }, { status: 400 });
    }

    const safeSchool = sanitizeSegment(String(schoolId), configuredSchool, 40);
    const safeFolder = ALLOWED_FOLDERS.has(String(folder)) ? String(folder) : 'gallery';
    const safeFile = sanitizeSegment(path.basename(fileName), 'asset', 80);
    const key = `${safeSchool}/${safeFolder}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeFile}`;

    // Prefer Cloudflare R2 if configured
    const accountId = process.env.R2_ACCOUNT_ID?.trim();
    const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
    const r2Bucket = process.env.R2_BUCKET_NAME?.trim() || 'success-sarthi-media';
    const publicBaseUrl = process.env.R2_PUBLIC_BASE_URL?.trim() || '';

    if (accountId && accessKeyId && secretAccessKey) {
      const client = new S3Client({
        region: 'auto',
        endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
        credentials: { accessKeyId, secretAccessKey },
      });
      const command = new PutObjectCommand({ Bucket: r2Bucket, Key: key, ContentType: contentType });
      const uploadUrl = await getSignedUrl(client, command, { expiresIn: 300 });
      const publicUrl = publicBaseUrl ? `${publicBaseUrl.replace(/\/$/, '')}/${key}` : null;
      return NextResponse.json({
        configured: true,
        mode: 'cloudflare-r2',
        key,
        uploadUrl,
        publicUrl,
        expiresIn: 300,
      });
    }

    // Production fallback: AWS S3 bucket (IAM execution role credentials)
    const appEnv = resolveAppEnvironment();
    const s3Bucket = process.env.AWS_S3_BUCKET?.trim();
    if (appEnv === 'production' && s3Bucket) {
      const region = process.env.AWS_REGION || 'ap-south-1';
      const s3 = new S3Client({ region });
      const command = new PutObjectCommand({ Bucket: s3Bucket, Key: key, ContentType: contentType });
      const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 300 });
      return NextResponse.json({
        configured: true,
        mode: 'aws-s3',
        key,
        uploadUrl,
        publicUrl: null,
        expiresIn: 300,
      });
    }

    return NextResponse.json({
      configured: false,
      mode: 'prototype-local',
      key,
      message:
        'Object storage credentials are not set in this environment. Configure Cloudflare R2 or AWS_S3_BUCKET (Production) / Supabase Storage (UAT).',
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create presigned upload URL.' },
      { status: 500 }
    );
  }
}
