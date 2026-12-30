'use client';

import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

/* -------------------------------------------------------------------------- */
/* Internal helpers                                                           */
/* -------------------------------------------------------------------------- */

function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

const EASE_OUT_EXPO = 'cubic-bezier(0.22, 1, 0.36, 1)';
const EASE_SPRING = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
const EASE_OUT_QUART = 'cubic-bezier(0.16, 1, 0.3, 1)';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * Reacts to the user's `prefers-reduced-motion` OS preference.
 * Defaults to `false` during SSR to avoid hydration mismatches.
 */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(mq.matches);
    update();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);

  return reduced;
}

function isCoarsePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(pointer: coarse)').matches;
}

/**
 * Shared keyframe rules injected once via React 19 stylesheet hoisting.
 * Keeps `motion.tsx` self-contained without mutating `globals.css`.
 */
const MOTION_KEYFRAMES_CSS = `
@keyframes mk-pulse-ring {
  0% { transform: scale(0.92); opacity: 0.65; }
  70% { transform: scale(1.65); opacity: 0; }
  100% { transform: scale(1.75); opacity: 0; }
}
@keyframes mk-badge-pop {
  0% { transform: scale(0.86); }
  45% { transform: scale(1.12); }
  100% { transform: scale(1); }
}
@keyframes mk-shimmer {
  0% { background-position: -200% 0; }
  100% { background-position: 200% 0; }
}
@keyframes mk-indeterminate {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(300%); }
}
@keyframes mk-heart-pop {
  0% { transform: scale(1); }
  25% { transform: scale(0.82) rotate(-6deg); }
  55% { transform: scale(1.22) rotate(4deg); }
  78% { transform: scale(0.95) rotate(-2deg); }
  100% { transform: scale(1) rotate(0deg); }
}
@keyframes mk-liquid-slosh {
  0% { transform: translateY(100%) rotate(-4deg); }
  40% { transform: translateY(25%) rotate(5deg); }
  72% { transform: translateY(-4%) rotate(-3deg); }
  100% { transform: translateY(0%) rotate(0deg); }
}
@keyframes mk-check-pop {
  0% { transform: scale(0.5); opacity: 0; }
  55% { transform: scale(1.18); opacity: 1; }
  100% { transform: scale(1); opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .mk-anim {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
`;

function MotionStyles() {
  return (
    <style href="motion-kit-keyframes" precedence="default">
      {MOTION_KEYFRAMES_CSS}
    </style>
  );
}

/* -------------------------------------------------------------------------- */
/* 1. MagneticButton                                                          */
/* -------------------------------------------------------------------------- */

export interface MagneticButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Max pixel offset for the outer button container (default: 6). */
  strength?: number;
  /** Multiplier for the inner label parallax offset (default: 1.45). */
  innerMultiplier?: number;
  /** Optional className for the inner parallax wrapper span. */
  innerClassName?: string;
  /** Disable the magnetic effect while keeping normal button behavior. */
  disableMagnetic?: boolean;
}

export const MagneticButton = React.forwardRef<HTMLButtonElement, MagneticButtonProps>(
  function MagneticButton(
    {
      children,
      className,
      innerClassName,
      strength = 6,
      innerMultiplier = 1.45,
      disableMagnetic = false,
      type = 'button',
      disabled,
      style,
      onPointerMove,
      onPointerLeave,
      ...rest
    },
    ref
  ) {
    const reduced = usePrefersReducedMotion();
    const [offset, setOffset] = useState({ x: 0, y: 0 });
    const [active, setActive] = useState(false);

    const handlePointerMove = useCallback(
      (e: React.PointerEvent<HTMLButtonElement>) => {
        onPointerMove?.(e);
        if (disabled || disableMagnetic || reduced || e.pointerType === 'touch' || isCoarsePointer()) {
          return;
        }
        const rect = e.currentTarget.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const relX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
        const relY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
        setActive(true);
        setOffset({
          x: Math.max(-1, Math.min(1, relX)) * strength,
          y: Math.max(-1, Math.min(1, relY)) * strength,
        });
      },
      [disabled, disableMagnetic, reduced, strength, onPointerMove]
    );

    const handlePointerLeave = useCallback(
      (e: React.PointerEvent<HTMLButtonElement>) => {
        onPointerLeave?.(e);
        setActive(false);
        setOffset({ x: 0, y: 0 });
      },
      [onPointerLeave]
    );

    const outerTransition = reduced
      ? 'none'
      : active
        ? `transform 110ms ${EASE_OUT_EXPO}`
        : `transform 420ms ${EASE_SPRING}`;

    const innerTransition = reduced
      ? 'none'
      : active
        ? `transform 130ms ${EASE_OUT_EXPO}`
        : `transform 460ms ${EASE_SPRING}`;

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className={cx(
          'mk-anim relative inline-flex items-center justify-center will-change-transform',
          className
        )}
        style={{
          transform: reduced ? undefined : `translate3d(${offset.x.toFixed(2)}px, ${offset.y.toFixed(2)}px, 0)`,
          transition: outerTransition,
          ...style,
        }}
        {...rest}
      >
        <span
          className={cx('inline-flex items-center justify-center gap-2 will-change-transform', innerClassName)}
          style={{
            transform: reduced
              ? undefined
              : `translate3d(${(offset.x * (innerMultiplier - 1)).toFixed(2)}px, ${(offset.y * (innerMultiplier - 1)).toFixed(2)}px, 0)`,
            transition: innerTransition,
          }}
        >
          {children}
        </span>
      </button>
    );
  }
);

/* -------------------------------------------------------------------------- */
/* 2. HoldToConfirmButton                                                     */
/* -------------------------------------------------------------------------- */

