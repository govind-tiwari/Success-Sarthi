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
  size: number;
  mode?: string;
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
  contentType: string;
  progress: number;
  status: 'uploading' | 'error';
  error?: string;
  replaceKey?: string;
}

interface CropQueueItem {
  file: File;
  signature: string;
  contentType: string;
  replaceAsset?: UploadedAsset;
}

const DEFAULT_ACCEPT = 'image/jpeg,image/png,image/webp,image/svg+xml,application/pdf';
const RASTER_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SUPPORTED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/svg+xml',
  'application/pdf',
]);

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
};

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

  return rules.some((rule) => {
    if (rule.startsWith('.')) return lowerName.endsWith(rule);
    if (rule.endsWith('/*')) return lowerMime.startsWith(rule.slice(0, -1));
    return lowerMime === rule;
  });
}

async function detectMagicMime(file: File): Promise<string | null> {
  const headerSlice = await file.slice(0, 16).arrayBuffer();
  const bytes = new Uint8Array(headerSlice);

  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  // PDF: %PDF-
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  // SVG: XML or <svg tag in leading text
  const textSample = (await file.slice(0, 1024).text()).replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (textSample.startsWith('<svg') || (textSample.startsWith('<?xml') && textSample.includes('<svg'))) {
    return 'image/svg+xml';
  }

  return null;
}

