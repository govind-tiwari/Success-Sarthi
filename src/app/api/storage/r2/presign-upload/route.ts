import crypto from 'crypto';
import path from 'path';
import { NextResponse } from 'next/server';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { isSuperAdminRole, normalizeRole } from '@/lib/auth/permissions';
import { getServerSupabaseForUat, requireStaffOrAdmin, verifyFirebaseBearerToken } from '@/lib/server/auth';
import { getAwsS3StorageClient, getR2StorageClient } from '@/lib/server/storageClient';
import { resolveStudentAccessContext } from '@/lib/server/studentAuth';
import {
  CONVERT_BEFORE_UPLOAD_MESSAGE,
  IMAGE_DIMENSIONS_MESSAGE,
  IMAGE_TOO_LARGE_MESSAGE,
  MAGIC_HEADER_BYTES,
  MAX_IMAGE_BYTES,
  dimensionsWithinLimits,
  folderAllowsStoredMime,
  folderMimeError,
  hexToBytes,
  normalizeClaimedMime,
  normalizeFileNameExtension,
  validateUploadHeader,
  versionedLogoUrl,
} from '@/lib/storage/imageUpload';

const ALLOWED_FOLDERS = new Set([
  'banners',
  'gallery',
  'catalog',
  'logo',
  'admissions',
  'students',
  'staff',
  'receipts',
  'certificates',
  'svg-studio',
  'homework',
  'payment-proofs',
  'payment-qr',
]);

const OWNER_ONLY_FOLDERS = new Set(['banners', 'gallery', 'catalog', 'logo', 'svg-studio']);
const STAFF_FOLDERS = new Set(['receipts', 'students', 'staff', 'certificates', 'admissions', 'payment-qr']);
const PRIVATE_CACHE_FOLDERS = new Set(['admissions', 'students', 'staff', 'receipts', 'certificates', 'payment-proofs']);

// Stored formats only. BMP/HEIC/HEIF are converted to WebP/JPEG by clients
// before upload and are rejected here so they can never be stored as-is.
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'application/pdf',
]);

const PUBLIC_ADMISSION_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
]);

// Every image is capped at MAX_IMAGE_BYTES (5 MiB) regardless of role or
// folder. The larger ceilings below apply to PDFs only.
const MAX_PDF_BYTES = 15 * 1024 * 1024;
const MAX_PUBLIC_ADMISSION_PDF_BYTES = 5 * 1024 * 1024;
const MAX_PAYMENT_PROOF_PDF_BYTES = 5 * 1024 * 1024;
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

function sanitizeSegment(input: string, fallback: string, maxLen = 64): string {
  const cleaned = input.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.{2,}/g, '_').slice(0, maxLen);
  return cleaned || fallback;
}

