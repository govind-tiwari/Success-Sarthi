'use client';

import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';
import { RollingNumberText } from './motion';

/* -------------------------------------------------------------------------- */
/* Types & Tone Maps                                                          */
/* -------------------------------------------------------------------------- */

export type AdminTone = 'navy' | 'ok' | 'warn' | 'err' | 'info' | 'neutral';

const BADGE_TONE_CLASS: Record<AdminTone, string> = {
  navy: 'border-[#0F2942]/15 bg-[#0F2942]/[0.06] text-[#0F2942]',
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  warn: 'border-amber-200 bg-amber-50 text-amber-800',
  err: 'border-rose-200 bg-rose-50 text-rose-800',
  info: 'border-sky-200 bg-sky-50 text-sky-800',
  neutral: 'border-slate-200 bg-slate-100 text-slate-700',
};

const DOT_TONE_CLASS: Record<AdminTone, string> = {
  navy: 'bg-[#0F2942]',
  ok: 'bg-emerald-500',
  warn: 'bg-amber-500',
  err: 'bg-rose-500',
  info: 'bg-sky-500',
  neutral: 'bg-slate-400',
};

const ICON_TILE_TONE_CLASS: Record<AdminTone, string> = {
  navy: 'bg-[#0F2942]/[0.07] text-[#0F2942] ring-1 ring-[#0F2942]/10',
  ok: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80',
  warn: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/80',
  err: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/80',
  info: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200/80',
  neutral: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200/80',
};

const VALUE_TONE_CLASS: Record<AdminTone, string> = {
  navy: 'text-[#0F2942]',
  ok: 'text-emerald-700',
  warn: 'text-amber-700',
  err: 'text-rose-700',
  info: 'text-sky-700',
  neutral: 'text-slate-900',
};

const BAR_TONE_CLASS: Record<AdminTone, string> = {
  navy: 'bg-[#0F2942]',
  ok: 'bg-emerald-600',
  warn: 'bg-amber-500',
  err: 'bg-rose-600',
  info: 'bg-sky-600',
  neutral: 'bg-slate-500',
};

/* -------------------------------------------------------------------------- */
/* AdminPageHeader                                                            */
/* -------------------------------------------------------------------------- */

export interface AdminPageHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  headingLevel?: 'h1' | 'h2';
  className?: string;
}

