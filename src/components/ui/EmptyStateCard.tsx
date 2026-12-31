'use client';

import React from 'react';
import type { LucideIcon } from 'lucide-react';

export interface EmptyStateCardProps {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
  className?: string;
}

/**
 * Reusable empty-state surface matching Android's `EmptyStateCard` design language:
 * consistent icon badge, human-friendly copy, and an optional clear next action.
 */
export function EmptyStateCard({
  icon: Icon,
  title,
  subtitle,
  actionLabel,
  onAction,
  compact = false,
  className = '',
}: EmptyStateCardProps) {
  return (
    <div
      className={`anim-origin-pop flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 text-center ${
        compact ? 'px-4 py-6' : 'px-6 py-10'
      } ${className}`}
    >
      <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white text-[#0F2942] shadow-xs">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <p className="text-sm font-semibold text-[#0F2942]">{title}</p>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-600">{subtitle}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex min-h-[40px] items-center justify-center rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white transition-colors duration-150 hover:bg-[#1A3D5C] cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
