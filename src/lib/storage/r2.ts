import {
  IMAGE_TOO_LARGE_MESSAGE,
  MAGIC_HEADER_BYTES,
  MAX_IMAGE_BYTES,
  bytesToHex,
  folderAllowsSelectedMime,
  folderMimeError,
  normalizeClaimedMime,
  sha256Hex,
  sniffMime,
  validateUploadHeader,
} from './imageUpload';

export type R2Folder =
  | 'banners'
  | 'gallery'
  | 'catalog'
  | 'logo'
  | 'admissions'
  | 'students'
  | 'staff'
  | 'receipts'
  | 'certificates'
  | 'svg-studio'
  | 'homework'
  | 'payment-qr'
  | 'payment-proofs';

export interface R2UploadResult {
  key: string;
  url: string;
  downloadUrl?: string;
  contentType?: string;
  size?: number;
  width?: number;
  height?: number;
  contentHash?: string;
  mode: 'cloudflare-r2' | 'aws-s3';
  message?: string;
}

export interface FileValidationResult {
  ok: boolean;
  error?: string;
  contentType?: string;
  width?: number;
  height?: number;
  magicHeaderHex?: string;
  contentHash?: string;
  needsConversion?: boolean;
}

const DEFAULT_MAX_PDF_BYTES = 15 * 1024 * 1024;
const DEFAULT_ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/heic',
  'image/heif',
  'image/svg+xml',
  'application/pdf',
];

/** Leading bytes read for sniffing/dimensions (HEIC ispe can sit deeper). */
const HEADER_SLICE_BYTES = 256 * 1024;

async function readImageDimensions(
  file: File
): Promise<{ width?: number; height?: number; loadFailed?: boolean }> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return {};
  }
  try {
    const { decodeImageOnce, releaseDecodedImage } = await import('./decodeImage');
    const decoded = await decodeImageOnce(file);
    const dims = { width: decoded.width, height: decoded.height };
    releaseDecodedImage(file);
    return dims;
  } catch {
    return { loadFailed: true };
  }
}

export async function validateUploadFile(
  file: File,
  options?: { maxBytes?: number; allowedTypes?: string[]; folder?: R2Folder }
): Promise<FileValidationResult> {
  if (!file || typeof file.size !== 'number' || file.size <= 0) {
    return { ok: false, error: 'Selected file is empty (0 bytes).' };
  }

  const headerBytes = new Uint8Array(
    await file.slice(0, Math.min(file.size, HEADER_SLICE_BYTES)).arrayBuffer()
  );
  const sniffed = sniffMime(headerBytes);
  const isImage = sniffed?.startsWith('image/') ?? normalizeClaimedMime(file.type).startsWith('image/');

  // Images are always capped at 5 MiB; maxBytes can only tighten it or
  // govern PDFs. The message is identical on every surface.
  if (isImage && file.size > Math.min(options?.maxBytes ?? MAX_IMAGE_BYTES, MAX_IMAGE_BYTES)) {
    return { ok: false, error: IMAGE_TOO_LARGE_MESSAGE };
  }

  const svgText = sniffed === 'image/svg+xml' ? await file.text() : null;
  const validation = validateUploadHeader({
    fileSize: file.size,
    headerBytes,
    // A claimed type that contradicts the bytes is rejected; an absent or
    // generic claim is resolved by sniffing.
    declaredMime: file.type || null,
    maxNonImageBytes: options?.maxBytes ?? DEFAULT_MAX_PDF_BYTES,
    svgText,
  });
  if (validation.ok === false) {
    return { ok: false, error: validation.error };
  }

  const allowedTypes = options?.allowedTypes ?? DEFAULT_ALLOWED_TYPES;
  if (!allowedTypes.includes(validation.contentType)) {
    return { ok: false, error: `Unsupported file type "${validation.contentType}".` };
  }
  if (options?.folder && !folderAllowsSelectedMime(options.folder, validation.contentType)) {
    return { ok: false, error: folderMimeError(options.folder, validation.contentType) };
  }

  let width = validation.dimensions?.width;
  let height = validation.dimensions?.height;
  if (validation.contentType.startsWith('image/') && validation.contentType !== 'image/svg+xml' && (!width || !height)) {
    const dims = await readImageDimensions(file);
    if (dims.loadFailed && !validation.needsConversion) {
      return { ok: false, error: 'Image file appears corrupted or unreadable.' };
    }
    width = width ?? dims.width;
    height = height ?? dims.height;
  }

  const contentHash = (await sha256Hex(await file.arrayBuffer())) ?? undefined;
  return {
    ok: true,
    contentType: validation.contentType,
    width,
    height,
    magicHeaderHex: bytesToHex(headerBytes.subarray(0, MAGIC_HEADER_BYTES)),
    contentHash,
    needsConversion: validation.needsConversion,
  };
}

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('Upload aborted.', 'AbortError');
  }
  const err = new Error('Upload aborted.');
  err.name = 'AbortError';
  return err;
}

