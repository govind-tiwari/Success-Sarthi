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
  'homework',
]);

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/svg+xml',
  'application/pdf',
]);

const PUBLIC_ADMISSION_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_PUBLIC_ADMISSION_BYTES = 5 * 1024 * 1024;
const PUBLIC_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const PUBLIC_RATE_LIMIT_MAX = 15;
const publicUploadHits = new Map<string, number[]>();

function getClientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  return realIp || 'unknown';
}

function checkPublicRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const cutoff = now - PUBLIC_RATE_LIMIT_WINDOW_MS;
  if (publicUploadHits.size > 500) {
    for (const [k, timestamps] of publicUploadHits.entries()) {
      const active = timestamps.filter((t) => t > cutoff);
      if (active.length === 0) {
        publicUploadHits.delete(k);
      } else {
        publicUploadHits.set(k, active);
      }
    }
  }
  const recent = (publicUploadHits.get(ip) ?? []).filter((t) => t > cutoff);
  if (recent.length >= PUBLIC_RATE_LIMIT_MAX) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + PUBLIC_RATE_LIMIT_WINDOW_MS - now) / 1000));
    publicUploadHits.set(ip, recent);
    return { allowed: false, retryAfterSec };
  }
  recent.push(now);
  publicUploadHits.set(ip, recent);
  return { allowed: true };
}

function verifyMagicHeaderHex(hexInput: string, contentType: string): boolean {
  const cleanHex = hexInput.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(cleanHex) || cleanHex.length < 6 || cleanHex.length % 2 !== 0) {
    return false;
  }
  if (contentType === 'image/jpeg') {
    return cleanHex.startsWith('ffd8ff');
  }
  if (contentType === 'image/png') {
    return cleanHex.startsWith('89504e470d0a1a0a') || cleanHex.startsWith('89504e47');
  }
  if (contentType === 'image/webp') {
    if (!cleanHex.startsWith('52494646')) return false;
    return cleanHex.length < 24 || cleanHex.slice(16, 24) === '57454250';
  }
  if (contentType === 'application/pdf') {
    return cleanHex.startsWith('25504446');
  }
  if (contentType === 'image/svg+xml') {
    const decoded = Buffer.from(cleanHex, 'hex')
      .toString('utf8')
      .replace(/^\uFEFF/, '')
      .trimStart()
      .toLowerCase();
    return decoded.startsWith('<svg') || decoded.startsWith('<?xml') || decoded.startsWith('<!--');
  }
  return false;
}

function sanitizeSegment(input: string, fallback: string, maxLen = 64): string {
  const cleaned = input.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.{2,}/g, '_').slice(0, maxLen);
  return cleaned || fallback;
}

export async function POST(req: Request) {
  try {
    const identity = await verifyFirebaseBearerToken(req);

    const configuredSchool = (process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').trim();
    const body = await req.json().catch(() => null);
    const {
      schoolId = configuredSchool,
      folder = 'gallery',
      fileName,
      contentType,
      fileSize,
      magicHeaderHex,
      width,
      height,
    } = body ?? {};

    const requestedFolder = typeof folder === 'string' ? folder.trim() : '';

    if (!identity) {
      if (requestedFolder !== 'admissions') {
        return NextResponse.json({ error: 'Authentication required to upload files.' }, { status: 401 });
      }
      const rateCheck = checkPublicRateLimit(getClientIp(req));
      if (!rateCheck.allowed) {
        return NextResponse.json(
          { error: 'Too many upload requests from this IP. Please try again later.' },
          {
            status: 429,
            headers: { 'Retry-After': String(rateCheck.retryAfterSec ?? 60) },
          }
        );
      }
    }

    if (typeof fileName !== 'string' || typeof contentType !== 'string') {
      return NextResponse.json({ error: 'fileName and contentType are required.' }, { status: 400 });
    }

    const normalizedMime = contentType.trim().toLowerCase();
    if (!identity) {
      if (!PUBLIC_ADMISSION_MIME_TYPES.has(normalizedMime)) {
        return NextResponse.json(
          { error: `Unsupported file type for public admission upload: ${contentType}. Allowed: JPEG, PNG, WebP, PDF.` },
          { status: 400 }
        );
      }
    } else if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
      return NextResponse.json(
        { error: `Unsupported file type: ${contentType}. Allowed: JPEG, PNG, WebP, SVG, PDF.` },
        { status: 400 }
      );
    }

    const maxBytes = identity ? MAX_UPLOAD_BYTES : MAX_PUBLIC_ADMISSION_BYTES;
    if (typeof fileSize !== 'number' || !Number.isFinite(fileSize) || fileSize <= 0 || fileSize > maxBytes) {
      return NextResponse.json(
        { error: `fileSize must be between 1 byte and ${identity ? '15 MB' : '5 MB'}.` },
        { status: 400 }
      );
    }

    if (magicHeaderHex !== undefined) {
      if (typeof magicHeaderHex !== 'string' || !verifyMagicHeaderHex(magicHeaderHex, normalizedMime)) {
        return NextResponse.json(
          { error: 'File signature does not match the declared contentType.' },
          { status: 400 }
        );
      }
    }

    if (width !== undefined && (typeof width !== 'number' || !Number.isFinite(width) || width <= 0 || width > 16000)) {
      return NextResponse.json({ error: 'Image width must be between 1 and 16000 pixels.' }, { status: 400 });
    }
    if (height !== undefined && (typeof height !== 'number' || !Number.isFinite(height) || height <= 0 || height > 16000)) {
      return NextResponse.json({ error: 'Image height must be between 1 and 16000 pixels.' }, { status: 400 });
    }

    const safeSchool = sanitizeSegment(String(schoolId), configuredSchool, 40);
    const safeFolder = ALLOWED_FOLDERS.has(requestedFolder) ? requestedFolder : 'gallery';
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
      const command = new PutObjectCommand({
        Bucket: r2Bucket,
        Key: key,
        ContentType: normalizedMime,
        CacheControl: 'public, max-age=31536000, immutable',
      });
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
      const command = new PutObjectCommand({
        Bucket: s3Bucket,
        Key: key,
        ContentType: normalizedMime,
        CacheControl: 'public, max-age=31536000, immutable',
      });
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
