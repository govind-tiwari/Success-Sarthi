'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Crop,
  FileText,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ImageCropDialog, type CropPreset } from './ImageCropDialog';
import {
  IMAGE_TOO_LARGE_MESSAGE,
  MAGIC_HEADER_BYTES,
  MAX_IMAGE_BYTES,
  acceptForFolder,
  bytesToHex,
  cameraAcceptForFolder,
  folderAllowsSelectedMime,
  folderAllowsStoredMime,
  folderMimeError,
  mimeForExtension,
  normalizeClaimedMime,
  sha256Hex,
  sniffMime,
  uploadRequirementsText,
  validateUploadHeader,
} from '@/lib/storage/imageUpload';
import { decodeImageOnce, releaseDecodedImage } from '@/lib/storage/decodeImage';
import { SchoolLogoLoader } from './SchoolLogoLoader';
import { SafeImage } from '../SafeImage';

export type UploadFolder =
  | 'banners'
  | 'gallery'
  | 'catalog'
  | 'logo'
  | 'admissions'
  | 'students'
  | 'staff'
  | 'homework'
  | 'receipts'
  | 'certificates'
  | 'svg-studio'
  | 'payment-qr'
  | 'payment-proofs';

export interface UploadedAsset {
  key: string;
  url: string;
  name: string;
  contentType: string;
  /** Real byte size when known; omitted for pre-existing assets whose size
   * was never recorded (never fabricate 0/1-byte placeholders). */
  size?: number;
  mode?: string;
  width?: number;
  height?: number;
  contentHash?: string;
  /** Short-lived presigned GET for preview/edit; never persist this. */
  downloadUrl?: string;
}

export interface UploadFileMeta {
  contentType: string;
  width?: number;
  height?: number;
  contentHash?: string;
  magicHeaderHex: string;
}

export interface UnifiedFileUploaderProps {
  folder: UploadFolder;
  schoolId?: string;
  accept?: string;
  maxSizeMb?: number;
  cropPreset?: CropPreset;
  enableCrop?: boolean;
  multiple?: boolean;
  allowCamera?: boolean;
  cameraFacing?: 'user' | 'environment';
  allowUnauthenticated?: boolean;
  deleteRemoteOnRemove?: boolean;
  value?: UploadedAsset | UploadedAsset[] | null;
  onUploaded?: (asset: UploadedAsset | UploadedAsset[]) => void;
  onRemove?: (asset: UploadedAsset) => void;
  onUploadingChange?: (uploading: boolean) => void;
  schoolLogoUrl?: string | null;
  schoolName?: string;
  label?: string;
  hint?: string;
  disabled?: boolean;
  className?: string;
}

interface UploadTask {
  id: string;
  file: File;
  signature: string;
  meta: UploadFileMeta;
  progress: number;
  status: 'queued' | 'uploading' | 'error';
  error?: string;
  replaceKey?: string;
  previewUrl?: string;
}

interface CropQueueItem {
  file: File;
  signature: string;
  meta: UploadFileMeta;
  replaceAsset?: UploadedAsset;
}

const MAX_CONCURRENT_UPLOADS = 3;
const MAX_FILES_PER_BATCH = 30;

/**
 * Intersect a caller-supplied accept with the folder matrix so an explicit
 * field can narrow formats but can never widen them (e.g. `image/*` or a
 * forgotten PDF rule cannot make a logo/passport field accept PDF/SVG).
 */
function filterAcceptForFolder(accept: string | undefined, folder: UploadFolder): string {
  const folderAccept = acceptForFolder(folder);
  if (!accept || accept.trim() === '' || accept.trim() === '*') return folderAccept;
  const rules = accept
    .split(',')
    .map((rule) => rule.trim().toLowerCase())
    .filter(Boolean);
  const kept = rules.filter((rule) => {
    if (rule === 'image/*' || rule === '*/*') return false;
    const mime = rule.startsWith('.') ? mimeForExtension(rule.slice(1)) : rule;
    return mime !== null && folderAllowsSelectedMime(folder, mime);
  });
  // A wildcard expands to the folder's image types (never SVG/PDF beyond
  // the matrix), instead of narrowing the field to its other rules.
  if (rules.includes('image/*') || rules.includes('*/*')) {
    const imageRules = folderAccept
      .split(',')
      .filter((rule) => rule !== 'application/pdf' && rule !== '.pdf');
    return Array.from(new Set([...imageRules, ...kept])).join(',');
  }
  return kept.length > 0 ? Array.from(new Set(kept)).join(',') : folderAccept;
}
// Crop re-encodes, so it is limited to still raster formats. GIF is uploaded
// as-is to preserve animation; SVG/PDF are never cropped.
const CROPPABLE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const HEADER_SLICE_BYTES = 256 * 1024;