export async function uploadAssetToR2WithProgress(
  file: File,
  folder: R2Folder,
  schoolId = 'success-sarthi',
  options?: { onProgress?: (pct: number) => void; signal?: AbortSignal }
): Promise<R2UploadResult> {
  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const { getFirebaseAuthHeaders } = await import('@/lib/backend/providers/firebase/auth');
  const headers = await getFirebaseAuthHeaders();
  const hasAuth = Boolean(headers.Authorization);
  const publicAdmission = !hasAuth && folder === 'admissions';
  let validation = await validateUploadFile(file, {
    folder,
    maxBytes: publicAdmission ? 5 * 1024 * 1024 : DEFAULT_MAX_PDF_BYTES,
    allowedTypes: publicAdmission
      ? ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp', 'image/heic', 'image/heif', 'application/pdf']
      : DEFAULT_ALLOWED_TYPES,
  });
  if (!validation.ok) {
    throw new Error(validation.error || 'Invalid upload file.');
  }

  // BMP/HEIC/HEIF are converted to WebP/JPEG here; never stored as-is.
  let uploadFile = file;
  if (validation.needsConversion && validation.contentType) {
    const { convertImageFileToStoredFormat } = await import('./convertImage');
    uploadFile = await convertImageFileToStoredFormat(file, validation.contentType);
    validation = await validateUploadFile(uploadFile, {
      folder,
      maxBytes: publicAdmission ? 5 * 1024 * 1024 : DEFAULT_MAX_PDF_BYTES,
    });
    if (!validation.ok) {
      throw new Error(validation.error || 'Invalid upload file.');
    }
  }

  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const resolvedContentType = validation.contentType || uploadFile.type || 'application/octet-stream';

  const res = await fetch('/api/storage/r2/presign-upload', {
    method: 'POST',
    headers,
    signal: options?.signal,
    body: JSON.stringify({
      schoolId,
      folder,
      fileName: uploadFile.name,
      contentType: resolvedContentType,
      fileSize: uploadFile.size,
      magicHeaderHex: validation.magicHeaderHex,
      width: validation.width,
      height: validation.height,
      contentHash: validation.contentHash,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    configured?: boolean;
    uploadUrl?: string;
    key?: string;
    publicUrl?: string;
    downloadUrl?: string;
    mode?: string;
    contentType?: string;
    size?: number;
    width?: number;
    height?: number;
    contentHash?: string;
    message?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to prepare Cloudflare R2 upload.');
  }
  if (!data.configured || !data.uploadUrl || !data.key) {
    throw new Error(
      data.error ||
        data.message ||
        'File storage is not configured on this server yet. The file was not uploaded.'
    );
  }

  const key = data.key;

  if (data.configured && data.uploadUrl) {
    const uploadUrl = data.uploadUrl;
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const onAbort = () => {
        xhr.abort();
      };
      const cleanup = () => {
        options?.signal?.removeEventListener('abort', onAbort);
      };

      if (options?.signal) {
        if (options.signal.aborted) {
          reject(createAbortError());
          return;
        }
        options.signal.addEventListener('abort', onAbort, { once: true });
      }

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
          options?.onProgress?.(pct);
        }
      };

      xhr.onload = () => {
        cleanup();
        if (xhr.status >= 200 && xhr.status < 300) {
          options?.onProgress?.(100);
          resolve();
        } else {
          reject(new Error(`Cloudflare R2 upload failed (${xhr.status}). Check bucket CORS policy.`));
        }
      };

      xhr.onerror = () => {
        cleanup();
        reject(new Error('Network error while uploading file to Cloudflare R2.'));
      };

      xhr.onabort = () => {
        cleanup();
        reject(createAbortError());
      };

      xhr.open('PUT', uploadUrl, true);
      xhr.setRequestHeader('Content-Type', resolvedContentType);
      xhr.send(uploadFile);
    });

    return {
      key,
      url: data.publicUrl || '',
      downloadUrl: data.downloadUrl || undefined,
      contentType: data.contentType || resolvedContentType,
      size: typeof data.size === 'number' ? data.size : uploadFile.size,
      width: data.width ?? validation.width,
      height: data.height ?? validation.height,
      contentHash: data.contentHash || validation.contentHash,
      mode: data.mode === 'aws-s3' ? 'aws-s3' : 'cloudflare-r2',
    };
  }

  throw new Error('File storage is not configured on this server yet. The file was not uploaded.');
}

