export type R2Folder =
  | 'banners'
  | 'gallery'
  | 'catalog'
  | 'admissions'
  | 'students'
  | 'receipts'
  | 'certificates'
  | 'svg-studio'
  | 'homework';

export interface R2UploadResult {
  key: string;
  url: string;
  mode: 'cloudflare-r2' | 'prototype-local';
  message?: string;
}

export interface FileValidationResult {
  ok: boolean;
  error?: string;
  width?: number;
  height?: number;
  magicHeaderHex?: string;
}

const DEFAULT_MAX_BYTES = 15 * 1024 * 1024;
const DEFAULT_ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/svg+xml',
  'application/pdf',
];

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function matchesMagicSignature(bytes: Uint8Array, mimeType: string): boolean {
  if (mimeType === 'image/jpeg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 && // R
      bytes[1] === 0x49 && // I
      bytes[2] === 0x46 && // F
      bytes[3] === 0x46 && // F
      bytes[8] === 0x57 && // W
      bytes[9] === 0x45 && // E
      bytes[10] === 0x42 && // B
      bytes[11] === 0x50 // P
    );
  }
  if (mimeType === 'application/pdf') {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0x25 && // %
      bytes[1] === 0x50 && // P
      bytes[2] === 0x44 && // D
      bytes[3] === 0x46 // F
    );
  }
  if (mimeType === 'image/svg+xml') {
    try {
      const text = new TextDecoder('utf-8', { fatal: false })
        .decode(bytes)
        .replace(/^\uFEFF/, '')
        .trimStart()
        .toLowerCase();
      return text.startsWith('<svg') || (text.startsWith('<?xml') && text.includes('<svg')) || text.startsWith('<!--');
    } catch {
      return false;
    }
  }
  return false;
}

function readImageDimensions(file: File): Promise<{ width?: number; height?: number; loadFailed?: boolean }> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve({});
  }
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    const timer = window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
      resolve({});
    }, 3000);
    img.onload = () => {
      window.clearTimeout(timer);
      const width = img.naturalWidth;
      const height = img.naturalHeight;
      URL.revokeObjectURL(objectUrl);
      resolve({ width, height });
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
      resolve({ loadFailed: true });
    };
    img.src = objectUrl;
  });
}

export async function validateUploadFile(
  file: File,
  options?: { maxBytes?: number; allowedTypes?: string[] }
): Promise<FileValidationResult> {
  if (!file || typeof file.size !== 'number' || file.size <= 0) {
    return { ok: false, error: 'Selected file is empty (0 bytes).' };
  }

  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_BYTES;
  if (file.size > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(maxBytes % (1024 * 1024) === 0 ? 0 : 1);
    return { ok: false, error: `File exceeds the maximum allowed size of ${maxMb} MB.` };
  }

  const allowedTypes = options?.allowedTypes ?? DEFAULT_ALLOWED_TYPES;
  const contentType = (file.type || '').trim().toLowerCase();
  if (!contentType || !allowedTypes.includes(contentType)) {
    return {
      ok: false,
      error: `Unsupported file type "${file.type || 'unknown'}".`,
    };
  }

  const sliceLen = contentType === 'image/svg+xml' ? Math.min(file.size, 512) : Math.min(file.size, 12);
  const headerBuffer = await file.slice(0, sliceLen).arrayBuffer();
  const headerBytes = new Uint8Array(headerBuffer);
  if (!matchesMagicSignature(headerBytes, contentType)) {
    return {
      ok: false,
      error: 'File content signature does not match the declared file type.',
    };
  }

  const magicHeaderHex = bytesToHex(headerBytes.slice(0, 12));

  if (contentType.startsWith('image/')) {
    const dims = await readImageDimensions(file);
    if (dims.loadFailed) {
      return { ok: false, error: 'Image file appears corrupted or unreadable.' };
    }
    if (
      contentType !== 'image/svg+xml' &&
      typeof dims.width === 'number' &&
      typeof dims.height === 'number' &&
      (dims.width <= 0 || dims.height <= 0 || dims.width > 16000 || dims.height > 16000)
    ) {
      return { ok: false, error: 'Image dimensions are outside supported bounds (1x1 to 16000x16000).' };
    }
    return { ok: true, width: dims.width, height: dims.height, magicHeaderHex };
  }

  return { ok: true, magicHeaderHex };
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
  const validation = await validateUploadFile(file, {
    maxBytes: !hasAuth && folder === 'admissions' ? 5 * 1024 * 1024 : DEFAULT_MAX_BYTES,
    allowedTypes:
      !hasAuth && folder === 'admissions'
        ? ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
        : DEFAULT_ALLOWED_TYPES,
  });
  if (!validation.ok) {
    throw new Error(validation.error || 'Invalid upload file.');
  }

  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const res = await fetch('/api/storage/r2/presign-upload', {
    method: 'POST',
    headers,
    signal: options?.signal,
    body: JSON.stringify({
      schoolId,
      folder,
      fileName: file.name,
      contentType: file.type || 'application/octet-stream',
      fileSize: file.size,
      magicHeaderHex: validation.magicHeaderHex,
      width: validation.width,
      height: validation.height,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    configured?: boolean;
    uploadUrl?: string;
    key?: string;
    publicUrl?: string;
    message?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to prepare Cloudflare R2 upload.');
  }

  const key = data.key || `${schoolId}/${folder}/${file.name}`;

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
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.send(file);
    });

    return {
      key,
      url: data.publicUrl || URL.createObjectURL(file),
      mode: 'cloudflare-r2',
    };
  }

  options?.onProgress?.(100);
  return {
    key,
    url: URL.createObjectURL(file),
    mode: 'prototype-local',
    message: data.message,
  };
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
