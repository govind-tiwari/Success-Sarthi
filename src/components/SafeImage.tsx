'use client';

import React, { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { getPresignedDownloadUrl } from '@/lib/storage/r2';
import { SchoolLogoLoader, SchoolLogoMark } from './ui/SchoolLogoLoader';

export interface ImageErrorEntry {
  url: string;
  r2Key?: string;
  timestamp: string;
}

const MAX_RECENT_IMAGE_ERRORS = 30;
const recentImageErrors: ImageErrorEntry[] = [];

function recordImageError(url: string, r2Key?: string) {
  const trimmedUrl = url.trim();
  const trimmedKey = r2Key?.trim() || undefined;
  if (!trimmedUrl && !trimmedKey) return;
  recentImageErrors.unshift({
    url: trimmedUrl || (trimmedKey ? `r2://${trimmedKey}` : ''),
    ...(trimmedKey ? { r2Key: trimmedKey } : {}),
    timestamp: new Date().toISOString(),
  });
  if (recentImageErrors.length > MAX_RECENT_IMAGE_ERRORS) {
    recentImageErrors.length = MAX_RECENT_IMAGE_ERRORS;
  }
}

export function getRecentImageErrors(): { url: string; r2Key?: string; timestamp: string }[] {
  return [...recentImageErrors];
}

interface SafeImageProps {
  src?: string;
  srcSet?: string;
  sizes?: string;
  r2Key?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  schoolLogoUrl?: string | null;
  schoolName?: string;
  loading?: 'eager' | 'lazy';
  fetchPriority?: 'high' | 'low' | 'auto';
  decoding?: 'async' | 'sync' | 'auto';
  width?: number;
  height?: number;
}

function hasLikelyAuthSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.localStorage.getItem('ss_has_staff_session') === '1' ||
      Boolean(window.sessionStorage.getItem('ss_impersonation_token')) ||
      document.cookie.includes('ss_student_session')
    );
  } catch {
    return false;
  }
}

const PUBLIC_R2_FOLDERS = new Set(['banners', 'gallery', 'catalog', 'logo']);
const PRESIGN_ALLOWED_R2_FOLDERS = new Set(['payment-qr']);
const PRIVATE_R2_FOLDERS = new Set([
  'admissions',
  'students',
  'staff',
  'receipts',
  'certificates',
  'homework',
  'payment-proofs',
]);

function isPublicR2Key(key: string): boolean {
  const parts = key.trim().replace(/^\/+/, '').split('/').filter(Boolean);
  if (parts.some((p) => PRIVATE_R2_FOLDERS.has(p))) return false;
  if (parts.length < 2) return false;
  if (parts[0] === 'schools' && parts.length >= 3) {
    return PUBLIC_R2_FOLDERS.has(parts[2]);
  }
  return PUBLIC_R2_FOLDERS.has(parts[0]) || PUBLIC_R2_FOLDERS.has(parts[1]);
}

function isPresignAllowedR2Key(key: string): boolean {
  const parts = key.trim().replace(/^\/+/, '').split('/').filter(Boolean);
  if (parts.some((p) => PRIVATE_R2_FOLDERS.has(p))) return false;
  if (parts.length < 2) return false;
  if (parts[0] === 'schools' && parts.length >= 3) {
    return PRESIGN_ALLOWED_R2_FOLDERS.has(parts[2]);
  }
  return PRESIGN_ALLOWED_R2_FOLDERS.has(parts[0]) || PRESIGN_ALLOWED_R2_FOLDERS.has(parts[1]);
}

function canAttemptPresignDownload(key: string): boolean {
  return isPublicR2Key(key) || isPresignAllowedR2Key(key) || hasLikelyAuthSession();
}

function isUsableRemoteSrc(raw: string): boolean {
  return raw.length > 0 && !raw.startsWith('blob:');
}