export async function uploadAssetToR2(
  file: File,
  folder: R2Folder,
  schoolId = 'success-sarthi'
): Promise<R2UploadResult> {
  return uploadAssetToR2WithProgress(file, folder, schoolId);
}

export async function deleteAssetFromR2(
  key: string
): Promise<{ ok: boolean; deleted: boolean; key: string; mode?: string }> {
  const { getFirebaseAuthHeaders } = await import('@/lib/backend/providers/firebase/auth');
  const headers = await getFirebaseAuthHeaders();
  const res = await fetch('/api/storage/r2/delete', {
    method: 'POST',
    headers,
    body: JSON.stringify({ key }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    deleted?: boolean;
    key?: string;
    mode?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to delete storage object.');
  }
  return {
    ok: Boolean(data.ok),
    deleted: Boolean(data.deleted),
    key: data.key || key,
    mode: data.mode,
  };
}

type PresignedDownloadResult = {
  downloadUrl: string;
  expiresIn: number;
  mode: string;
};

const PRESIGN_DOWNLOAD_TTL_MS = 4 * 60 * 1000;
const presignDownloadCache = new Map<
  string,
  { value: PresignedDownloadResult; expiresAt: number }
>();
const presignInFlight = new Map<string, Promise<PresignedDownloadResult>>();

export async function getPresignedDownloadUrl(
  key: string
): Promise<PresignedDownloadResult> {
  const cacheKey = key.trim();
  const now = Date.now();
  const cached = presignDownloadCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }
  if (cached) {
    presignDownloadCache.delete(cacheKey);
  }

  const existingInFlight = presignInFlight.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const requestPromise = (async (): Promise<PresignedDownloadResult> => {
    const { getFirebaseAuthHeaders } = await import('@/lib/backend/providers/firebase/auth');
    const headers = await getFirebaseAuthHeaders();
    const res = await fetch('/api/storage/r2/presign-download', {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: cacheKey }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      downloadUrl?: string;
      expiresIn?: number;
      mode?: string;
      error?: string;
    };
    if (!res.ok || !data.downloadUrl) {
      throw new Error(data.error || 'Failed to create presigned download URL.');
    }
    const result: PresignedDownloadResult = {
      downloadUrl: data.downloadUrl,
      expiresIn: Number(data.expiresIn ?? 300),
      mode: String(data.mode ?? 'cloudflare-r2'),
    };

    // Prune expired cache entries before inserting
    if (presignDownloadCache.size > 200) {
      const ts = Date.now();
      for (const [k, entry] of presignDownloadCache.entries()) {
        if (entry.expiresAt <= ts) {
          presignDownloadCache.delete(k);
        }
      }
    }

    const ttlMs =
      result.expiresIn > 60
        ? Math.min(PRESIGN_DOWNLOAD_TTL_MS, (result.expiresIn - 30) * 1000)
        : PRESIGN_DOWNLOAD_TTL_MS;
    presignDownloadCache.set(cacheKey, {
      value: result,
      expiresAt: Date.now() + ttlMs,
    });
    return result;
  })().finally(() => {
    presignInFlight.delete(cacheKey);
  });

  presignInFlight.set(cacheKey, requestPromise);
  return requestPromise;
}