function inferPresetFromFolder(folder: UploadFolder): CropPreset {
  switch (folder) {
    case 'banners':
      return 'banner';
    case 'gallery':
      return 'gallery';
    case 'students':
    case 'staff':
      return 'portrait';
    default:
      return 'free';
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function buildFileSignature(file: File): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

function matchesAcceptRule(file: File, resolvedMime: string, accept?: string): boolean {
  if (!accept || accept.trim() === '' || accept.trim() === '*') return true;
  const rules = accept
    .split(',')
    .map((r) => r.trim().toLowerCase())
    .filter(Boolean);
  if (rules.length === 0) return true;

  const lowerName = file.name.toLowerCase();
  const lowerMime = resolvedMime.toLowerCase();
  // A converted BMP/HEIC becomes WebP/JPEG, so accept it when the field
  // accepts the conversion target even if it does not list the source type.
  const convertible = ['image/bmp', 'image/heic', 'image/heif'].includes(lowerMime);

  return rules.some((rule) => {
    if (rule.startsWith('.')) {
      if (lowerName.endsWith(rule)) return true;
      return convertible && (rule === '.webp' || rule === '.jpg' || rule === '.jpeg');
    }
    if (rule.endsWith('/*')) return lowerMime.startsWith(rule.slice(0, -1));
    if (lowerMime === rule) return true;
    return convertible && (rule === 'image/webp' || rule === 'image/jpeg');
  });
}

async function readRetainedDimensions(
  file: File
): Promise<{ width?: number; height?: number; loadFailed?: boolean }> {
  try {
    const decoded = await decodeImageOnce(file);
    return { width: decoded.width, height: decoded.height };
  } catch {
    return { loadFailed: true };
  }
}

async function validateFileForUpload(
  file: File,
  maxPdfMb: number,
  accept?: string,
  folder?: UploadFolder,
  retainDecodeForCrop = false
): Promise<
  | { ok: true; meta: UploadFileMeta; needsConversion: boolean }
  | { ok: false; error: string }
> {
  if (file.size <= 0) {
    return { ok: false, error: `"${file.name}" is empty (0 bytes).` };
  }

  const headerBytes = new Uint8Array(
    await file.slice(0, Math.min(file.size, HEADER_SLICE_BYTES)).arrayBuffer()
  );
  const sniffed = sniffMime(headerBytes);
  const claimed = normalizeClaimedMime(file.type);
  const looksLikeImage = sniffed?.startsWith('image/') ?? claimed.startsWith('image/');

  // One rule everywhere: an image over 5 MiB gets exactly this message.
  if (looksLikeImage && file.size > MAX_IMAGE_BYTES) {
    return { ok: false, error: IMAGE_TOO_LARGE_MESSAGE };
  }
  if (!looksLikeImage && file.size > maxPdfMb * 1024 * 1024) {
    return { ok: false, error: `File size must be ${maxPdfMb} MB or less.` };
  }

  if (sniffed && folder && !folderAllowsSelectedMime(folder, sniffed)) {
    return { ok: false, error: folderMimeError(folder, sniffed) };
  }
  if (sniffed && !matchesAcceptRule(file, sniffed, accept)) {
    return { ok: false, error: `"${file.name}" (${sniffed}) is not accepted for this field.` };
  }

  const svgText = sniffed === 'image/svg+xml' ? await file.text() : null;
  const validation = validateUploadHeader({
    fileSize: file.size,
    headerBytes,
    declaredMime: file.type || null,
    maxNonImageBytes: maxPdfMb * 1024 * 1024,
    svgText,
  });
  if (validation.ok === false) {
    return { ok: false, error: validation.error };
  }

  let width = validation.dimensions?.width;
  let height = validation.dimensions?.height;
  // Decode exactly once (retained for the crop dialog/render) when header
  // dimensions are missing or the file is headed to the cropper, so a
  // corrupt/truncated image fails here instead of inside the crop dialog.
  const willCrop =
    retainDecodeForCrop && CROPPABLE_IMAGE_TYPES.has(validation.contentType);
  if (
    validation.contentType.startsWith('image/') &&
    validation.contentType !== 'image/svg+xml' &&
    !validation.needsConversion &&
    (!width || !height || willCrop)
  ) {
    const dims = await readRetainedDimensions(file);
    if (dims.loadFailed) {
      return {
        ok: false,
        error: willCrop
          ? `"${file.name}" could not be decoded for cropping in this browser. Convert it to JPG, PNG, or WebP and try again.`
          : `"${file.name}" appears corrupted or unreadable.`,
      };
    }
    width = width ?? dims.width;
    height = height ?? dims.height;
    if (!willCrop) releaseDecodedImage(file);
  }

  const contentHash = (await sha256Hex(await file.arrayBuffer())) ?? undefined;
  return {
    ok: true,
    needsConversion: validation.needsConversion,
    meta: {
      contentType: validation.contentType,
      width,
      height,
      contentHash,
      magicHeaderHex: bytesToHex(headerBytes.subarray(0, MAGIC_HEADER_BYTES)),
    },
  };
}

export const UnifiedFileUploader: React.FC<UnifiedFileUploaderProps> = ({
  folder,
  schoolId = 'success-sarthi',
  accept,
  maxSizeMb,
  cropPreset,
  enableCrop = true,
  multiple = false,
  allowCamera = false,
  cameraFacing,
  allowUnauthenticated = false,
  deleteRemoteOnRemove = false,
  value,
  onUploaded,
  onRemove,
  onUploadingChange,
  schoolLogoUrl,
  schoolName,
  label,
  hint,
  disabled = false,
  className = '',
}) => {
  // maxSizeMb governs PDFs only; images are always capped at 5 MiB.
  const maxPdfMb = maxSizeMb ?? (allowUnauthenticated ? 5 : 15);
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const localObjectUrlsRef = useRef<Set<string>>(new Set());
  const fileCacheRef = useRef<Map<string, File>>(new Map());
  const uploadQueueRef = useRef<Array<() => Promise<void>>>([]);
  const activeUploadsRef = useRef(0);
  const uploadedHashesRef = useRef<Set<string>>(new Set());

  const [isDragging, setIsDragging] = useState(false);
  const [tasks, setTasks] = useState<UploadTask[]>([]);
  const [cropQueue, setCropQueue] = useState<CropQueueItem[]>([]);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState<string>('');
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [localPreviews, setLocalPreviews] = useState<Record<string, string>>({});

  const resolvedPreset = cropPreset ?? inferPresetFromFolder(folder);
  const resolvedAccept = useMemo(
    () => filterAcceptForFolder(accept, folder),
    [accept, folder]
  );
  const resolvedCameraFacing =
    cameraFacing ?? (resolvedPreset === 'portrait' || folder === 'students' ? 'user' : 'environment');

  const assets = useMemo<UploadedAsset[]>(() => {
    if (!value) return [];
    return Array.isArray(value) ? value : [value];
  }, [value]);

  const assetsRef = useRef<UploadedAsset[]>(assets);
  assetsRef.current = assets;
  const tasksRef = useRef<UploadTask[]>(tasks);
  tasksRef.current = tasks;
  const cropQueueRef = useRef<CropQueueItem[]>(cropQueue);
  cropQueueRef.current = cropQueue;

  // Cleanup active XHR requests and created object URLs on unmount
  useEffect(() => {
    const controllers = controllersRef.current;
    const urls = localObjectUrlsRef.current;
    const queue = uploadQueueRef.current;
    return () => {
      controllers.forEach((ctrl) => ctrl.abort());
      controllers.clear();
      queue.length = 0;
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const createTrackedObjectUrl = useCallback((file: File): string => {
    const url = URL.createObjectURL(file);
    localObjectUrlsRef.current.add(url);
    return url;
  }, []);

  const revokeTrackedUrlIfOwned = useCallback((url?: string) => {
    if (url && localObjectUrlsRef.current.has(url)) {
      URL.revokeObjectURL(url);
      localObjectUrlsRef.current.delete(url);
    }
  }, []);

  const deleteRemoteAsset = useCallback(
    async (asset: UploadedAsset): Promise<void> => {
      const headers: Record<string, string> = allowUnauthenticated
        ? { 'Content-Type': 'application/json' }
        : await (await import('@/lib/backend/providers/firebase/auth')).getFirebaseAuthHeaders();
      const res = await fetch('/api/storage/r2/delete', {
        method: 'POST',
        headers,
        body: JSON.stringify({ key: asset.key, schoolId }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Failed to delete remote file.');
      }
    },
    [allowUnauthenticated, schoolId]
  );

  const xhrUpload = useCallback(
    async (
      file: File,
      meta: UploadFileMeta,
      signal: AbortSignal,
      onProgress: (pct: number) => void
    ): Promise<UploadedAsset> => {
      if (meta.contentType.startsWith('image/') && file.size > MAX_IMAGE_BYTES) {
        throw new Error(IMAGE_TOO_LARGE_MESSAGE);
      }
      const headers: Record<string, string> = allowUnauthenticated
        ? { 'Content-Type': 'application/json' }
        : await (await import('@/lib/backend/providers/firebase/auth')).getFirebaseAuthHeaders();

      const presignRes = await fetch('/api/storage/r2/presign-upload', {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify({
          schoolId,
          folder,
          fileName: file.name,
          contentType: meta.contentType,
          fileSize: file.size,
          magicHeaderHex: meta.magicHeaderHex,
          width: meta.width,
          height: meta.height,
          contentHash: meta.contentHash,
        }),
      });

      const data = (await presignRes.json().catch(() => ({}))) as {
        error?: string;
        configured?: boolean;
        uploadUrl?: string;
        key?: string;
        publicUrl?: string | null;
        downloadUrl?: string | null;
        mode?: string;
        contentType?: string;
        size?: number;
        width?: number;
        height?: number;
        contentHash?: string;
        message?: string;
      };

      if (!presignRes.ok) {
        throw new Error(data.error || `Failed to prepare upload (${presignRes.status}).`);
      }
      // Storage unavailable must fail loudly. The old prototype-local
      // branch reported success with an empty URL, which consumers then
      // persisted as a cleared logo/photo.
      if (!data.configured || !data.uploadUrl || !data.key) {
        throw new Error(
          data.error ||
            data.message ||
            'File storage is not configured on this server yet. The file was not uploaded; please contact the system administrator.'
        );
      }

      if (data.configured && data.uploadUrl) {
        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          const abortHandler = () => xhr.abort();
          signal.addEventListener('abort', abortHandler, { once: true });

          xhr.open('PUT', data.uploadUrl!);
          xhr.setRequestHeader('Content-Type', meta.contentType);

          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable && event.total > 0) {
              const pct = Math.min(99, Math.max(1, Math.round((event.loaded / event.total) * 100)));
              onProgress(pct);
            }
          };

          xhr.onload = () => {
            signal.removeEventListener('abort', abortHandler);
            if (xhr.status >= 200 && xhr.status < 300) {
              onProgress(100);
              resolve();
            } else {
              reject(new Error(`Storage upload failed (HTTP ${xhr.status}). Check bucket CORS policy.`));
            }
          };

          xhr.onerror = () => {
            signal.removeEventListener('abort', abortHandler);
            reject(new Error('Network error during file upload.'));
          };

          xhr.onabort = () => {
            signal.removeEventListener('abort', abortHandler);
            reject(new DOMException('Upload cancelled', 'AbortError'));
          };

          xhr.send(file);
        });

        const resolvedKey = data.key;
        const persistedUrl = data.publicUrl && !data.publicUrl.startsWith('blob:') ? data.publicUrl : '';
        if (!persistedUrl) {
          const previewUrl = createTrackedObjectUrl(file);
          setLocalPreviews((prev) => ({ ...prev, [resolvedKey]: previewUrl }));
        }
        return {
          key: resolvedKey,
          url: persistedUrl,
          name: file.name,
          contentType: data.contentType || meta.contentType,
          size: typeof data.size === 'number' ? data.size : file.size,
          mode: data.mode || 'cloudflare-r2',
          width: data.width ?? meta.width,
          height: data.height ?? meta.height,
          contentHash: data.contentHash || meta.contentHash,
          downloadUrl: data.downloadUrl || undefined,
        };
      }
      throw new Error('File storage is not configured on this server yet. The file was not uploaded.');
    },
    [allowUnauthenticated, createTrackedObjectUrl, folder, schoolId]
  );

  const pumpUploadQueue = useCallback(() => {
    while (activeUploadsRef.current < MAX_CONCURRENT_UPLOADS && uploadQueueRef.current.length > 0) {
      const job = uploadQueueRef.current.shift()!;
      activeUploadsRef.current += 1;
      void job().finally(() => {
        activeUploadsRef.current -= 1;
        pumpUploadQueue();
      });
    }
  }, []);

  const startUpload = useCallback(
    (file: File, meta: UploadFileMeta, signature: string, replaceAsset?: UploadedAsset) => {
      const taskId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const controller = new AbortController();
      controllersRef.current.set(taskId, controller);
      const previewUrl = meta.contentType.startsWith('image/')
        ? createTrackedObjectUrl(file)
        : undefined;

      setTasks((prev) => [
        ...prev,
        {
          id: taskId,
          file,
          signature,
          meta,
          progress: 0,
          status: 'queued',
          replaceKey: replaceAsset?.key,
          previewUrl,
        },
      ]);

      const run = async () => {
        if (controller.signal.aborted) {
          revokeTrackedUrlIfOwned(previewUrl);
          setTasks((prev) => prev.filter((t) => t.id !== taskId));
          return;
        }
        setTasks((prev) =>
          prev.map((t) => (t.id === taskId ? { ...t, status: 'uploading', progress: 5 } : t))
        );
        setAnnouncement(`Uploading ${file.name}`);
        try {
          const uploaded = await xhrUpload(file, meta, controller.signal, (pct) => {
            setTasks((prev) =>
              prev.map((t) => (t.id === taskId ? { ...t, progress: pct } : t))
            );
          });

          controllersRef.current.delete(taskId);
          // Bounded cache for crop-editing; oldest entries are dropped.
          fileCacheRef.current.set(uploaded.key, file);
          while (fileCacheRef.current.size > 10) {
            const oldest = fileCacheRef.current.keys().next().value as string;
            fileCacheRef.current.delete(oldest);
          }
          if (meta.contentHash) uploadedHashesRef.current.add(meta.contentHash);
          revokeTrackedUrlIfOwned(previewUrl);
          setTasks((prev) => prev.filter((t) => t.id !== taskId));

          if (replaceAsset) {
            revokeTrackedUrlIfOwned(replaceAsset.url);
            setLocalPreviews((prev) => {
              const oldPreview = prev[replaceAsset.key];
              if (!oldPreview) return prev;
              revokeTrackedUrlIfOwned(oldPreview);
              const next = { ...prev };
              delete next[replaceAsset.key];
              return next;
            });
            fileCacheRef.current.delete(replaceAsset.key);
            // Do not leave the replaced object orphaned in storage.
            if (deleteRemoteOnRemove && replaceAsset.key && replaceAsset.key.includes('/') && replaceAsset.key !== uploaded.key) {
              deleteRemoteAsset(replaceAsset).catch((err) => {
                setBannerError(
                  err instanceof Error
                    ? `New image uploaded, but the old file could not be deleted: ${err.message}`
                    : 'New image uploaded, but the old file could not be deleted.'
                );
              });
            }
          }

          if (multiple) {
            const currentList = assetsRef.current;
            const nextList = replaceAsset
              ? currentList.map((item) => (item.key === replaceAsset.key ? uploaded : item))
              : [...currentList, uploaded];
            assetsRef.current = nextList;
            onUploaded?.(nextList);
          } else {
            assetsRef.current = [uploaded];
            onUploaded?.(uploaded);
          }
          setAnnouncement(`Uploaded ${file.name}`);
        } catch (err) {
          controllersRef.current.delete(taskId);
          if (err instanceof DOMException && err.name === 'AbortError') {
            revokeTrackedUrlIfOwned(previewUrl);
            setTasks((prev) => prev.filter((t) => t.id !== taskId));
            setAnnouncement(`Cancelled upload of ${file.name}`);
            return;
          }
          const message = err instanceof Error ? err.message : 'Upload failed.';
          setTasks((prev) =>
            prev.map((t) =>
              t.id === taskId ? { ...t, status: 'error', error: message } : t
            )
          );
          setAnnouncement(`Upload failed for ${file.name}: ${message}`);
        }
      };

      uploadQueueRef.current.push(run);
      pumpUploadQueue();
    },
    [createTrackedObjectUrl, deleteRemoteAsset, deleteRemoteOnRemove, multiple, onUploaded, pumpUploadQueue, revokeTrackedUrlIfOwned, xhrUpload]
  );

  const handleIncomingFiles = useCallback(
    async (fileList: FileList | File[]) => {
      if (disabled) return;
      const picked = Array.from(fileList);
      if (picked.length === 0) return;

      setBannerError(null);
      const errors: string[] = [];
      let candidates = multiple ? picked : [picked[0]];
      if (candidates.length > MAX_FILES_PER_BATCH) {
        errors.push(
          `Only the first ${MAX_FILES_PER_BATCH} files were taken. Please upload the rest in another batch.`
        );
        candidates = candidates.slice(0, MAX_FILES_PER_BATCH);
      }
      const toCrop: CropQueueItem[] = [];
      const directUploads: { file: File; meta: UploadFileMeta; signature: string }[] = [];

      // Batch-local duplicate tracking: state updates are async, so checking
      // only tasks/cropQueue would let duplicates inside one batch through.
      const seenSignatures = new Set<string>([
        ...tasksRef.current.map((t) => t.signature),
        ...cropQueueRef.current.map((c) => c.signature),
      ]);
      const seenHashes = new Set<string>([
        ...uploadedHashesRef.current,
        ...tasksRef.current.map((t) => t.meta.contentHash).filter(Boolean) as string[],
        ...cropQueueRef.current.map((c) => c.meta.contentHash).filter(Boolean) as string[],
        ...assetsRef.current.map((a) => a.contentHash).filter(Boolean) as string[],
      ]);

      // Each file is validated independently: valid files proceed even when
      // others in the batch fail (partial success), with every failure named.
      for (const file of candidates) {
        const signature = buildFileSignature(file);
        if (seenSignatures.has(signature)) {
          errors.push(`"${file.name}" is already selected or uploaded.`);
          continue;
        }

        const validation = await validateFileForUpload(file, maxPdfMb, resolvedAccept, folder, enableCrop);
        if ('error' in validation) {
          errors.push(
            validation.error === IMAGE_TOO_LARGE_MESSAGE
              ? IMAGE_TOO_LARGE_MESSAGE
              : validation.error
          );
          continue;
        }

        if (validation.meta.contentHash && seenHashes.has(validation.meta.contentHash)) {
          errors.push(`"${file.name}" is already selected or uploaded.`);
          continue;
        }
        const isDuplicateInAssets =
          multiple &&
          !validation.meta.contentHash &&
          assetsRef.current.some((a) => a.name === file.name && typeof a.size === 'number' && a.size === file.size);
        if (isDuplicateInAssets) {
          errors.push(`"${file.name}" is already selected or uploaded.`);
          continue;
        }
        seenSignatures.add(signature);
        if (validation.meta.contentHash) seenHashes.add(validation.meta.contentHash);

        let uploadFile = file;
        let meta = validation.meta;
        if (validation.needsConversion) {
          try {
            const { convertImageFileToStoredFormat } = await import('@/lib/storage/convertImage');
            uploadFile = await convertImageFileToStoredFormat(file, meta.contentType);
            const revalidated = await validateFileForUpload(uploadFile, maxPdfMb, resolvedAccept, folder, enableCrop);
            if ('error' in revalidated) {
              errors.push(revalidated.error);
              continue;
            }
            meta = revalidated.meta;
          } catch (err) {
            errors.push(err instanceof Error ? err.message : `Could not convert "${file.name}".`);
            continue;
          }
        }

        // Validation already performed the single retained decode for
        // croppable files; do not decode again here.
        const shouldAutoCrop = enableCrop && CROPPABLE_IMAGE_TYPES.has(meta.contentType);
        if (shouldAutoCrop) {
          toCrop.push({ file: uploadFile, signature, meta });
        } else {
          directUploads.push({ file: uploadFile, meta, signature });
        }
      }

      if (errors.length > 0) {
        // Keep the exact 5 MB message intact and de-duplicated.
        setBannerError(Array.from(new Set(errors)).join(' '));
      }

      if (toCrop.length > 0) {
        setCropQueue((prev) => [...prev, ...toCrop]);
      }

      for (const item of directUploads) {
        releaseDecodedImage(item.file);
        startUpload(item.file, item.meta, item.signature);
      }
    },
    [disabled, enableCrop, folder, maxPdfMb, multiple, resolvedAccept, startUpload]
  );

  const activeCropItem = cropQueue[0] ?? null;

  const handleCropCancel = useCallback(() => {
    const cancelled = cropQueue[0];
    setCropQueue((prev) => prev.slice(1));
    if (cancelled) {
      setAnnouncement(`Cancelled crop for ${cancelled.file.name}`);
    }
  }, [cropQueue]);

  const handleCropConfirm = useCallback(
    (croppedFile: File) => {
      const current = cropQueue[0];
      setCropQueue((prev) => prev.slice(1));
      if (!current) return;
      void (async () => {
        const validation = await validateFileForUpload(croppedFile, maxPdfMb, resolvedAccept, folder);
        if ('error' in validation) {
          setBannerError(validation.error);
          return;
        }
        startUpload(croppedFile, validation.meta, current.signature, current.replaceAsset);
      })();
    },
    [cropQueue, folder, maxPdfMb, resolvedAccept, startUpload]
  );

  const handleUseOriginalFromCrop = useCallback(() => {
    const current = cropQueue[0];
    setCropQueue((prev) => prev.slice(1));
    if (!current) return;
    // Use Original is only safe if the original itself is a stored format
    // for this folder within the size cap. Re-validate at click time so a
    // stale queue entry can never bypass the matrix/size rules.
    void (async () => {
      const validation = await validateFileForUpload(
        current.file,
        maxPdfMb,
        resolvedAccept,
        folder
      );
      if ('error' in validation) {
        setBannerError(`Original image cannot be used: ${validation.error}`);
        return;
      }
      if (
        validation.needsConversion ||
        !folderAllowsStoredMime(folder, validation.meta.contentType) ||
        current.file.size > MAX_IMAGE_BYTES
      ) {
        setBannerError('Original image cannot be used for this field. Please apply a crop instead.');
        return;
      }
      setBannerError(null);
      startUpload(current.file, validation.meta, current.signature, current.replaceAsset);
    })();
  }, [cropQueue, folder, maxPdfMb, resolvedAccept, startUpload]);

  const canUseOriginal = Boolean(
    activeCropItem &&
      folderAllowsStoredMime(folder, activeCropItem.meta.contentType) &&
      activeCropItem.file.size <= MAX_IMAGE_BYTES
  );

  const handleEditExistingImage = useCallback(async (asset: UploadedAsset) => {
    setBannerError(null);
    try {
      let sourceFile = fileCacheRef.current.get(asset.key);
      if (!sourceFile) {
        // Prefer a fresh presigned GET for the real storage key: the
        // persisted public URL may be absent (no public base), expired
        // (signed) or stale. Fall back to the persisted URL, then to a
        // local preview, and fail loudly with the reason.
        const candidates: string[] = [];
        if (asset.key && asset.key.includes('/')) {
          try {
            const { getPresignedDownloadUrl } = await import('@/lib/storage/r2');
            const presigned = await getPresignedDownloadUrl(asset.key);
            if (presigned.downloadUrl) candidates.push(presigned.downloadUrl);
          } catch {
            // fall through to persisted URL below
          }
        }
        if (asset.downloadUrl) candidates.push(asset.downloadUrl);
        if (asset.url && !asset.url.startsWith('blob:')) candidates.push(asset.url);
        if (localPreviews[asset.key]) candidates.push(localPreviews[asset.key]);
        if (candidates.length === 0) {
          throw new Error(
            'Unable to load this image for editing: no storage key or URL is recorded for it. Re-upload the image to edit it.'
          );
        }
        let blob: Blob | null = null;
        let lastError = '';
        for (const candidate of Array.from(new Set(candidates))) {
          try {
            const res = await fetch(candidate);
            if (!res.ok) {
              lastError = `HTTP ${res.status}`;
              continue;
            }
            blob = await res.blob();
            break;
          } catch (err) {
            lastError = err instanceof Error ? err.message : 'network error';
          }
        }
        if (!blob) {
          throw new Error(
            `Unable to load image for editing (${lastError || 'download failed'}). Check storage configuration/CORS or re-upload the image.`
          );
        }
        if (blob.size <= 0 || blob.size > MAX_IMAGE_BYTES) {
          throw new Error(
            blob.size > MAX_IMAGE_BYTES
              ? IMAGE_TOO_LARGE_MESSAGE
              : 'Stored image is empty (0 bytes) and cannot be edited.'
          );
        }
        const headerBytes = new Uint8Array(
          await blob.slice(0, Math.min(blob.size, HEADER_SLICE_BYTES)).arrayBuffer()
        );
        const sniffed = sniffMime(headerBytes);
        if (!sniffed || !CROPPABLE_IMAGE_TYPES.has(sniffed)) {
          throw new Error(
            `Stored file is ${sniffed || 'an unknown type'} and cannot be crop-edited. Re-upload a JPG, PNG or WebP image.`
          );
        }
        const realName =
          asset.name && asset.name.includes('.')
            ? asset.name
            : asset.key.split('/').pop() || `image.${sniffed.split('/')[1]}`;
        sourceFile = new File([blob], realName, {
          type: sniffed,
          lastModified: Date.now(),
        });
        if (asset.key) fileCacheRef.current.set(asset.key, sourceFile);
      }
      const validation = await validateFileForUpload(
        sourceFile,
        maxPdfMb,
        resolvedAccept,
        folder,
        true
      );
      if ('error' in validation) {
        throw new Error(validation.error);
      }
      setCropQueue((prev) => [
        ...prev,
        {
          file: sourceFile!,
          signature: buildFileSignature(sourceFile!),
          meta: validation.meta,
          replaceAsset: asset,
        },
      ]);
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Unable to open crop editor for this image.'
      );
    }
  }, [folder, localPreviews, maxPdfMb, resolvedAccept]);

  const handleCancelTask = useCallback(
    (taskId: string) => {
      const task = tasksRef.current.find((t) => t.id === taskId);
      const controller = controllersRef.current.get(taskId);
      if (controller) {
        controller.abort();
      }
      if (!controller || task?.status !== 'uploading') {
        // Queued or failed task: remove it and free its preview.
        revokeTrackedUrlIfOwned(task?.previewUrl);
        setTasks((prev) => prev.filter((t) => t.id !== taskId));
      }
    },
    [revokeTrackedUrlIfOwned]
  );

  const handleRetryTask = useCallback(
    (task: UploadTask) => {
      revokeTrackedUrlIfOwned(task.previewUrl);
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      const replaceAsset = task.replaceKey
        ? assetsRef.current.find((a) => a.key === task.replaceKey)
        : undefined;
      startUpload(task.file, task.meta, task.signature, replaceAsset);
    },
    [revokeTrackedUrlIfOwned, startUpload]
  );

  const handleRemoveAsset = useCallback(
    async (asset: UploadedAsset) => {
      setBannerError(null);
      if (deleteRemoteOnRemove && asset.key && asset.key.includes('/')) {
        setRemovingKey(asset.key);
        try {
          await deleteRemoteAsset(asset);
        } catch (err) {
          setBannerError(
            err instanceof Error ? err.message : 'Could not delete file from remote storage.'
          );
          setRemovingKey(null);
          return;
        } finally {
          setRemovingKey(null);
        }
      }

      revokeTrackedUrlIfOwned(asset.url);
      setLocalPreviews((prev) => {
        const oldPreview = prev[asset.key];
        if (!oldPreview) return prev;
        revokeTrackedUrlIfOwned(oldPreview);
        const next = { ...prev };
        delete next[asset.key];
        return next;
      });
      fileCacheRef.current.delete(asset.key);
      if (asset.contentHash) uploadedHashesRef.current.delete(asset.contentHash);
      onRemove?.(asset);
      setAnnouncement(`Removed ${asset.name}`);
    },
    [deleteRemoteAsset, deleteRemoteOnRemove, onRemove, revokeTrackedUrlIfOwned]
  );

  const isUploadingAny = tasks.some((t) => t.status === 'uploading' || t.status === 'queued');
  useEffect(() => {
    onUploadingChange?.(isUploadingAny);
  }, [isUploadingAny, onUploadingChange]);

  return (
    <div className={`space-y-3 ${className}`}>
      {label && (
        <label htmlFor={inputId} className="block text-sm font-medium text-[#0F2942]">
          {label}
        </label>
      )}

      {/* Hidden File Inputs */}
      <input
        id={inputId}
        ref={fileInputRef}
        type="file"
        accept={resolvedAccept}
        multiple={multiple}
        disabled={disabled}
        onChange={(e) => {
          if (e.target.files) {
            void handleIncomingFiles(e.target.files);
          }
          e.target.value = '';
        }}
        className="sr-only"
      />

      {allowCamera && (
        <input
          ref={cameraInputRef}
          type="file"
          accept={cameraAcceptForFolder(folder)}
          capture={resolvedCameraFacing}
          disabled={disabled}
          aria-label="Capture photo with camera"
          onChange={(e) => {
            if (e.target.files) {
              void handleIncomingFiles(e.target.files);
            }
            e.target.value = '';
          }}
          className="sr-only"
        />
      )}

      {/* Dropzone */}
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        aria-label={label ? `Choose file for ${label}` : 'Choose file to upload'}
        onClick={() => {
          if (!disabled) fileInputRef.current?.click();
        }}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!disabled) setIsDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!disabled && !isDragging) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setIsDragging(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
          if (!disabled && e.dataTransfer.files?.length) {
            void handleIncomingFiles(e.dataTransfer.files);
          }
        }}
        className={`rounded-xl border-2 border-dashed p-4 text-center transition-colors sm:p-5 ${disabled ? '' : 'cursor-pointer'} ${
          disabled
            ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-60'
            : isDragging
              ? 'border-[#0F2942] bg-[#0F2942]/5 ring-2 ring-[#0F2942]/20'
              : 'border-slate-300 bg-white hover:border-[#0F2942]/50 hover:bg-slate-50/60'
        }`}
      >
        <div className="mx-auto flex max-w-md flex-col items-center gap-2.5">
          {isUploadingAny ? (
            <SchoolLogoLoader
              logoUrl={schoolLogoUrl}
              schoolName={schoolName}
              size="md"
              inline
              label="Uploading…"
            />
          ) : (
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-[#0F2942]">
              <Upload className="h-5 w-5" aria-hidden="true" />
            </div>
          )}

          <div className="space-y-0.5">
            <p className="text-sm font-medium text-slate-800">
              Drag and drop {multiple ? 'files' : 'a file'} here, or browse from your device
            </p>
            {hint && (
              <p className="text-xs leading-relaxed text-slate-600">{hint}</p>
            )}
            <p className="text-xs leading-relaxed text-slate-600">
              {/* Formats + "up to 5 MB each" + ratio, before selection */}
              {uploadRequirementsText(
                folder,
                enableCrop
                  ? resolvedPreset === 'logo'
                    ? '1:1'
                    : resolvedPreset === 'portrait'
                      ? '3:4'
                      : resolvedPreset === 'banner'
                        ? '16:9'
                        : resolvedPreset === 'gallery'
                          ? '4:3'
                          : 'free'
                  : undefined
              )}{' '}
              {enableCrop
                ? 'Crop opens for JPG, PNG and WebP; other allowed types upload without crop.'
                : 'Files upload without crop.'}
              {disabled ? ' Upload is currently disabled for this field.' : ''}
            </p>
          </div>

          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}
              aria-label={
                multiple
                  ? label
                    ? `Browse Files for ${label}`
                    : 'Browse Files to upload'
                  : label
                    ? `Browse File for ${label}`
                    : 'Browse File to upload'
              }
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F2942] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1A3D5C] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Browse {multiple ? 'Files' : 'File'}
            </button>

            {allowCamera && (
              <button
                type="button"
                disabled={disabled}
                onClick={(e) => { e.stopPropagation(); cameraInputRef.current?.click(); }}
                aria-label="Use Camera to take photo"
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F2942] transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                Use Camera
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Validation / Upload Error Banner */}
      {bannerError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
            <span>{bannerError}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            aria-label="Dismiss error message"
            className="rounded p-0.5 text-rose-700 hover:bg-rose-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Active Upload Tasks & Failures */}
      {tasks.length > 0 && (
        <ul className="space-y-2" aria-label="Active uploads">
          {tasks.map((task) => (
            <li
              key={task.id}
              className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 text-xs"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  {task.previewUrl ? (
                    <img
                      src={task.previewUrl}
                      alt=""
                      className="h-11 w-11 shrink-0 rounded-md border border-slate-200 object-cover"
                    />
                  ) : task.status === 'error' ? (
                    <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                  ) : (
                    <SchoolLogoLoader
                      logoUrl={schoolLogoUrl}
                      schoolName={schoolName}
                      size="sm"
                      inline
                    />
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-800">{task.file.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {formatFileSize(task.file.size)}
                      {task.status === 'uploading'
                        ? ` • ${task.progress}%`
                        : task.status === 'queued'
                          ? ' • Waiting to upload'
                          : ''}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {task.status === 'error' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleRetryTask(task)}
                        aria-label={`Retry uploading ${task.file.name}`}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-[#0F2942] hover:bg-slate-100 cursor-pointer"
                      >
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        Retry
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCancelTask(task.id)}
                        aria-label={`Dismiss failed upload ${task.file.name}`}
                        className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleCancelTask(task.id)}
                      aria-label={`Cancel uploading ${task.file.name}`}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              {task.status === 'uploading' || task.status === 'queued' ? (
                <div
                  role="progressbar"
                  aria-label={`Upload progress for ${task.file.name}`}
                  aria-valuenow={task.progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200"
                >
                  <div
                    className="h-full rounded-full bg-[#0F2942] transition-[width] duration-150 motion-reduce:transition-none"
                    style={{ width: `${task.progress}%` }}
                  />
                </div>
              ) : (
                task.error && (
                  <p className="mt-1.5 text-xs font-medium text-rose-700">{task.error}</p>
                )
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Uploaded Asset Previews */}
      {assets.length > 0 && (
        <ul
          className={multiple ? 'grid gap-2.5 sm:grid-cols-2' : 'space-y-2.5'}
          aria-label="Uploaded files"
        >
          {assets.map((asset) => {
            const isImage = asset.contentType.startsWith('image/');
            const isRasterImage = CROPPABLE_IMAGE_TYPES.has(asset.contentType);
            const isRemoving = removingKey === asset.key;
            const previewSrc =
              asset.url && !asset.url.startsWith('blob:')
                ? asset.url
                : asset.downloadUrl || localPreviews[asset.key] || '';

            return (
              <li
                key={asset.key || previewSrc || asset.name}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-2.5 shadow-xs"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {isImage ? (
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-50">
                      {previewSrc ? (
                        <img
                          src={previewSrc}
                          alt={asset.name}
                          className="h-full w-full object-contain"
                        />
                      ) : asset.key ? (
                        <SafeImage
                          r2Key={asset.key}
                          alt={asset.name}
                          className="h-full w-full object-contain"
                        />
                      ) : null}
                    </div>
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-rose-200 bg-rose-50 text-rose-700">
                      <FileText className="h-5 w-5" aria-hidden="true" />
                    </div>
                  )}

                  <div className="min-w-0">
                    {previewSrc ? (
                      <a
                        href={previewSrc}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block truncate text-xs font-semibold text-[#0F2942] hover:underline"
                      >
                        {asset.name}
                      </a>
                    ) : (
                      <p className="truncate text-xs font-semibold text-[#0F2942]">
                        {asset.name}
                      </p>
                    )}
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {typeof asset.size === 'number'
                        ? formatFileSize(asset.size)
                        : 'Stored file'}
                      {asset.width && asset.height
                        ? ` • ${asset.width} × ${asset.height} px`
                        : ''}
                      {asset.mode === 'prototype-local' ? ' • Local preview' : ''}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {enableCrop && isRasterImage && !disabled && (
                    <button
                      type="button"
                      onClick={() => void handleEditExistingImage(asset)}
                      aria-label={`Crop or edit ${asset.name}`}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Crop className="h-3 w-3" aria-hidden="true" />
                      Crop / Edit
                    </button>
                  )}

                  {onRemove && !disabled && (
                    <button
                      type="button"
                      disabled={isRemoving}
                      onClick={() => void handleRemoveAsset(asset)}
                      aria-label={`Remove ${asset.name}`}
                      className="inline-flex items-center justify-center rounded border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 cursor-pointer"
                    >
                      {isRemoving ? (
                        <SchoolLogoLoader size="xs" inline />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Screen-reader status announcements */}
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {/* Image Crop Modal */}
      <ImageCropDialog
        file={activeCropItem?.file ?? null}
        open={Boolean(activeCropItem)}
        preset={resolvedPreset}
        onCancel={handleCropCancel}
        onConfirm={handleCropConfirm}
        onUseOriginal={canUseOriginal ? handleUseOriginalFromCrop : undefined}
      />
    </div>
  );
};