export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  srcSet,
  sizes,
  r2Key,
  alt,
  className = 'w-full h-full object-cover',
  fallbackLabel,
  schoolLogoUrl,
  schoolName,
  loading = 'lazy',
  fetchPriority,
  decoding = 'async',
  width,
  height,
}) => {
  const [resolvedSrc, setResolvedSrc] = useState<string | undefined>(() =>
    src && !src.startsWith('blob:') ? src : undefined
  );
  const [resolving, setResolving] = useState(false);
  const [attemptedR2, setAttemptedR2] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    setAttemptedR2(false);

    const trimmedSrc = typeof src === 'string' ? src.trim() : '';
    const trimmedKey = typeof r2Key === 'string' ? r2Key.trim() : '';

    if (isUsableRemoteSrc(trimmedSrc)) {
      setResolvedSrc(trimmedSrc);
      setResolving(false);
      return () => {
        active = false;
      };
    }

    if (trimmedKey && canAttemptPresignDownload(trimmedKey)) {
      setAttemptedR2(true);
      setResolving(true);
      getPresignedDownloadUrl(trimmedKey)
        .then((res) => {
          if (!active) return;
          setResolvedSrc(res.downloadUrl);
          setResolving(false);
        })
        .catch(() => {
          if (!active) return;
          recordImageError('', trimmedKey);
          setResolvedSrc(undefined);
          setFailed(true);
          setResolving(false);
        });
      return () => {
        active = false;
      };
    }

    // Never pass stale persisted blob: URLs into <img src> (avoids net::ERR_FILE_NOT_FOUND)
    // and skip presign-download calls for anonymous visitors (avoids guaranteed 401 console errors).
    setResolvedSrc(undefined);
    setResolving(false);
    return () => {
      active = false;
    };
  }, [src, r2Key]);

  const handleImageError = () => {
    const trimmedKey = typeof r2Key === 'string' ? r2Key.trim() : '';
    if (trimmedKey && !attemptedR2 && canAttemptPresignDownload(trimmedKey)) {
      setAttemptedR2(true);
      setResolving(true);
      getPresignedDownloadUrl(trimmedKey)
        .then((res) => {
          setResolvedSrc(res.downloadUrl);
          setResolving(false);
        })
        .catch(() => {
          recordImageError(resolvedSrc || (typeof src === 'string' ? src : ''), trimmedKey);
          setFailed(true);
          setResolving(false);
        });
      return;
    }
    recordImageError(resolvedSrc || (typeof src === 'string' ? src : ''), trimmedKey);
    setFailed(true);
  };

  if (resolving) {
    return (
      <div
        className={`flex items-center justify-center bg-slate-100 p-4 ${className}`}
        aria-label={alt}
      >
        <SchoolLogoLoader
          logoUrl={schoolLogoUrl}
          schoolName={schoolName}
          size="md"
        />
      </div>
    );
  }

  if (!resolvedSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#0F2942] via-[#1A3D5C] to-[#274F73] p-6 text-center text-white ${className}`}
        role="img"
        aria-label={alt}
      >
        {schoolLogoUrl || schoolName ? (
          <SchoolLogoMark
            logoUrl={schoolLogoUrl}
            schoolName={schoolName}
            size="md"
          />
        ) : (
          <ImageIcon className="h-7 w-7 opacity-80" />
        )}
        <p className="mt-2 text-xs font-medium tracking-wide opacity-90">{fallbackLabel || alt}</p>
      </div>
    );
  }

  const trimmedSrcForAttrs = typeof src === 'string' ? src.trim() : '';
  const useResponsiveAttrs = Boolean(srcSet && resolvedSrc === trimmedSrcForAttrs);

  return (
    <img
      src={resolvedSrc}
      srcSet={useResponsiveAttrs ? srcSet : undefined}
      sizes={useResponsiveAttrs ? sizes : undefined}
      alt={alt}
      loading={loading}
      decoding={decoding}
      fetchPriority={fetchPriority}
      width={width}
      height={height}
      referrerPolicy="no-referrer"
      onError={handleImageError}
      className={className}
    />
  );
};