export interface HoldToConfirmButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  /** Called once when the hold completes. */
  onConfirm: () => void;
  /** Duration in milliseconds required to confirm (default: 1200). */
  holdDurationMs?: number;
  /** Label shown while holding (optional; defaults to children). */
  holdingLabel?: React.ReactNode;
  /** Label shown briefly after confirmation (optional). */
  confirmedLabel?: React.ReactNode;
  /** Fill bar color class (default: bg-red-600/85). */
  fillClassName?: string;
  /** Optional callback fired with current progress (0..1). */
  onProgressChange?: (progress: number) => void;
  /** Reset confirmed visual state after this many ms (default: 1400). */
  resetAfterMs?: number;
}

export const HoldToConfirmButton = React.forwardRef<
  HTMLButtonElement,
  HoldToConfirmButtonProps
>(function HoldToConfirmButton(
  {
    onConfirm,
    holdDurationMs = 1200,
    holdingLabel,
    confirmedLabel,
    fillClassName = 'bg-red-600/85',
    onProgressChange,
    resetAfterMs = 1400,
    children,
    className,
    type = 'button',
    disabled,
    style,
    onPointerDown,
    onPointerUp,
    onPointerLeave,
    onPointerCancel,
    onKeyDown,
    onKeyUp,
    onBlur,
    ...rest
  },
  ref
) {
  const reduced = usePrefersReducedMotion();
  const [holding, setHolding] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [progress, setProgress] = useState(0);

  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number | null>(null);
  const progressRef = useRef(0);
  const holdingRef = useRef(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onConfirmRef = useRef(onConfirm);
  const onProgressRef = useRef(onProgressChange);

  useEffect(() => {
    onConfirmRef.current = onConfirm;
  }, [onConfirm]);

  useEffect(() => {
    onProgressRef.current = onProgressChange;
  }, [onProgressChange]);

  const stopRaf = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopRaf();
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, [stopRaf]);

  const setProgressValue = useCallback((val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    progressRef.current = clamped;
    setProgress(clamped);
    onProgressRef.current?.(clamped);
  }, []);

  const drain = useCallback(() => {
    stopRaf();
    const startVal = progressRef.current;
    if (startVal <= 0) return;
    if (reduced) {
      setProgressValue(0);
      return;
    }
    const drainDuration = Math.max(140, startVal * 320);
    const t0 = performance.now();
    const step = (now: number) => {
      if (holdingRef.current) return;
      const elapsed = now - t0;
      const next = startVal * (1 - elapsed / drainDuration);
      if (next <= 0.005) {
        setProgressValue(0);
        rafRef.current = null;
        return;
      }
      setProgressValue(next);
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  }, [reduced, setProgressValue, stopRaf]);

  const startHold = useCallback(() => {
    if (disabled || holdingRef.current || confirmed) return;
    holdingRef.current = true;
    setHolding(true);
    stopRaf();

    const duration = Math.max(150, holdDurationMs);
    const initialProgress = progressRef.current;
    startTimeRef.current = performance.now() - initialProgress * duration;

    const tick = (now: number) => {
      if (!holdingRef.current || startTimeRef.current === null) return;
      const next = (now - startTimeRef.current) / duration;
      if (next >= 1) {
        holdingRef.current = false;
        setHolding(false);
        setProgressValue(1);
        setConfirmed(true);
        rafRef.current = null;
        onConfirmRef.current();
        if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
        resetTimerRef.current = setTimeout(() => {
          setConfirmed(false);
          setProgressValue(0);
        }, resetAfterMs);
        return;
      }
      setProgressValue(next);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [disabled, confirmed, holdDurationMs, resetAfterMs, setProgressValue, stopRaf]);

  const cancelHold = useCallback(() => {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    setHolding(false);
    drain();
  }, [drain]);

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      aria-pressed={holding || confirmed}
      data-holding={holding ? 'true' : 'false'}
      data-confirmed={confirmed ? 'true' : 'false'}
      onPointerDown={(e) => {
        onPointerDown?.(e);
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        startHold();
      }}
      onPointerUp={(e) => {
        onPointerUp?.(e);
        cancelHold();
      }}
      onPointerLeave={(e) => {
        onPointerLeave?.(e);
        cancelHold();
      }}
      onPointerCancel={(e) => {
        onPointerCancel?.(e);
        cancelHold();
      }}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault();
          startHold();
        }
      }}
      onKeyUp={(e) => {
        onKeyUp?.(e);
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          cancelHold();
        }
      }}
      onBlur={(e) => {
        onBlur?.(e);
        cancelHold();
      }}
      className={cx(
        'mk-anim relative select-none overflow-hidden inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition-transform',
        holding && !reduced && 'scale-[0.98]',
        className
      )}
      style={{
        touchAction: 'none',
        ...style,
      }}
      {...rest}
    >
      <span
        aria-hidden="true"
        className={cx(
          'pointer-events-none absolute inset-y-0 left-0 origin-left',
          fillClassName
        )}
        style={{
          width: '100%',
          transform: `scaleX(${progress.toFixed(4)})`,
          transition: reduced ? 'none' : holding ? 'none' : `transform 160ms ${EASE_OUT_EXPO}`,
        }}
      />
      <span className="relative z-10 inline-flex items-center justify-center gap-2">
        {confirmed && confirmedLabel
          ? confirmedLabel
          : holding && holdingLabel
            ? holdingLabel
            : children}
      </span>
      <span className="sr-only">
        {confirmed
          ? 'Confirmed'
          : holding
            ? `Hold progress ${Math.round(progress * 100)}%`
            : 'Press and hold to confirm'}
      </span>
    </button>
  );
});

/* -------------------------------------------------------------------------- */
/* 3. ProgressMorphButton                                                     */
/* -------------------------------------------------------------------------- */

export type ProgressMorphStatus = 'idle' | 'loading' | 'success' | 'error';

