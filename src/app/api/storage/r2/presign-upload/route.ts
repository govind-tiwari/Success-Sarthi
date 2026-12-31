import crypto from 'crypto';
import path from 'path';
import { NextResponse } from 'next/server';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { isSuperAdminRole, normalizeRole } from '@/lib/auth/permissions';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { getServerSupabaseForUat, requireStaffOrAdmin, verifyFirebaseBearerToken } from '@/lib/server/auth';
import { resolveStudentAccessContext } from '@/lib/server/studentAuth';

const ALLOWED_FOLDERS = new Set([
  'banners',
  'gallery',
  'catalog',
  'logo',
  'admissions',
  'students',
  'receipts',
  'certificates',
  'svg-studio',
  'homework',
  'payment-proofs',
  'payment-qr',
]);

const OWNER_ONLY_FOLDERS = new Set(['banners', 'gallery', 'catalog', 'logo', 'svg-studio']);
const STAFF_FOLDERS = new Set(['receipts', 'students', 'certificates', 'admissions', 'payment-qr']);
const PRIVATE_CACHE_FOLDERS = new Set(['admissions', 'students', 'receipts', 'certificates', 'payment-proofs']);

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
const MAX_PAYMENT_PROOF_BYTES = 5 * 1024 * 1024;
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
      folder,
      fileName,
      contentType,
      fileSize,
      magicHeaderHex,
      width,
      height,
    } = body ?? {};

    const requestedFolder = typeof folder === 'string' ? folder.trim() : '';
    if (!requestedFolder || !ALLOWED_FOLDERS.has(requestedFolder)) {
      return NextResponse.json(
        { error: `Invalid or missing upload folder: "${requestedFolder || ''}".` },
        { status: 400 }
      );
    }

    let safeSchool = sanitizeSegment(configuredSchool, 'success-sarthi', 40);
    let isOwnerOrSuper = false;
    let studentProofSubfolder: string | null = null;
    let isStudentProofUpload = false;

    if (!identity) {
      if (requestedFolder === 'payment-proofs') {
        const { supabase, errorResponse } = getServerSupabaseForUat();
        if (errorResponse || !supabase) return errorResponse!;
        const studentCtx = await resolveStudentAccessContext(supabase, req);
        if (!studentCtx) {
          return NextResponse.json(
            { error: 'Authentication required to upload payment proof.' },
            { status: 401 }
          );
        }
        if (studentCtx.mustChangePassword) {
          return NextResponse.json(
            { error: 'Please change your default password before uploading payment proof.' },
            { status: 403 }
          );
        }
        safeSchool = sanitizeSegment(studentCtx.schoolId, configuredSchool, 40);
        studentProofSubfolder = sanitizeSegment(studentCtx.studentId, 'student', 64);
        isStudentProofUpload = true;
      } else if (requestedFolder === 'admissions') {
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
      } else {
        return NextResponse.json({ error: 'Authentication required to upload files.' }, { status: 401 });
      }
    } else {
      const { supabase, errorResponse } = getServerSupabaseForUat();
      if (errorResponse || !supabase) return errorResponse!;

      // Support Super Admin impersonating a student uploading payment proof
      if (requestedFolder === 'payment-proofs') {
        const studentCtx = await resolveStudentAccessContext(supabase, req);
        if (studentCtx) {
          safeSchool = sanitizeSegment(studentCtx.schoolId, configuredSchool, 40);
          studentProofSubfolder = sanitizeSegment(studentCtx.studentId, 'student', 64);
          isStudentProofUpload = true;
        }
      }

      if (!isStudentProofUpload) {
        const targetSchool = sanitizeSegment(String(schoolId || configuredSchool), configuredSchool, 40);
        const authCheck = await requireStaffOrAdmin(supabase, req, targetSchool);
        if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

        const user = authCheck.user;
        const isSuper = isSuperAdminRole(user.role);
        const normRole = normalizeRole(user.role);
        isOwnerOrSuper = isSuper || normRole === 'owner';

        if (!isSuper && user.impersonation?.schoolId && user.impersonation.schoolId !== targetSchool) {
          return NextResponse.json({ error: 'Upload schoolId does not match your session scope.' }, { status: 403 });
        }
        safeSchool = sanitizeSegment(
          isSuper ? targetSchool : user.impersonation?.schoolId || targetSchool,
          configuredSchool,
          40
        );

        if (OWNER_ONLY_FOLDERS.has(requestedFolder)) {
          if (!isOwnerOrSuper) {
            return NextResponse.json(
              { error: `Only Owner or Super Admin can upload to "${requestedFolder}".` },
              { status: 403 }
            );
          }
        } else if (STAFF_FOLDERS.has(requestedFolder) || requestedFolder === 'payment-proofs') {
          if (!isOwnerOrSuper && normRole !== 'executive' && normRole !== 'staff') {
            return NextResponse.json(
              { error: `Your role (${user.role}) cannot upload to "${requestedFolder}".` },
              { status: 403 }
            );
          }
        } else if (requestedFolder === 'homework') {
          if (!isOwnerOrSuper && normRole !== 'executive' && normRole !== 'staff' && normRole !== 'teacher') {
            return NextResponse.json(
              { error: `Your role (${user.role}) cannot upload to "homework".` },
              { status: 403 }
            );
          }
        } else {
          return NextResponse.json({ error: 'Upload folder is not permitted.' }, { status: 403 });
        }
      }
    }

    if (typeof fileName !== 'string' || typeof contentType !== 'string') {
      return NextResponse.json({ error: 'fileName and contentType are required.' }, { status: 400 });
    }

    const normalizedMime = contentType.trim().toLowerCase();
    if (!identity || isStudentProofUpload) {
      if (!PUBLIC_ADMISSION_MIME_TYPES.has(normalizedMime)) {
        return NextResponse.json(
          {
            error: isStudentProofUpload
              ? `Unsupported payment proof file type: ${contentType}. Allowed: JPEG, PNG, WebP, PDF.`
              : `Unsupported file type for public admission upload: ${contentType}. Allowed: JPEG, PNG, WebP, PDF.`,
          },
          { status: 400 }
        );
      }
    } else if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
      return NextResponse.json(
        { error: `Unsupported file type: ${contentType}. Allowed: JPEG, PNG, WebP, SVG, PDF.` },
        { status: 400 }
      );
    } else if (normalizedMime === 'image/svg+xml' && !isOwnerOrSuper) {
      return NextResponse.json(
        { error: 'Only Owner or Super Admin can upload SVG files.' },
        { status: 403 }
      );
    }

    const maxBytes = isStudentProofUpload
      ? MAX_PAYMENT_PROOF_BYTES
      : identity
        ? MAX_UPLOAD_BYTES
        : MAX_PUBLIC_ADMISSION_BYTES;
    if (typeof fileSize !== 'number' || !Number.isFinite(fileSize) || fileSize <= 0 || fileSize > maxBytes) {
      return NextResponse.json(
        {
          error: `fileSize must be between 1 byte and ${
            isStudentProofUpload || !identity ? '5 MB' : '15 MB'
          }.`,
        },
        { status: 400 }
      );
    }
    const exactFileSize = Math.floor(fileSize);
    if (exactFileSize <= 0) {
      return NextResponse.json({ error: 'fileSize must be at least 1 byte.' }, { status: 400 });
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

    const safeFolder = requestedFolder;
    const safeFile = sanitizeSegment(path.basename(fileName), 'asset', 80);
    const uniqueFileName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeFile}`;
    const key = studentProofSubfolder
      ? `${safeSchool}/payment-proofs/${studentProofSubfolder}/${uniqueFileName}`
      : `${safeSchool}/${safeFolder}/${uniqueFileName}`;
    const cacheControl = PRIVATE_CACHE_FOLDERS.has(safeFolder)
      ? 'private, max-age=0, no-store'
      : 'public, max-age=31536000, immutable';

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
        ContentLength: exactFileSize,
        CacheControl: cacheControl,
      });
      const uploadUrl = await getSignedUrl(client, command, { expiresIn: 300 });
      const publicUrl =
        !PRIVATE_CACHE_FOLDERS.has(safeFolder) && publicBaseUrl
          ? `${publicBaseUrl.replace(/\/$/, '')}/${key}`
          : null;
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
        ContentLength: exactFileSize,
        CacheControl: cacheControl,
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
        'File storage is not configured on this server yet. Please contact the system administrator.',
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create presigned upload URL.' },
      { status: 500 }
    );
  }
}