export const AdminPageHeader: React.FC<AdminPageHeaderProps> = ({
  title,
  subtitle,
  meta,
  actions,
  icon: Icon,
  headingLevel = 'h2',
  className = '',
}) => {
  const HeadingTag = headingLevel;
  return (
    <div
      className={`flex flex-col gap-4 border-b border-slate-200/90 pb-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between ${className}`}
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2.5">
          {Icon && (
            <span
              className="hidden sm:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F2942]/[0.07] text-[#0F2942] ring-1 ring-[#0F2942]/10"
              aria-hidden="true"
            >
              <Icon className="h-4 w-4" />
            </span>
          )}
          <HeadingTag className="portal-safe-text font-display text-[clamp(1.375rem,4vw,1.75rem)] font-semibold tracking-tight text-[#0F2942]">
            {title}
          </HeadingTag>
          {meta}
        </div>
        {subtitle && (
          <p className="portal-safe-text max-w-3xl text-sm leading-relaxed text-slate-600">{subtitle}</p>
        )}
      </div>
      {actions && (
        <div className="portal-action-row w-full sm:w-auto">{actions}</div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* AdminStatusBadge                                                           */
/* -------------------------------------------------------------------------- */

export interface AdminStatusBadgeProps {
  tone?: AdminTone;
  dot?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const AdminStatusBadge: React.FC<AdminStatusBadgeProps> = ({
  tone = 'neutral',
  dot = false,
  children,
  className = '',
}) => (
  <span
    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap ${BADGE_TONE_CLASS[tone]} ${className}`}
  >
    {dot && (
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_TONE_CLASS[tone]}`}
      />
    )}
    {children}
  </span>
);

/* -------------------------------------------------------------------------- */
/* AdminSectionCard                                                           */
/* -------------------------------------------------------------------------- */

export interface AdminSectionCardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  style?: React.CSSProperties;
}

export const AdminSectionCard: React.FC<AdminSectionCardProps> = ({
  title,
  subtitle,
  icon: Icon,
  action,
  children,
  className = '',
  bodyClassName = '',
  style,
}) => (
  <section
    style={style}
    className={`portal-card overflow-hidden ${className}`}
  >
    {(title || action) && (
      <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5">
        <div className="flex items-center gap-2.5 min-w-0">
          {Icon && (
            <span
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0F2942]/[0.06] text-[#0F2942]"
              aria-hidden="true"
            >
              <Icon className="h-3.5 w-3.5" />
            </span>
          )}
          <div className="min-w-0">
            {title && (
              <h3 className="portal-safe-text text-sm font-semibold text-[#0F2942]">
                {title}
              </h3>
            )}
            {subtitle && (
              <p className="portal-safe-text text-xs leading-relaxed text-slate-500">{subtitle}</p>
            )}
          </div>
        </div>
        {action && <div className="portal-action-row sm:shrink-0">{action}</div>}
      </div>
    )}
    <div className={bodyClassName || 'p-4 sm:p-5'}>{children}</div>
  </section>
);

/* -------------------------------------------------------------------------- */
/* AdminProgressBar                                                           */
/* -------------------------------------------------------------------------- */

export interface AdminProgressBarProps {
  value: number;
  max?: number;
  tone?: AdminTone;
  label?: string;
  heightClassName?: string;
  className?: string;
}

export const AdminProgressBar: React.FC<AdminProgressBarProps> = ({
  value,
  max = 100,
  tone = 'navy',
  label,
  heightClassName = 'h-1.5',
  className = '',
}) => {
  const safeMax = max > 0 ? max : 100;
  const pct = Math.max(0, Math.min(100, Math.round((value / safeMax) * 100)));
  return (
    <div
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label ?? `${pct}%`}
      className={`w-full overflow-hidden rounded-full bg-slate-100 ${heightClassName} ${className}`}
    >
      <div
        className={`h-full rounded-full transition-[width] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${BAR_TONE_CLASS[tone]}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* AdminKpiCard                                                               */
/* -------------------------------------------------------------------------- */

export interface AdminKpiCardProps {
  label: string;
  value: number;
  prefix?: string;
  suffix?: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: AdminTone;
  progress?: { value: number; max?: number; label: string };
  badge?: React.ReactNode;
  onClick?: () => void;
  className?: string;
  style?: React.CSSProperties;
}

export const AdminKpiCard: React.FC<AdminKpiCardProps> = ({
  label,
  value,
  prefix = '',
  suffix = '',
  sub,
  icon: Icon,
  tone = 'navy',
  progress,
  badge,
  onClick,
  className = '',
  style,
}) => {
  const content = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${ICON_TILE_TONE_CLASS[tone]}`}
          aria-hidden="true"
        >
          <Icon className="h-[18px] w-[18px]" />
        </span>
        {badge}
      </div>

      <div className="mt-3.5 min-w-0">
        <p className="portal-safe-text text-xs font-medium text-slate-600">{label}</p>
        <p
          className={`mt-1 break-words font-mono text-[clamp(1.375rem,5vw,1.75rem)] font-semibold tracking-tight tabular-nums ${VALUE_TONE_CLASS[tone]}`}
        >
          <RollingNumberText value={value} prefix={prefix} suffix={suffix} />
        </p>
      </div>

      {progress && (
        <div className="mt-3 space-y-1">
          <AdminProgressBar
            value={progress.value}
            max={progress.max}
            tone={tone}
            label={progress.label}
          />
          <p className="flex items-center justify-between text-[11px] text-slate-500">
            <span className="portal-safe-text">{sub}</span>
            <span className="ml-2 shrink-0 font-mono font-medium tabular-nums text-slate-600">
              {progress.max && progress.max > 0
                ? `${Math.max(0, Math.min(100, Math.round((progress.value / progress.max) * 100)))}%`
                : '0%'}
            </span>
          </p>
        </div>
      )}

      {!progress && <p className="portal-safe-text mt-2.5 text-xs leading-relaxed text-slate-600">{sub}</p>}
    </>
  );

  const baseClass = `portal-card group w-full p-4 sm:p-5 text-left transition-[opacity,translate,border-color,box-shadow] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-slate-300 hover:shadow-[var(--admin-shadow-card-hover)] motion-reduce:transition-none motion-reduce:translate-none motion-reduce:opacity-100 ${className}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        style={style}
        className={`${baseClass} cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F2942]`}
      >
        {content}
      </button>
    );
  }

  return (
    <div style={style} className={baseClass}>
      {content}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* AdminFeedbackBanner                                                        */
/* -------------------------------------------------------------------------- */

export interface AdminFeedbackBannerProps {
  tone: 'ok' | 'err' | 'warn' | 'info';
  message: React.ReactNode;
  onDismiss?: () => void;
  action?: React.ReactNode;
  className?: string;
}

export const AdminFeedbackBanner: React.FC<AdminFeedbackBannerProps> = ({
  tone,
  message,
  onDismiss,
  action,
  className = '',
}) => {
  const styles =
    tone === 'ok'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-900 anim-pulse-confirm'
      : tone === 'err'
        ? 'border-rose-200 bg-rose-50 text-rose-900 anim-shake-error'
        : tone === 'warn'
          ? 'border-amber-200 bg-amber-50 text-amber-900'
          : 'border-sky-200 bg-sky-50 text-sky-900';
  const Icon =
    tone === 'ok'
      ? CheckCircle2
      : tone === 'err' || tone === 'warn'
        ? AlertCircle
        : Info;

  return (
    <div
      role={tone === 'err' ? 'alert' : 'status'}
      aria-live={tone === 'err' ? 'assertive' : 'polite'}
      className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs leading-relaxed ${styles} ${className}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0 font-medium">{message}</div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {action}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1 opacity-75 transition-opacity hover:bg-black/5 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* AdminModuleSkeleton                                                        */
/* -------------------------------------------------------------------------- */

export const AdminModuleSkeleton: React.FC<{ label?: string }> = ({
  label = 'Loading module…',
}) => (
  <div
    role="status"
    aria-live="polite"
    aria-label={label}
    className="space-y-5"
  >
    <span className="sr-only">{label}</span>
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
      <div className="space-y-2">
        <div className="anim-skeleton-shimmer h-7 w-56 rounded-lg" />
        <div className="anim-skeleton-shimmer h-4 w-80 max-w-[80vw] rounded-md" />
      </div>
      <div className="anim-skeleton-shimmer h-9 w-36 rounded-lg" />
    </div>

    <div className="portal-kpi-grid">
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="rounded-xl border border-slate-200/90 bg-white p-5 space-y-3"
        >
          <div className="anim-skeleton-shimmer h-9 w-9 rounded-lg" />
          <div className="anim-skeleton-shimmer h-3 w-24 rounded" />
          <div className="anim-skeleton-shimmer h-7 w-16 rounded-md" />
          <div className="anim-skeleton-shimmer h-1.5 w-full rounded-full" />
        </div>
      ))}
    </div>

    <div className="rounded-xl border border-slate-200/90 bg-white p-5 space-y-3">
      <div className="anim-skeleton-shimmer h-5 w-44 rounded" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="anim-skeleton-shimmer h-16 rounded-lg" />
        <div className="anim-skeleton-shimmer h-16 rounded-lg" />
        <div className="anim-skeleton-shimmer h-16 rounded-lg" />
        <div className="anim-skeleton-shimmer h-16 rounded-lg" />
      </div>
    </div>
  </div>
);