export async function POST(req: Request) {
  const tStart = Date.now();
  try {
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
      contentHash,
    } = body ?? {};

    const requestedFolder = typeof folder === 'string' ? folder.trim() : '';
    if (!requestedFolder || !ALLOWED_FOLDERS.has(requestedFolder)) {
      return NextResponse.json(
        { error: `Invalid or missing upload folder: "${requestedFolder || ''}".` },
        { status: 400 }
      );
    }

    if (typeof fileName !== 'string' || typeof contentType !== 'string') {
      return NextResponse.json({ error: 'fileName and contentType are required.' }, { status: 400 });
    }

    const identity = await verifyFirebaseBearerToken(req);
    const tAuthDone = Date.now();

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

    const normalizedMime = normalizeClaimedMime(contentType);
    const isConvertibleImage = ['image/bmp', 'image/heic', 'image/heif'].includes(normalizedMime);
    if (isConvertibleImage) {
      return NextResponse.json({ error: CONVERT_BEFORE_UPLOAD_MESSAGE }, { status: 400 });
    }
    if (!identity || isStudentProofUpload) {
      if (!PUBLIC_ADMISSION_MIME_TYPES.has(normalizedMime)) {
        return NextResponse.json(
          {
            error: isStudentProofUpload
              ? `Unsupported payment proof file type: ${contentType}. Allowed: JPEG, PNG, WebP, GIF, PDF.`
              : `Unsupported file type for public admission upload: ${contentType}. Allowed: JPEG, PNG, WebP, GIF, PDF.`,
          },
          { status: 400 }
        );
      }
    } else if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
      return NextResponse.json(
        { error: `Unsupported file type: ${contentType}. Allowed: JPEG, PNG, WebP, GIF, SVG, PDF.` },
        { status: 400 }
      );
    } else if (normalizedMime === 'image/svg+xml' && !isOwnerOrSuper) {
      return NextResponse.json(
        { error: 'Only Owner or Super Admin can upload SVG files.' },
        { status: 403 }
      );
    } else if (normalizedMime === 'image/svg+xml' && !OWNER_ONLY_FOLDERS.has(requestedFolder)) {
      // SVG can carry script; keep it to owner-managed public-content folders.
      return NextResponse.json(
        { error: 'SVG files can only be uploaded to banners, gallery, catalog, logo or svg-studio.' },
        { status: 403 }
      );
    }

    if (typeof fileSize !== 'number' || !Number.isInteger(fileSize) || fileSize <= 0) {
      return NextResponse.json({ error: 'fileSize must be a positive whole number of bytes.' }, { status: 400 });
    }
    const exactFileSize = fileSize;
    const isImageUpload = normalizedMime.startsWith('image/');
    if (isImageUpload && exactFileSize > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: IMAGE_TOO_LARGE_MESSAGE }, { status: 413 });
    }
    const maxPdfBytes = isStudentProofUpload
      ? MAX_PAYMENT_PROOF_PDF_BYTES
      : identity
        ? MAX_PDF_BYTES
        : MAX_PUBLIC_ADMISSION_PDF_BYTES;
    if (!isImageUpload && exactFileSize > maxPdfBytes) {
      return NextResponse.json(
        { error: `File size must be ${Math.round(maxPdfBytes / (1024 * 1024))} MB or less.` },
        { status: 413 }
      );
    }

    // Content sniffing is mandatory: the client must send the leading bytes
    // and they must match the declared type. Previously this was optional,
    // so any bytes could be stored under an image content type.
    if (typeof magicHeaderHex !== 'string' || magicHeaderHex.length === 0) {
      return NextResponse.json(
        { error: 'magicHeaderHex is required so the file type can be verified.' },
        { status: 400 }
      );
    }
    const headerBytes = hexToBytes(magicHeaderHex);
    if (!headerBytes || headerBytes.length < 12 || headerBytes.length > MAGIC_HEADER_BYTES * 4) {
      return NextResponse.json({ error: 'magicHeaderHex is invalid.' }, { status: 400 });
    }
    const sniffValidation = validateUploadHeader({
      fileSize: exactFileSize,
      headerBytes,
      declaredMime: normalizedMime,
      maxNonImageBytes: maxPdfBytes,
      requireStoredFormat: true,
    });
    if (sniffValidation.ok === false) {
      return NextResponse.json({ error: sniffValidation.error }, { status: sniffValidation.status });
    }
    // Folder/MIME matrix (authoritative): no PDF logo/passport/QR, no SVG
    // outside owner public-content folders, etc. Checked on the sniffed
    // type so a renamed file cannot bypass it.
    if (!folderAllowsStoredMime(requestedFolder, sniffValidation.contentType)) {
      return NextResponse.json(
        { error: folderMimeError(requestedFolder, sniffValidation.contentType) },
        { status: 400 }
      );
    }

    // Raster images must declare dimensions (clients read them from the
    // container header / decoder bounds) and stay within decompression caps.
    // Header-parsed dimensions, when available, must agree with the claim.
    const isRasterImage = isImageUpload && normalizedMime !== 'image/svg+xml';
    if (isRasterImage) {
      if (
        typeof width !== 'number' || typeof height !== 'number' ||
        !Number.isInteger(width) || !Number.isInteger(height)
      ) {
        return NextResponse.json(
          { error: 'Image width and height are required.' },
          { status: 400 }
        );
      }
      if (!dimensionsWithinLimits({ width, height })) {
        return NextResponse.json({ error: IMAGE_DIMENSIONS_MESSAGE }, { status: 400 });
      }
      const headerDims = sniffValidation.dimensions;
      if (headerDims && (headerDims.width !== width || headerDims.height !== height)) {
        return NextResponse.json(
          { error: 'Image dimensions do not match the file header.' },
          { status: 400 }
        );
      }
    } else if (width !== undefined || height !== undefined) {
      if (
        typeof width !== 'number' || typeof height !== 'number' ||
        !dimensionsWithinLimits({ width, height })
      ) {
        return NextResponse.json({ error: IMAGE_DIMENSIONS_MESSAGE }, { status: 400 });
      }
    }

    if (
      contentHash !== undefined &&
      (typeof contentHash !== 'string' || !/^[0-9a-f]{64}$/.test(contentHash))
    ) {
      return NextResponse.json({ error: 'contentHash must be a SHA-256 hex digest.' }, { status: 400 });
    }

    const safeFolder = requestedFolder;
    // Extension comes from the sniffed type, never from the client file name.
    const safeFile = sanitizeSegment(
      normalizeFileNameExtension(path.basename(fileName), sniffValidation.contentType),
      'asset',
      80
    );
    const uniqueFileName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeFile}`;
    const key = studentProofSubfolder
      ? `${safeSchool}/payment-proofs/${studentProofSubfolder}/${uniqueFileName}`
      : `${safeSchool}/${safeFolder}/${uniqueFileName}`;
    const cacheControl = PRIVATE_CACHE_FOLDERS.has(safeFolder)
      ? 'private, max-age=0, no-store'
      : 'public, max-age=31536000, immutable';

    const isPrivateFolder = PRIVATE_CACHE_FOLDERS.has(safeFolder);
    // Presign a short-lived GET for every image so edit/preview never
    // depends on a public base URL being configured or a persisted signed
    // URL still being valid.
    const shouldPreSignDownload = normalizedMime.startsWith('image/');

    // Prefer Cloudflare R2 if configured (cached singleton S3Client)
    const r2Cfg = getR2StorageClient();
    if (r2Cfg) {
      const signStart = Date.now();
      const command = new PutObjectCommand({
        Bucket: r2Cfg.bucket,
        Key: key,
        ContentType: normalizedMime,
        ContentLength: exactFileSize,
        CacheControl: cacheControl,
        Metadata: {
          ...(typeof contentHash === 'string' ? { 'content-hash': contentHash } : {}),
          ...(typeof width === 'number' ? { width: String(width) } : {}),
          ...(typeof height === 'number' ? { height: String(height) } : {}),
          folder: safeFolder,
        },
      });
      const [uploadUrl, downloadUrl] = await Promise.all([
        getSignedUrl(r2Cfg.client, command, { expiresIn: 300 }),
        shouldPreSignDownload
          ? getSignedUrl(
              r2Cfg.client,
              new GetObjectCommand({
                Bucket: r2Cfg.bucket,
                Key: key,
                ResponseCacheControl: 'private, max-age=300',
              }),
              { expiresIn: 600 }
            )
          : Promise.resolve(null),
      ]);
      const publicUrl =
        !isPrivateFolder && r2Cfg.publicBaseUrl
          ? versionedLogoUrl(
              `${r2Cfg.publicBaseUrl.replace(/\/$/, '')}/${key}`,
              key,
              typeof contentHash === 'string' ? contentHash : key
            )
          : null;
      return NextResponse.json(
        {
          configured: true,
          mode: 'cloudflare-r2',
          key,
          uploadUrl,
          publicUrl,
          downloadUrl,
          expiresIn: 300,
          contentType: sniffValidation.contentType,
          size: exactFileSize,
          width: typeof width === 'number' ? width : undefined,
          height: typeof height === 'number' ? height : undefined,
          contentHash: typeof contentHash === 'string' ? contentHash : undefined,
        },
        {
          headers: {
            'Server-Timing': `auth;dur=${tAuthDone - tStart}, sign;dur=${Date.now() - signStart}, total;dur=${Date.now() - tStart}`,
          },
        }
      );
    }

    // Production fallback: AWS S3 bucket (IAM execution role credentials, cached singleton S3Client)
    const s3Cfg = getAwsS3StorageClient();
    if (s3Cfg) {
      const signStart = Date.now();
      const command = new PutObjectCommand({
        Bucket: s3Cfg.bucket,
        Key: key,
        ContentType: normalizedMime,
        ContentLength: exactFileSize,
        CacheControl: cacheControl,
        Metadata: {
          ...(typeof contentHash === 'string' ? { 'content-hash': contentHash } : {}),
          ...(typeof width === 'number' ? { width: String(width) } : {}),
          ...(typeof height === 'number' ? { height: String(height) } : {}),
          folder: safeFolder,
        },
      });
      const [uploadUrl, downloadUrl] = await Promise.all([
        getSignedUrl(s3Cfg.client, command, { expiresIn: 300 }),
        shouldPreSignDownload
          ? getSignedUrl(
              s3Cfg.client,
              new GetObjectCommand({
                Bucket: s3Cfg.bucket,
                Key: key,
                ResponseCacheControl: 'private, max-age=300',
              }),
              { expiresIn: 600 }
            )
          : Promise.resolve(null),
      ]);
      return NextResponse.json(
        {
          configured: true,
          mode: 'aws-s3',
          key,
          uploadUrl,
          publicUrl: null,
          downloadUrl,
          expiresIn: 300,
          contentType: sniffValidation.contentType,
          size: exactFileSize,
          width: typeof width === 'number' ? width : undefined,
          height: typeof height === 'number' ? height : undefined,
          contentHash: typeof contentHash === 'string' ? contentHash : undefined,
        },
        {
          headers: {
            'Server-Timing': `auth;dur=${tAuthDone - tStart}, sign;dur=${Date.now() - signStart}, total;dur=${Date.now() - tStart}`,
          },
        }
      );
    }

    // Fail loudly: a 200 "prototype-local" success made clients persist an
    // empty URL and clear the existing logo/photo.
    return NextResponse.json(
      {
        configured: false,
        mode: 'storage-unavailable',
        error:
          'File storage is not configured on this server yet. The file was not uploaded; please contact the system administrator.',
      },
      { status: 503 }
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create presigned upload URL.' },
      { status: 500 }
    );
  }
}