async function validateFileForUpload(
  file: File,
  maxSizeMb: number,
  accept?: string
): Promise<{ ok: true; contentType: string } | { ok: false; error: string }> {
  if (file.size <= 0) {
    return { ok: false, error: `"${file.name}" is empty (0 bytes).` };
  }

  const maxBytes = maxSizeMb * 1024 * 1024;
  if (file.size > maxBytes) {
    return {
      ok: false,
      error: `"${file.name}" (${formatFileSize(file.size)}) exceeds the ${maxSizeMb} MB limit.`,
    };
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const claimedMime = file.type || EXT_TO_MIME[ext] || '';

  const detectedMime = await detectMagicMime(file);
  if (!detectedMime) {
    return {
      ok: false,
      error: `"${file.name}" is not a valid JPEG, PNG, WebP, SVG, or PDF file (file signature check failed).`,
    };
  }

  if (claimedMime && SUPPORTED_MIME_TYPES.has(claimedMime) && claimedMime !== detectedMime) {
    return {
      ok: false,
      error: `"${file.name}" content (${detectedMime}) does not match its file extension or MIME type (${claimedMime}).`,
    };
  }

  if (!SUPPORTED_MIME_TYPES.has(detectedMime)) {
    return { ok: false, error: `Unsupported file type: ${detectedMime}.` };
  }

  if (!matchesAcceptRule(file, detectedMime, accept)) {
    return {
      ok: false,
      error: `"${file.name}" (${detectedMime}) is not accepted for this field.`,
    };
  }

  return { ok: true, contentType: detectedMime };
}

export const UnifiedFileUploader: React.FC<UnifiedFileUploaderProps> = ({
  folder,
  schoolId = 'success-sarthi',
  accept = DEFAULT_ACCEPT,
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
  schoolLogoUrl,
  schoolName,
  label,
  hint,
  disabled = false,
  className = '',
}) => {
  const effectiveMaxSizeMb = maxSizeMb ?? (allowUnauthenticated ? 5 : 15);
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const localObjectUrlsRef = useRef<Set<string>>(new Set());
  const fileCacheRef = useRef<Map<string, File>>(new Map());

  const [isDragging, setIsDragging] = useState(false);
  const [tasks, setTasks] = useState<UploadTask[]>([]);
  const [cropQueue, setCropQueue] = useState<CropQueueItem[]>([]);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState<string>('');
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [localPreviews, setLocalPreviews] = useState<Record<string, string>>({});

  const resolvedPreset = cropPreset ?? inferPresetFromFolder(folder);
  const resolvedCameraFacing =
    cameraFacing ?? (resolvedPreset === 'portrait' || folder === 'students' ? 'user' : 'environment');

  const assets = useMemo<UploadedAsset[]>(() => {
    if (!value) return [];
    return Array.isArray(value) ? value : [value];
  }, [value]);

  const assetsRef = useRef<UploadedAsset[]>(assets);
  assetsRef.current = assets;

  // Cleanup active XHR requests and created object URLs on unmount
  useEffect(() => {
    const controllers = controllersRef.current;
    const urls = localObjectUrlsRef.current;
    return () => {
      controllers.forEach((ctrl) => ctrl.abort());
      controllers.clear();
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

  const xhrUpload = useCallback(
    async (
      file: File,
      contentType: string,
      signal: AbortSignal,
      onProgress: (pct: number) => void
    ): Promise<UploadedAsset> => {
      const headers: Record<string, string> = allowUnauthenticated
        ? { 'Content-Type': 'application/json' }
        : await (await import('@/lib/backend/providers/firebase/auth')).getFirebaseAuthHeaders();

      const headerBytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
      const magicHeaderHex = Array.from(headerBytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

      const presignRes = await fetch('/api/storage/r2/presign-upload', {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify({
          schoolId,
          folder,
          fileName: file.name,
          contentType,
          fileSize: file.size,
          magicHeaderHex,
        }),
      });

      const data = (await presignRes.json().catch(() => ({}))) as {
        error?: string;
        configured?: boolean;
        uploadUrl?: string;
        key?: string;
        publicUrl?: string | null;
        mode?: string;
      };

      if (!presignRes.ok) {
        throw new Error(data.error || `Failed to prepare upload (${presignRes.status}).`);
      }

      if (data.configured && data.uploadUrl) {
        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          const abortHandler = () => xhr.abort();
          signal.addEventListener('abort', abortHandler, { once: true });

          xhr.open('PUT', data.uploadUrl!);
          xhr.setRequestHeader('Content-Type', contentType);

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

        const resolvedKey = data.key || `${schoolId}/${folder}/${file.name}`;
        const persistedUrl = data.publicUrl && !data.publicUrl.startsWith('blob:') ? data.publicUrl : '';
        if (!persistedUrl) {
          const previewUrl = createTrackedObjectUrl(file);
          setLocalPreviews((prev) => ({ ...prev, [resolvedKey]: previewUrl }));
        }
        return {
          key: resolvedKey,
          url: persistedUrl,
          name: file.name,
          contentType,
          size: file.size,
          mode: data.mode || 'cloudflare-r2',
        };
      }

      onProgress(100);
      const localKey = data.key || `local-${Date.now()}-${file.name}`;
      const previewUrl = createTrackedObjectUrl(file);
      setLocalPreviews((prev) => ({ ...prev, [localKey]: previewUrl }));
      return {
        key: localKey,
        url: '',
        name: file.name,
        contentType,
        size: file.size,
        mode: data.mode || 'prototype-local',
      };
    },
    [allowUnauthenticated, createTrackedObjectUrl, folder, schoolId]
  );

  const startUpload = useCallback(
    async (file: File, contentType: string, signature: string, replaceAsset?: UploadedAsset) => {
      const taskId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const controller = new AbortController();
      controllersRef.current.set(taskId, controller);

      setTasks((prev) => [
        ...prev,
        {
          id: taskId,
          file,
          signature,
          contentType,
          progress: 5,
          status: 'uploading',
          replaceKey: replaceAsset?.key,
        },
      ]);
      setAnnouncement(`Uploading ${file.name}`);

      try {
        const uploaded = await xhrUpload(file, contentType, controller.signal, (pct) => {
          setTasks((prev) =>
            prev.map((t) => (t.id === taskId ? { ...t, progress: pct } : t))
          );
        });

        controllersRef.current.delete(taskId);
        fileCacheRef.current.set(uploaded.key, file);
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
    },
    [multiple, onUploaded, revokeTrackedUrlIfOwned, xhrUpload]
  );

  const handleIncomingFiles = useCallback(
    async (fileList: FileList | File[]) => {
      if (disabled) return;
      const picked = Array.from(fileList);
      if (picked.length === 0) return;

      setBannerError(null);
      const candidates = multiple ? picked : [picked[0]];
      const errors: string[] = [];
      const toCrop: CropQueueItem[] = [];
      const directUploads: { file: File; contentType: string; signature: string }[] = [];

      for (const file of candidates) {
        const signature = buildFileSignature(file);

        // Duplicate guard against active tasks, pending crops, and existing assets
        const isDuplicateInTasks = tasks.some((t) => t.signature === signature);
        const isDuplicateInCrop = cropQueue.some((c) => c.signature === signature);
        const isDuplicateInAssets =
          multiple &&
          assetsRef.current.some((a) => a.name === file.name && a.size === file.size);

        if (isDuplicateInTasks || isDuplicateInCrop || isDuplicateInAssets) {
          errors.push(`"${file.name}" is already selected or uploaded.`);
          continue;
        }

        const validation = await validateFileForUpload(file, effectiveMaxSizeMb, accept);
        if ('error' in validation) {
          errors.push(validation.error);
          continue;
        }

        const shouldAutoCrop = enableCrop && RASTER_IMAGE_TYPES.has(validation.contentType);
        if (shouldAutoCrop) {
          toCrop.push({ file, signature, contentType: validation.contentType });
        } else {
          directUploads.push({ file, contentType: validation.contentType, signature });
        }
      }

      if (errors.length > 0) {
        setBannerError(errors.join(' '));
      }

      if (toCrop.length > 0) {
        setCropQueue((prev) => [...prev, ...toCrop]);
      }

      for (const item of directUploads) {
        void startUpload(item.file, item.contentType, item.signature);
      }
    },
    [accept, cropQueue, disabled, effectiveMaxSizeMb, enableCrop, multiple, startUpload, tasks]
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
      const contentType = croppedFile.type || current.contentType || 'image/webp';
      void startUpload(croppedFile, contentType, current.signature, current.replaceAsset);
    },
    [cropQueue, startUpload]
  );

  const handleEditExistingImage = useCallback(async (asset: UploadedAsset) => {
    setBannerError(null);
    try {
      let sourceFile = fileCacheRef.current.get(asset.key);
      if (!sourceFile) {
        const usableUrl =
          asset.url && !asset.url.startsWith('blob:')
            ? asset.url
            : localPreviews[asset.key] || '';
        if (!usableUrl) {
          throw new Error('Unable to load image for editing.');
        }
        const res = await fetch(usableUrl);
        if (!res.ok) {
          throw new Error('Unable to load image for editing.');
        }
        const blob = await res.blob();
        sourceFile = new File([blob], asset.name, {
          type: blob.type || asset.contentType,
          lastModified: Date.now(),
        });
        fileCacheRef.current.set(asset.key, sourceFile);
      }
      setCropQueue((prev) => [
        ...prev,
        {
          file: sourceFile!,
          signature: buildFileSignature(sourceFile!),
          contentType: sourceFile!.type || asset.contentType,
          replaceAsset: asset,
        },
      ]);
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Unable to open crop editor for this image.'
      );
    }
  }, [localPreviews]);

  const handleCancelTask = useCallback((taskId: string) => {
    const controller = controllersRef.current.get(taskId);
    if (controller) {
      controller.abort();
    } else {
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
    }
  }, []);

  const handleRetryTask = useCallback(
    (task: UploadTask) => {
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      const replaceAsset = task.replaceKey
        ? assetsRef.current.find((a) => a.key === task.replaceKey)
        : undefined;
      void startUpload(task.file, task.contentType, task.signature, replaceAsset);
    },
    [startUpload]
  );

  const handleRemoveAsset = useCallback(
    async (asset: UploadedAsset) => {
      setBannerError(null);
      if (deleteRemoteOnRemove && asset.key && asset.mode !== 'prototype-local') {
        setRemovingKey(asset.key);
        try {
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
      onRemove?.(asset);
      setAnnouncement(`Removed ${asset.name}`);
    },
    [allowUnauthenticated, deleteRemoteOnRemove, onRemove, revokeTrackedUrlIfOwned, schoolId]
  );

  const isUploadingAny = tasks.some((t) => t.status === 'uploading');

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
        accept={accept}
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
          accept="image/*"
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
        className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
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
            <p className="text-xs text-slate-500">
              {hint || `JPEG, PNG, WebP, SVG, or PDF up to ${effectiveMaxSizeMb} MB`}
            </p>
          </div>

          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() => fileInputRef.current?.click()}
              aria-label={
                multiple
                  ? label
                    ? `Browse Files for ${label}`
                    : 'Browse Files to upload'
                  : label
                    ? `Browse File for ${label}`
                    : 'Browse File to upload'
              }
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1A3D5C] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Browse {multiple ? 'Files' : 'File'}
            </button>

            {allowCamera && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => cameraInputRef.current?.click()}
                aria-label="Use Camera to take photo"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0F2942] transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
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
                  {task.status === 'uploading' ? (
                    <SchoolLogoLoader
                      logoUrl={schoolLogoUrl}
                      schoolName={schoolName}
                      size="sm"
                      inline
                    />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-800">{task.file.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {formatFileSize(task.file.size)}
                      {task.status === 'uploading' ? ` • ${task.progress}%` : ''}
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

              {task.status === 'uploading' ? (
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
            const isRasterImage = RASTER_IMAGE_TYPES.has(asset.contentType);
            const isRemoving = removingKey === asset.key;
            const previewSrc =
              asset.url && !asset.url.startsWith('blob:')
                ? asset.url
                : localPreviews[asset.key] || '';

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
                      {formatFileSize(asset.size)}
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
      />
    </div>
  );
};
