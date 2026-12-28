'use client';

import React, { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { getPresignedDownloadUrl } from '@/lib/storage/r2';
import { SchoolLogoLoader, SchoolLogoMark } from './ui/SchoolLogoLoader';

interface SafeImageProps {
  src?: string;
  r2Key?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  schoolLogoUrl?: string | null;
  schoolName?: string;
  loading?: 'eager' | 'lazy';
}

export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  r2Key,
  alt,
  className = 'w-full h-full object-cover',
  fallbackLabel,
  schoolLogoUrl,
  schoolName,
  loading = 'lazy',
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

    if (trimmedSrc && !trimmedSrc.startsWith('blob:')) {
      setResolvedSrc(trimmedSrc);
      setResolving(false);
      return () => {
        active = false;
      };
    }

    if (trimmedKey) {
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
          if (trimmedSrc) {
            setResolvedSrc(trimmedSrc);
          } else {
            setResolvedSrc(undefined);
            setFailed(true);
          }
          setResolving(false);
        });
      return () => {
        active = false;
      };
    }

    setResolvedSrc(trimmedSrc || undefined);
    setResolving(false);
    return () => {
      active = false;
    };
  }, [src, r2Key]);

  const handleImageError = () => {
    const trimmedKey = typeof r2Key === 'string' ? r2Key.trim() : '';
    if (trimmedKey && !attemptedR2) {
      setAttemptedR2(true);
      setResolving(true);
      getPresignedDownloadUrl(trimmedKey)
        .then((res) => {
          setResolvedSrc(res.downloadUrl);
          setResolving(false);
        })
        .catch(() => {
          setFailed(true);
          setResolving(false);
        });
      return;
    }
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

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      loading={loading}
      referrerPolicy="no-referrer"
      onError={handleImageError}
      className={className}
    />
  );
};
