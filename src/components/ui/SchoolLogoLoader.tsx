'use client';

import React, { useEffect, useState } from 'react';

export type SchoolLogoSize = 'xs' | 'sm' | 'md' | 'lg';

export interface SchoolLogoMarkProps {
  logoUrl?: string | null;
  schoolName?: string;
  size?: SchoolLogoSize;
  className?: string;
}

export interface SchoolLogoLoaderProps extends SchoolLogoMarkProps {
  label?: string;
  inline?: boolean;
}

const SIZE_CONFIG: Record<
  SchoolLogoSize,
  { frameClass: string; ringInsetClass: string; radiusClass: string; textClass: string; px: number }
> = {
  xs: {
    frameClass: 'h-4 w-4',
    ringInsetClass: '-inset-0.5',
    radiusClass: 'rounded',
    textClass: 'text-xs',
    px: 16,
  },
  sm: {
    frameClass: 'h-5 w-5',
    ringInsetClass: '-inset-0.5',
    radiusClass: 'rounded-md',
    textClass: 'text-xs',
    px: 20,
  },
  md: {
    frameClass: 'h-8 w-8',
    ringInsetClass: '-inset-1',
    radiusClass: 'rounded-lg',
    textClass: 'text-sm',
    px: 32,
  },
  lg: {
    frameClass: 'h-12 w-12',
    ringInsetClass: '-inset-1.5',
    radiusClass: 'rounded-xl',
    textClass: 'text-sm',
    px: 48,
  },
};

function DefaultSchoolCrestSvg({ className = 'h-full w-full' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M16 3L5 7.5V15.2C5 21.8 9.7 27.6 16 29.3C22.3 27.6 27 21.8 27 15.2V7.5L16 3Z"
        fill="#0F2942"
      />
      <path
        d="M16 5.2L7.2 8.8V15.1C7.2 20.5 10.9 25.3 16 26.8C21.1 25.3 24.8 20.5 24.8 15.1V8.8L16 5.2Z"
        stroke="#F59E0B"
        strokeWidth="1.2"
      />
      <path
        d="M11 12.2C12.7 11.5 14.4 11.7 16 12.8C17.6 11.7 19.3 11.5 21 12.2V19.6C19.3 18.9 17.6 19.1 16 20.2C14.4 19.1 12.7 18.9 11 19.6V12.2Z"
        fill="#FFFFFF"
      />
      <path d="M16 12.8V20.2" stroke="#0F2942" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

interface SchoolLogoCrestProps {
  logoUrl?: string | null;
  schoolName?: string;
  size: SchoolLogoSize;
}

const SchoolLogoCrest: React.FC<SchoolLogoCrestProps> = ({ logoUrl, schoolName, size }) => {
  const [imgError, setImgError] = useState(false);
  const normalizedUrl = typeof logoUrl === 'string' ? logoUrl.trim() : '';

  useEffect(() => {
    setImgError(false);
  }, [normalizedUrl]);

  const { frameClass, radiusClass, px } = SIZE_CONFIG[size];
  const altText = schoolName ? `${schoolName} logo` : 'School logo';

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-slate-200/90 bg-white p-0.5 ${frameClass} ${radiusClass}`}
    >
      {normalizedUrl && !imgError ? (
        <img
          src={normalizedUrl}
          alt={altText}
          width={px}
          height={px}
          onError={() => setImgError(true)}
          className="h-full w-full object-contain"
        />
      ) : (
        <DefaultSchoolCrestSvg className="h-full w-full" />
      )}
    </span>
  );
};

/**
 * Static non-animating school crest / logo mark for headers, cards, and badges.
 */
export const SchoolLogoMark: React.FC<SchoolLogoMarkProps> = ({
  logoUrl,
  schoolName,
  size = 'md',
  className = '',
}) => {
  return (
    <span className={`inline-flex shrink-0 items-center justify-center ${className}`}>
      <SchoolLogoCrest logoUrl={logoUrl} schoolName={schoolName} size={size} />
    </span>
  );
};

/**
 * Animated school crest / logo loader that preserves uploaded logo proportions
 * and respects `prefers-reduced-motion: reduce`.
 */
export const SchoolLogoLoader: React.FC<SchoolLogoLoaderProps> = ({
  logoUrl,
  schoolName,
  size = 'md',
  label,
  className = '',
  inline = false,
}) => {
  const { ringInsetClass, radiusClass, textClass } = SIZE_CONFIG[size];
  const accessibleLabel = label || (schoolName ? `Loading ${schoolName}` : 'Loading');

  return (
    <span
      role="status"
      aria-live="polite"
      aria-label={accessibleLabel}
      className={`${
        inline ? 'inline-flex flex-row items-center gap-2' : 'inline-flex flex-col items-center justify-center gap-2'
      } ${className}`}
    >
      <span className="relative inline-flex shrink-0 items-center justify-center">
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute ${ringInsetClass} ${radiusClass} border-2 border-[#0F2942]/20 border-t-[#0F2942] motion-safe:animate-spin motion-reduce:animate-none`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute ${ringInsetClass} ${radiusClass} bg-[#0F2942]/5 motion-safe:animate-pulse motion-reduce:animate-none`}
        />
        <SchoolLogoCrest logoUrl={logoUrl} schoolName={schoolName} size={size} />
      </span>
      {label ? (
        <span className={`font-medium text-slate-600 ${textClass}`}>{label}</span>
      ) : (
        <span className="sr-only">{accessibleLabel}</span>
      )}
    </span>
  );
};