export interface ProgressMorphButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Visual state of the morphing button. */
  status?: ProgressMorphStatus;
  /** Determinate progress (0..100). If omitted while loading, renders an indeterminate sweep. */
  progress?: number;
  /** Optional custom success content. Defaults to an animated checkmark SVG. */
  successContent?: React.ReactNode;
  /** Track color when morphed into progress bar. */
  trackClassName?: string;
  /** Fill color when morphed into progress bar. */
  barClassName?: string;
  /** Width of the pill when morphed into progress bar (default: 100%). */
  morphHeightPx?: number;
}

export const ProgressMorphButton = React.forwardRef<
  HTMLButtonElement,
  ProgressMorphButtonProps
>(function ProgressMorphButton(
  {
    status = 'idle',
    progress,
    successContent,
    trackClassName = 'bg-slate-200',
    barClassName = 'bg-[#0F2942]',
    morphHeightPx = 10,
    children,
    className,
    type = 'button',
    disabled,
    style,
    ...rest
  },
  ref
) {
  const reduced = usePrefersReducedMotion();
  const isLoading = status === 'loading';
  const isSuccess = status === 'success';
  const clampedProgress =
    typeof progress === 'number' ? Math.max(0, Math.min(100, progress)) : null;

  return (
    <>
      <MotionStyles />
      <button
        ref={ref}
        type={type}
        disabled={disabled || isLoading}
        aria-busy={isLoading}
        data-status={status}
        className={cx(
          'mk-anim relative inline-flex items-center justify-center overflow-hidden transition-all',
          isLoading && 'pointer-events-none',
          isSuccess && 'bg-emerald-600 text-white',
          className
        )}
        style={{
          transitionDuration: reduced ? '0ms' : '280ms',
          transitionTimingFunction: EASE_OUT_EXPO,
          minHeight: isLoading ? `${morphHeightPx}px` : undefined,
          paddingTop: isLoading ? 0 : undefined,
          paddingBottom: isLoading ? 0 : undefined,
          ...style,
        }}
        {...rest}
      >
        {/* Label layer */}
        <span
          className={cx(
            'inline-flex items-center justify-center gap-2 transition-all',
            isLoading || isSuccess ? 'scale-90 opacity-0' : 'scale-100 opacity-100'
          )}
          style={{
            transitionDuration: reduced ? '0ms' : '180ms',
            transitionTimingFunction: EASE_OUT_EXPO,
          }}
        >
          {children}
        </span>

        {/* Progress track overlay */}
        <span
          aria-hidden={!isLoading}
          className={cx(
            'pointer-events-none absolute inset-0 flex items-center transition-opacity',
            isLoading ? 'opacity-100' : 'opacity-0'
          )}
          style={{ transitionDuration: reduced ? '0ms' : '200ms' }}
        >
          <span
            className={cx('relative w-full overflow-hidden rounded-full', trackClassName)}
            style={{ height: `${morphHeightPx}px` }}
          >
            {clampedProgress !== null ? (
              <span
                className={cx('block h-full rounded-full', barClassName)}
                style={{
                  width: `${clampedProgress}%`,
                  transition: reduced ? 'none' : `width 200ms ${EASE_OUT_EXPO}`,
                }}
              />
            ) : (
              <span
                className={cx('block h-full w-1/3 rounded-full', barClassName)}
                style={{
                  animation: reduced ? 'none' : 'mk-indeterminate 1.1s ease-in-out infinite',
                }}
              />
            )}
          </span>
        </span>

        {/* Success checkmark overlay */}
        <span
          aria-hidden={!isSuccess}
          className={cx(
            'pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity',
            isSuccess ? 'opacity-100' : 'opacity-0'
          )}
          style={{ transitionDuration: reduced ? '0ms' : '180ms' }}
        >
          <span
            className="inline-flex items-center justify-center gap-1.5"
            style={{
              animation:
                isSuccess && !reduced ? `mk-check-pop 340ms ${EASE_SPRING} both` : undefined,
            }}
          >
            {successContent ?? (
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
          </span>
        </span>
      </button>
    </>
  );
});

/* -------------------------------------------------------------------------- */
/* 4. SquashToggle                                                            */
/* -------------------------------------------------------------------------- */

export interface SquashToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label?: React.ReactNode;
  ariaLabel?: string;
  id?: string;
  className?: string;
  trackOnClassName?: string;
  trackOffClassName?: string;
  thumbClassName?: string;
  size?: 'sm' | 'md';
}

export function SquashToggle({
  checked,
  onChange,
  disabled = false,
  label,
  ariaLabel,
  id,
  className,
  trackOnClassName = 'bg-[#0F2942]',
  trackOffClassName = 'bg-slate-300',
  thumbClassName = 'bg-white',
  size = 'md',
}: SquashToggleProps) {
  const reduced = usePrefersReducedMotion();
  const autoId = useId();
  const resolvedId = id ?? autoId;
  const [stretching, setStretching] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleToggle = useCallback(() => {
    if (disabled) return;
    if (!reduced) {
      setStretching(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setStretching(false), 180);
    }
    onChange(!checked);
  }, [checked, disabled, onChange, reduced]);

  const dims =
    size === 'sm'
      ? { track: 'h-6 w-11 p-0.5', thumb: 20, stretchW: 26, shift: 20 }
      : { track: 'h-7 w-13 p-0.5', thumb: 24, stretchW: 32, shift: 24 };

  const thumbWidth = stretching && !reduced ? dims.stretchW : dims.thumb;
  const translateX = checked ? dims.shift - (thumbWidth - dims.thumb) : 0;

  return (
    <div className={cx('inline-flex items-center gap-2.5', className)}>
      <button
        id={resolvedId}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={handleToggle}
        className={cx(
          'mk-anim relative inline-flex shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
          dims.track,
          checked ? trackOnClassName : trackOffClassName
        )}
        style={{
          transitionDuration: reduced ? '0ms' : '220ms',
          transitionTimingFunction: EASE_OUT_EXPO,
        }}
      >
        <span
          aria-hidden="true"
          className={cx('block rounded-full shadow-sm will-change-transform', thumbClassName)}
          style={{
            height: `${dims.thumb}px`,
            width: `${thumbWidth}px`,
            transform: `translate3d(${translateX}px, 0, 0) scaleY(${stretching && !reduced ? 0.92 : 1})`,
            transition: reduced
              ? 'none'
              : `transform 260ms ${EASE_SPRING}, width 160ms ${EASE_OUT_EXPO}`,
          }}
        />
      </button>
      {label && (
        <label
          htmlFor={resolvedId}
          className={cx(
            'select-none text-sm text-slate-700',
            disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
          )}
        >
          {label}
        </label>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. SlidingTabPill                                                          */
/* -------------------------------------------------------------------------- */

export interface SlidingTabItem<T extends string = string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  disabled?: boolean;
}

export interface SlidingTabPillProps<T extends string = string> {
  items: Array<SlidingTabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
  tabClassName?: string;
  activeTabClassName?: string;
  inactiveTabClassName?: string;
  pillClassName?: string;
  size?: 'sm' | 'md';
}

export function SlidingTabPill<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel = 'Tabs',
  className,
  tabClassName,
  activeTabClassName = 'text-white',
  inactiveTabClassName = 'text-slate-600 hover:text-slate-900',
  pillClassName = 'bg-[#0F2942] shadow-sm',
  size = 'md',
}: SlidingTabPillProps<T>) {
  const reduced = usePrefersReducedMotion();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const prevLeftRef = useRef<number | null>(null);

  const [pill, setPill] = useState<{
    left: number;
    right: number;
    ready: boolean;
    dir: 'left' | 'right';
  }>({ left: 0, right: 0, ready: false, dir: 'right' });

  const measure = useCallback(() => {
    const container = containerRef.current;
    const activeEl = tabRefs.current.get(value);
    if (!container || !activeEl) return;

    const cRect = container.getBoundingClientRect();
    const aRect = activeEl.getBoundingClientRect();
    const nextLeft = aRect.left - cRect.left;
    const nextRight = cRect.right - aRect.right;
    const dir =
      prevLeftRef.current === null || nextLeft >= prevLeftRef.current ? 'right' : 'left';
    prevLeftRef.current = nextLeft;

    setPill({
      left: Math.max(0, nextLeft),
      right: Math.max(0, nextRight),
      ready: true,
      dir,
    });
  }, [value]);

  useIsomorphicLayoutEffect(() => {
    measure();
  }, [measure, items.length]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(container);
    return () => ro.disconnect();
  }, [measure]);

  // Leading edge moves faster than trailing edge for elastic stretch glide
  const leftDuration = pill.dir === 'right' ? '320ms' : '180ms';
  const rightDuration = pill.dir === 'right' ? '180ms' : '320ms';

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={cx(
        'relative inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1',
        className
      )}
    >
      {pill.ready && (
        <span
          aria-hidden="true"
          className={cx('mk-anim pointer-events-none absolute top-1 bottom-1 rounded-lg', pillClassName)}
          style={{
            left: `${pill.left}px`,
            right: `${pill.right}px`,
            transition: reduced
              ? 'none'
              : `left ${leftDuration} ${EASE_OUT_EXPO}, right ${rightDuration} ${EASE_OUT_EXPO}`,
          }}
        />
      )}
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            ref={(el) => {
              tabRefs.current.set(item.value, el);
            }}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={item.disabled}
            onClick={() => {
              if (!item.disabled) onChange(item.value);
            }}
            className={cx(
              'mk-anim relative z-10 inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45',
              size === 'sm' ? 'min-h-[36px] px-3 text-xs' : 'min-h-[40px] px-4 text-sm',
              active ? activeTabClassName : inactiveTabClassName,
              tabClassName
            )}
            style={{ transitionDuration: reduced ? '0ms' : '180ms' }}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 6. BlurMorphIcon                                                           */
/* -------------------------------------------------------------------------- */

export interface BlurMorphIconProps {
  /** When true, displays `activeIcon`; otherwise displays `inactiveIcon`. */
  active: boolean;
  inactiveIcon: React.ReactNode;
  activeIcon: React.ReactNode;
  className?: string;
  durationMs?: number;
}

export function BlurMorphIcon({
  active,
  inactiveIcon,
  activeIcon,
  className,
  durationMs = 200,
}: BlurMorphIconProps) {
  const reduced = usePrefersReducedMotion();
  const transition = reduced
    ? 'none'
    : `opacity ${durationMs}ms ${EASE_OUT_EXPO}, transform ${durationMs}ms ${EASE_OUT_EXPO}, filter ${durationMs}ms ${EASE_OUT_EXPO}`;

  return (
    <span className={cx('relative inline-flex items-center justify-center', className)}>
      <span
        aria-hidden={active}
        className="mk-anim inline-flex items-center justify-center"
        style={{
          opacity: active ? 0 : 1,
          transform: reduced ? undefined : active ? 'scale(0.65) rotate(-12deg)' : 'scale(1) rotate(0deg)',
          filter: reduced ? undefined : active ? 'blur(4px)' : 'blur(0px)',
          transition,
        }}
      >
        {inactiveIcon}
      </span>
      <span
        aria-hidden={!active}
        className="mk-anim absolute inset-0 inline-flex items-center justify-center"
        style={{
          opacity: active ? 1 : 0,
          transform: reduced ? undefined : active ? 'scale(1) rotate(0deg)' : 'scale(0.65) rotate(12deg)',
          filter: reduced ? undefined : active ? 'blur(0px)' : 'blur(4px)',
          transition,
        }}
      >
        {activeIcon}
      </span>
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* 7. PulseConfirmBadge                                                       */
/* -------------------------------------------------------------------------- */

export interface PulseConfirmBadgeProps {
  /** Triggers an expanding ring + scale pulse each time this flips to true. */
  active: boolean;
  children: React.ReactNode;
  className?: string;
  ringClassName?: string;
}

export function PulseConfirmBadge({
  active,
  children,
  className,
  ringClassName = 'border-emerald-500/70',
}: PulseConfirmBadgeProps) {
  const reduced = usePrefersReducedMotion();
  const [pulseKey, setPulseKey] = useState(0);
  const prevActiveRef = useRef(active);

  useEffect(() => {
    if (active && !prevActiveRef.current) {
      setPulseKey((k) => k + 1);
    }
    prevActiveRef.current = active;
  }, [active]);

  return (
    <>
      <MotionStyles />
      <span
        className={cx('mk-anim relative inline-flex items-center justify-center', className)}
        style={{
          animation:
            pulseKey > 0 && active && !reduced
              ? `mk-badge-pop 340ms ${EASE_SPRING} both`
              : undefined,
        }}
      >
        {pulseKey > 0 && active && !reduced && (
          <span
            key={pulseKey}
            aria-hidden="true"
            className={cx(
              'mk-anim pointer-events-none absolute inset-0 rounded-full border-2',
              ringClassName
            )}
            style={{
              animation: `mk-pulse-ring 680ms ${EASE_OUT_QUART} forwards`,
            }}
          />
        )}
        <span className="relative z-10 inline-flex items-center gap-1.5">{children}</span>
      </span>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* 8. LiquidHeartButton                                                       */
/* -------------------------------------------------------------------------- */

export interface LiquidHeartButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  liked: boolean;
  onChange: (next: boolean) => void;
  count?: number;
  iconSize?: number;
  activeColor?: string;
}

export const LiquidHeartButton = React.forwardRef<
  HTMLButtonElement,
  LiquidHeartButtonProps
>(function LiquidHeartButton(
  {
    liked,
    onChange,
    count,
    iconSize = 20,
    activeColor = '#e11d48',
    className,
    type = 'button',
    disabled,
    onClick,
    'aria-label': ariaLabel,
    ...rest
  },
  ref
) {
  const reduced = usePrefersReducedMotion();
  const clipId = useId();
  const [burstKey, setBurstKey] = useState(0);

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      onClick?.(e);
      if (disabled) return;
      if (!liked && !reduced) {
        setBurstKey((k) => k + 1);
      }
      onChange(!liked);
    },
    [disabled, liked, onChange, onClick, reduced]
  );

  return (
    <>
      <MotionStyles />
      <button
        ref={ref}
        type={type}
        disabled={disabled}
        aria-pressed={liked}
        aria-label={ariaLabel ?? (liked ? 'Unlike' : 'Like')}
        onClick={handleClick}
        className={cx(
          'mk-anim inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50',
          liked ? 'text-rose-600' : 'text-slate-600',
          className
        )}
        {...rest}
      >
        <span
          key={burstKey}
          className="mk-anim inline-flex items-center justify-center"
          style={{
            animation:
              burstKey > 0 && liked && !reduced
                ? `mk-heart-pop 460ms ${EASE_SPRING} both`
                : undefined,
          }}
        >
          <svg
            width={iconSize}
            height={iconSize}
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="overflow-visible"
          >
            <defs>
              <clipPath id={clipId}>
                <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
              </clipPath>
            </defs>
            {/* Liquid fill */}
            <g clipPath={`url(#${clipId})`}>
              <rect
                x="-4"
                y="0"
                width="32"
                height="26"
                fill={activeColor}
                style={{
                  transform: liked ? 'translateY(0%)' : 'translateY(105%)',
                  transformOrigin: 'center bottom',
                  transition: reduced ? 'none' : `transform 380ms ${EASE_OUT_EXPO}`,
                  animation:
                    burstKey > 0 && liked && !reduced
                      ? `mk-liquid-slosh 480ms ${EASE_OUT_EXPO} both`
                      : undefined,
                }}
              />
            </g>
            {/* Outline */}
            <path
              d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
              fill="none"
              stroke={liked ? activeColor : 'currentColor'}
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        {typeof count === 'number' && (
          <span className="tabular-nums">{count}</span>
        )}
      </button>
    </>
  );
});

/* -------------------------------------------------------------------------- */
/* 9. SearchExpand                                                            */
/* -------------------------------------------------------------------------- */

export interface SearchExpandProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  expandedWidthClassName?: string;
  className?: string;
  inputClassName?: string;
  defaultExpanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}

export function SearchExpand({
  value,
  onChange,
  placeholder = 'Search...',
  ariaLabel = 'Search',
  expandedWidthClassName = 'w-56 sm:w-64',
  className,
  inputClassName,
  defaultExpanded = false,
  onExpandedChange,
}: SearchExpandProps) {
  const reduced = usePrefersReducedMotion();
  const [expanded, setExpanded] = useState(defaultExpanded || value.length > 0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const setOpen = useCallback(
    (next: boolean) => {
      setExpanded(next);
      onExpandedChange?.(next);
    },
    [onExpandedChange]
  );

  const handleOpen = useCallback(() => {
    setOpen(true);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, [setOpen]);

  const handleBlur = useCallback(() => {
    if (!value.trim()) {
      setOpen(false);
    }
  }, [setOpen, value]);

  const handleClear = useCallback(() => {
    onChange('');
    inputRef.current?.focus();
  }, [onChange]);

  return (
    <div
      className={cx(
        'mk-anim relative inline-flex h-10 items-center overflow-hidden rounded-full border border-slate-200 bg-white transition-all focus-within:border-[#0F2942] focus-within:ring-2 focus-within:ring-[#0F2942]/15',
        expanded ? expandedWidthClassName : 'w-10',
        className
      )}
      style={{
        transitionDuration: reduced ? '0ms' : '280ms',
        transitionTimingFunction: EASE_OUT_EXPO,
      }}
    >
      <button
        type="button"
        aria-label={expanded ? 'Focus search input' : ariaLabel}
        aria-expanded={expanded}
        onClick={handleOpen}
        className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center text-slate-500 hover:text-slate-900"
      >
        <svg
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
      </button>
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={handleBlur}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            if (value) {
              onChange('');
            } else {
              setOpen(false);
              inputRef.current?.blur();
            }
          }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        tabIndex={expanded ? 0 : -1}
        className={cx(
          'mk-anim h-full min-w-0 flex-1 bg-transparent pr-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none',
          expanded ? 'opacity-100' : 'pointer-events-none opacity-0',
          inputClassName
        )}
        style={{ transitionDuration: reduced ? '0ms' : '200ms' }}
      />
      {expanded && value.length > 0 && (
        <button
          type="button"
          aria-label="Clear search"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleClear}
          className="mr-1 inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <svg
            className="h-3.5 w-3.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.25"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 10. SkeletonHandoff                                                        */
/* -------------------------------------------------------------------------- */

export interface SkeletonHandoffProps {
  loading: boolean;
  children: React.ReactNode;
  /** Custom skeleton node. If omitted, renders a clean rounded shimmer block. */
  skeleton?: React.ReactNode;
  className?: string;
  skeletonClassName?: string;
  /** Transition duration in ms (default: 320). */
  durationMs?: number;
}

export function SkeletonHandoff({
  loading,
  children,
  skeleton,
  className,
  skeletonClassName = 'h-20 w-full rounded-xl',
  durationMs = 320,
}: SkeletonHandoffProps) {
  const reduced = usePrefersReducedMotion();
  const [showSkeleton, setShowSkeleton] = useState(loading);

  useEffect(() => {
    if (loading) {
      setShowSkeleton(true);
      return;
    }
    if (reduced) {
      setShowSkeleton(false);
      return;
    }
    const t = setTimeout(() => setShowSkeleton(false), durationMs);
    return () => clearTimeout(t);
  }, [loading, durationMs, reduced]);

  const transition = reduced
    ? 'none'
    : `opacity ${durationMs}ms ${EASE_OUT_EXPO}, transform ${durationMs}ms ${EASE_OUT_EXPO}, filter ${durationMs}ms ${EASE_OUT_EXPO}`;

  return (
    <>
      <MotionStyles />
      <div className={cx('relative', className)} aria-busy={loading}>
        <div
          className="mk-anim"
          style={{
            opacity: loading ? 0 : 1,
            transform: reduced ? undefined : loading ? 'translateY(4px)' : 'translateY(0)',
            filter: reduced ? undefined : loading ? 'blur(2px)' : 'blur(0)',
            transition,
          }}
        >
          {children}
        </div>
        {showSkeleton && (
          <div
            aria-hidden="true"
            className="mk-anim pointer-events-none absolute inset-0"
            style={{
              opacity: loading ? 1 : 0,
              transition: reduced ? 'none' : `opacity ${Math.round(durationMs * 0.85)}ms ${EASE_OUT_EXPO}`,
            }}
          >
            {skeleton ?? (
              <div
                className={cx('h-full w-full', skeletonClassName)}
                style={{
                  backgroundImage:
                    'linear-gradient(90deg, rgba(226,232,240,0.9) 25%, rgba(241,245,249,1) 50%, rgba(226,232,240,0.9) 75%)',
                  backgroundSize: '200% 100%',
                  animation: reduced ? 'none' : 'mk-shimmer 1.35s ease-in-out infinite',
                }}
              />
            )}
          </div>
        )}
      </div>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* 11. VelocityTiltCard                                                       */
/* -------------------------------------------------------------------------- */

export interface VelocityTiltCardProps
  extends React.HTMLAttributes<HTMLDivElement> {
  /** Maximum tilt angle in degrees (default: 7). */
  maxTiltDeg?: number;
  /** Sensitivity to pointer velocity (default: 0.08). */
  velocityFactor?: number;
  /** Perspective distance in px (default: 900). */
  perspectivePx?: number;
}

export const VelocityTiltCard = React.forwardRef<HTMLDivElement, VelocityTiltCardProps>(
  function VelocityTiltCard(
    {
      children,
      className,
      maxTiltDeg = 7,
      velocityFactor = 0.08,
      perspectivePx = 900,
      style,
      onPointerMove,
      onPointerLeave,
      onPointerUp,
      ...rest
    },
    ref
  ) {
    const reduced = usePrefersReducedMotion();
    const lastRef = useRef<{ x: number; y: number; t: number } | null>(null);
    const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [tilt, setTilt] = useState({ rx: 0, ry: 0, active: false });

    useEffect(() => {
      return () => {
        if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      };
    }, []);

    const resetTilt = useCallback(() => {
      lastRef.current = null;
      setTilt({ rx: 0, ry: 0, active: false });
    }, []);

    const handlePointerMove = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        onPointerMove?.(e);
        if (reduced || isCoarsePointer()) return;
        const now = performance.now();
        const prev = lastRef.current;
        if (prev) {
          const dt = Math.max(8, now - prev.t);
          const vx = ((e.clientX - prev.x) / dt) * 16; // px per frame approx
          const vy = ((e.clientY - prev.y) / dt) * 16;
          const ry = Math.max(-maxTiltDeg, Math.min(maxTiltDeg, vx * velocityFactor * 8));
          const rx = Math.max(-maxTiltDeg, Math.min(maxTiltDeg, -vy * velocityFactor * 8));
          setTilt({ rx, ry, active: true });
          if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
          settleTimerRef.current = setTimeout(() => {
            setTilt({ rx: 0, ry: 0, active: false });
          }, 90);
        }
        lastRef.current = { x: e.clientX, y: e.clientY, t: now };
      },
      [maxTiltDeg, onPointerMove, reduced, velocityFactor]
    );

    return (
      <div
        ref={ref}
        onPointerMove={handlePointerMove}
        onPointerLeave={(e) => {
          onPointerLeave?.(e);
          resetTilt();
        }}
        onPointerUp={(e) => {
          onPointerUp?.(e);
          resetTilt();
        }}
        className={cx('mk-anim will-change-transform', className)}
        style={{
          transform: reduced
            ? undefined
            : `perspective(${perspectivePx}px) rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`,
          transition: reduced
            ? 'none'
            : tilt.active
              ? `transform 100ms ${EASE_OUT_EXPO}`
              : `transform 460ms ${EASE_SPRING}`,
          ...style,
        }}
        {...rest}
      >
        {children}
      </div>
    );
  }
);

/* -------------------------------------------------------------------------- */
/* 12. MaskReveal                                                             */
/* -------------------------------------------------------------------------- */

export type MaskRevealDirection = 'up' | 'down' | 'left' | 'right';

export interface MaskRevealProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Direction the wipe opens toward (default: 'up'). */
  direction?: MaskRevealDirection;
  /** Reveal immediately on mount instead of waiting for IntersectionObserver. */
  immediate?: boolean;
  /** Delay before revealing in ms (default: 0). */
  delayMs?: number;
  /** Duration of the clip-path wipe in ms (default: 520). */
  durationMs?: number;
  /** IntersectionObserver threshold (default: 0.12). */
  threshold?: number;
  /** Reveal only once (default: true). */
  once?: boolean;
}

const HIDDEN_CLIPS: Record<MaskRevealDirection, string> = {
  up: 'inset(100% 0% 0% 0%)',
  down: 'inset(0% 0% 100% 0%)',
  left: 'inset(0% 0% 0% 100%)',
  right: 'inset(0% 100% 0% 0%)',
};

const HIDDEN_OFFSETS: Record<MaskRevealDirection, string> = {
  up: 'translate3d(0, 14px, 0)',
  down: 'translate3d(0, -14px, 0)',
  left: 'translate3d(14px, 0, 0)',
  right: 'translate3d(-14px, 0, 0)',
};

export function MaskReveal({
  children,
  direction = 'up',
  immediate = false,
  delayMs = 0,
  durationMs = 520,
  threshold = 0.12,
  once = true,
  className,
  style,
  ...rest
}: MaskRevealProps) {
  const reduced = usePrefersReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  // Start visible on SSR / without IntersectionObserver so content is never trapped invisible
  const [revealed, setRevealed] = useState(true);

  useEffect(() => {
    if (reduced) {
      setRevealed(true);
      return;
    }
    if (immediate) {
      setRevealed(false);
      const id = requestAnimationFrame(() => setRevealed(true));
      return () => cancelAnimationFrame(id);
    }
    if (typeof IntersectionObserver === 'undefined') {
      setRevealed(true);
      return;
    }
    const el = ref.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight && rect.bottom > 0) {
      setRevealed(true);
      return;
    }

    setRevealed(false);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setRevealed(true);
            if (once) observer.disconnect();
          } else if (!once) {
            setRevealed(false);
          }
        }
      },
      { threshold }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [immediate, once, reduced, threshold]);

  const show = reduced || revealed;

  return (
    <div
      ref={ref}
      className={cx('mk-anim will-change-transform', className)}
      style={{
        clipPath: show ? 'inset(0% 0% 0% 0%)' : HIDDEN_CLIPS[direction],
        opacity: show ? 1 : 0,
        transform: show ? 'translate3d(0, 0, 0)' : HIDDEN_OFFSETS[direction],
        transition: reduced
          ? 'none'
          : `clip-path ${durationMs}ms ${EASE_OUT_EXPO} ${delayMs}ms, opacity ${Math.round(durationMs * 0.7)}ms ${EASE_OUT_EXPO} ${delayMs}ms, transform ${durationMs}ms ${EASE_OUT_EXPO} ${delayMs}ms`,
        ...style,
      }}
      {...rest}
    >
      {children}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 13. OriginPopover                                                          */
/* -------------------------------------------------------------------------- */

export interface OriginPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The trigger element wrapped inside the popover anchor. */
  trigger: React.ReactNode;
  children: React.ReactNode;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'bottom';
  className?: string;
  panelClassName?: string;
  /** Optional explicit CSS transform-origin override. */
  origin?: string;
}

export function OriginPopover({
  open,
  onOpenChange,
  trigger,
  children,
  align = 'end',
  side = 'bottom',
  className,
  panelClassName,
  origin,
}: OriginPopoverProps) {
  const reduced = usePrefersReducedMotion();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [rendered, setRendered] = useState(open);
  const [visible, setVisible] = useState(open);
  const [computedOrigin, setComputedOrigin] = useState(
    origin ?? (side === 'bottom' ? (align === 'end' ? 'top right' : align === 'start' ? 'top left' : 'top center') : align === 'end' ? 'bottom right' : align === 'start' ? 'bottom left' : 'bottom center')
  );

  useEffect(() => {
    if (origin) {
      setComputedOrigin(origin);
    }
  }, [origin]);

  useEffect(() => {
    if (open) {
      setRendered(true);
      const id = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(id);
    }
    setVisible(false);
    if (reduced) {
      setRendered(false);
      return;
    }
    const t = setTimeout(() => setRendered(false), 180);
    return () => clearTimeout(t);
  }, [open, reduced]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        onOpenChange(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onOpenChange(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onOpenChange]);

  const handleTriggerClickCapture = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (origin) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const xPct = Math.round(((e.clientX - rect.left) / rect.width) * 100);
      const clampedX = Math.max(0, Math.min(100, Number.isFinite(xPct) ? xPct : 50));
      setComputedOrigin(side === 'bottom' ? `${clampedX}% 0%` : `${clampedX}% 100%`);
    },
    [origin, side]
  );

  const alignClass = useMemo(() => {
    if (align === 'start') return 'left-0';
    if (align === 'center') return 'left-1/2 -translate-x-1/2';
    return 'right-0';
  }, [align]);

  const sideClass = side === 'bottom' ? 'top-full mt-2' : 'bottom-full mb-2';

  return (
    <div ref={rootRef} className={cx('relative inline-flex', className)}>
      <div onClickCapture={handleTriggerClickCapture} className="inline-flex">
        {trigger}
      </div>
      {rendered && (
        <div
          role="dialog"
          className={cx(
            'mk-anim absolute z-50 min-w-[200px] rounded-xl border border-slate-200 bg-white p-2 shadow-xl',
            alignClass,
            sideClass,
            panelClassName
          )}
          style={{
            transformOrigin: computedOrigin,
            opacity: visible ? 1 : 0,
            transform: reduced
              ? undefined
              : align === 'center'
                ? `translateX(-50%) scale(${visible ? 1 : 0.92})`
                : `scale(${visible ? 1 : 0.92})`,
            transition: reduced
              ? 'none'
              : `opacity 170ms ${EASE_OUT_EXPO}, transform 220ms ${EASE_OUT_EXPO}`,
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 14. RubberBandScroll                                                       */
/* -------------------------------------------------------------------------- */

export interface RubberBandScrollProps
  extends React.HTMLAttributes<HTMLDivElement> {
  /** Maximum overscroll stretch in pixels (default: 40). */
  maxPullPx?: number;
  /** Resistance damping factor (default: 0.32). */
  resistance?: number;
}

export const RubberBandScroll = React.forwardRef<HTMLDivElement, RubberBandScrollProps>(
  function RubberBandScroll(
    {
      children,
      className,
      maxPullPx = 40,
      resistance = 0.32,
      style,
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
      onWheel,
      ...rest
    },
    ref
  ) {
    const reduced = usePrefersReducedMotion();
    const internalRef = useRef<HTMLDivElement | null>(null);
    const touchStartYRef = useRef<number | null>(null);
    const wheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [pullY, setPullY] = useState(0);
    const [pulling, setPulling] = useState(false);

    useEffect(() => {
      return () => {
        if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
      };
    }, []);

    const setRefs = useCallback(
      (node: HTMLDivElement | null) => {
        internalRef.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
      },
      [ref]
    );

    const rubber = useCallback(
      (delta: number) => {
        const damped = Math.sign(delta) * Math.min(maxPullPx, Math.abs(delta) * resistance);
        return Math.round(damped * 100) / 100;
      },
      [maxPullPx, resistance]
    );

    const release = useCallback(() => {
      touchStartYRef.current = null;
      setPulling(false);
      setPullY(0);
    }, []);

    const handleTouchStart = useCallback(
      (e: React.TouchEvent<HTMLDivElement>) => {
        onTouchStart?.(e);
        if (reduced) return;
        touchStartYRef.current = e.touches[0]?.clientY ?? null;
      },
      [onTouchStart, reduced]
    );

    const handleTouchMove = useCallback(
      (e: React.TouchEvent<HTMLDivElement>) => {
        onTouchMove?.(e);
        if (reduced || touchStartYRef.current === null) return;
        const el = internalRef.current;
        if (!el) return;
        const y = e.touches[0]?.clientY;
        if (typeof y !== 'number') return;
        const delta = y - touchStartYRef.current;
        const atTop = el.scrollTop <= 0;
        const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;

        if ((atTop && delta > 0) || (atBottom && delta < 0)) {
          setPulling(true);
          setPullY(rubber(delta));
        } else if (pullY !== 0) {
          setPulling(false);
          setPullY(0);
        }
      },
      [onTouchMove, pullY, reduced, rubber]
    );

    const handleWheel = useCallback(
      (e: React.WheelEvent<HTMLDivElement>) => {
        onWheel?.(e);
        if (reduced) return;
        const el = internalRef.current;
        if (!el || Math.abs(e.deltaY) < 4) return;
        const atTop = el.scrollTop <= 0;
        const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;

        if ((atTop && e.deltaY < 0) || (atBottom && e.deltaY > 0)) {
          setPulling(true);
          setPullY((prev) => {
            const next = prev + rubber(-e.deltaY * 0.25);
            return Math.max(-maxPullPx * 0.45, Math.min(maxPullPx * 0.45, next));
          });
          if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
          wheelTimerRef.current = setTimeout(() => {
            setPulling(false);
            setPullY(0);
          }, 110);
        }
      },
      [maxPullPx, onWheel, reduced, rubber]
    );

    return (
      <div
        ref={setRefs}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={(e) => {
          onTouchEnd?.(e);
          release();
        }}
        onTouchCancel={(e) => {
          onTouchCancel?.(e);
          release();
        }}
        onWheel={handleWheel}
        className={cx('overflow-y-auto overscroll-contain', className)}
        style={style}
        {...rest}
      >
        <div
          className="mk-anim will-change-transform"
          style={{
            transform: reduced || pullY === 0 ? undefined : `translate3d(0, ${pullY}px, 0)`,
            transition: reduced
              ? 'none'
              : pulling
                ? 'none'
                : `transform 420ms ${EASE_SPRING}`,
          }}
        >
          {children}
        </div>
      </div>
    );
  }
);
