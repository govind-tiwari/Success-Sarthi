'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Award, CheckCircle2, Crown, Mail, MapPin, Menu, Phone, User, X } from 'lucide-react';
import { SafeImage } from './SafeImage';
import { PWAInstallButton } from './PWAInstallButton';
import { SchoolLogoLoader, SchoolLogoMark } from './ui/SchoolLogoLoader';
import { UnifiedFileUploader, type UploadedAsset } from './ui/UnifiedFileUploader';
import { saveAdmissionEnquiry } from '../lib/db/provider';
import { areSectionsEnabled, formatClassLabel } from '../lib/erpHelpers';
import { DEFAULT_WEBSITE_CONFIG } from '../lib/seedData';
import type {
  AdmissionRecord,
  DbProviderId,
  PublicContentItem,
  PublicTopper,
  SchoolClass,
  SchoolSettings,
  WebsiteConfig,
  WebsiteSectionConfig,
} from '../types/erp';

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return reduced;
}

/**
 * Progressive-enhancement mask-wipe reveal wrapper.
 * Starts fully visible on SSR, when IntersectionObserver is unavailable, or when reduced-motion is preferred.
 */
const MaskRevealSection: React.FC<{
  children: React.ReactNode;
  className?: string;
  immediate?: boolean;
}> = ({ children, className = '', immediate = false }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(true);
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === 'undefined') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    if (immediate) {
      setArmed(true);
      setVisible(true);
      return;
    }
    const rect = el.getBoundingClientRect();
    // Keep above-the-fold sections visible immediately to protect LCP.
    if (rect.top < window.innerHeight * 0.92) {
      setVisible(true);
      return;
    }
    setArmed(true);
    setVisible(false);
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [immediate]);

  return (
    <div
      ref={ref}
      className={`anim-mask-reveal motion-reduce:transition-none motion-reduce:transform-none ${className}`}
      style={
        armed
          ? {
              clipPath: visible ? 'inset(0 0 0% 0)' : 'inset(0 0 10% 0)',
              opacity: visible ? 1 : 0.001,
              transform: visible ? 'translate3d(0, 0, 0)' : 'translate3d(0, 12px, 0)',
              transition:
                'clip-path 480ms cubic-bezier(0.22, 1, 0.36, 1), opacity 380ms cubic-bezier(0.22, 1, 0.36, 1), transform 460ms cubic-bezier(0.22, 1, 0.36, 1)',
            }
          : undefined
      }
    >
      {children}
    </div>
  );
};

/**
 * Subtle magnetic pull CTA link (disabled on coarse pointers and prefers-reduced-motion).
 */
const MagneticCtaLink: React.FC<{
  href: string;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}> = ({ href, className = '', style, children }) => {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setEnabled(!coarse && !reduced);
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLAnchorElement>) => {
    if (!enabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    const relY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    setOffset({
      x: Math.max(-6, Math.min(6, relX * 6)),
      y: Math.max(-4, Math.min(4, relY * 4)),
    });
  };

  const reset = () => setOffset({ x: 0, y: 0 });

  return (
    <a
      href={href}
      onPointerMove={handlePointerMove}
      onPointerLeave={reset}
      onBlur={reset}
      className={className}
      style={{
        ...style,
        transform: enabled ? `translate3d(${offset.x.toFixed(2)}px, ${offset.y.toFixed(2)}px, 0)` : undefined,
        transition:
          offset.x === 0 && offset.y === 0
            ? 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms ease'
            : 'transform 90ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms ease',
      }}
    >
      <span
        className="inline-flex items-center gap-2"
        style={{
          transform: enabled
            ? `translate3d(${(offset.x * 0.35).toFixed(2)}px, ${(offset.y * 0.35).toFixed(2)}px, 0)`
            : undefined,
          transition:
            offset.x === 0 && offset.y === 0
              ? 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)'
              : 'transform 90ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {children}
      </span>
    </a>
  );
};

interface PublicWebsiteProps {
  content: PublicContentItem[];
  settings: SchoolSettings;
  classes?: SchoolClass[];
  activeDbProvider: DbProviderId;
  toppers?: { overall: PublicTopper | null; byClass: PublicTopper[] };
  studentCount?: number;
  classCount?: number;
  hydrated?: boolean;
  websiteConfigOverride?: WebsiteConfig;
  pendingNotice?: {
    email: string;
    status: 'pending_review' | 'suspended';
  } | null;
  onSignOutPending?: () => void;
  onOpenPortal: () => void;
  onAdmissionCreated: (record: AdmissionRecord) => void;
}

const FALLBACK_GRADES = [
  'Grade 1',
  'Grade 2',
  'Grade 3',
  'Grade 4',
  'Grade 5',
  'Grade 6',
  'Grade 7',
  'Grade 8',
  'Grade 9',
  'Grade 10',
];

const LOCAL_RESPONSIVE_WIDTHS: Record<string, { full: number; small: number }> = {
  '/assets/images/campus.webp': { full: 960, small: 480 },
  '/assets/images/classroom.webp': { full: 640, small: 480 },
  '/assets/images/lab.webp': { full: 640, small: 480 },
  '/assets/images/library.webp': { full: 640, small: 480 },
};

function getLocalResponsiveSrcSet(mediaUrl?: string): string | undefined {
  if (!mediaUrl) return undefined;
  const trimmed = mediaUrl.trim();
  const spec = LOCAL_RESPONSIVE_WIDTHS[trimmed];
  if (!spec) return undefined;
  const smallUrl = trimmed.replace(/\.webp$/, `-${spec.small}.webp`);
  return `${smallUrl} ${spec.small}w, ${trimmed} ${spec.full}w`;
}

function getSectionToneClasses(tone?: WebsiteSectionConfig['backgroundTone']): {
  wrapper: string;
  heading: string;
  subtext: string;
  cardBg: string;
  muted: string;
} {
  switch (tone) {
    case 'navy':
      return {
        wrapper: 'bg-[#0F2942] text-white',
        heading: 'text-white',
        subtext: 'text-slate-200',
        cardBg: 'bg-white/10 border-white/15 text-white',
        muted: 'text-slate-300',
      };
    case 'slate':
      return {
        wrapper: 'border-y border-slate-200 bg-slate-100/80 text-[#0F172A]',
        heading: 'text-[#0F2942]',
        subtext: 'text-slate-600',
        cardBg: 'bg-white border-slate-200',
        muted: 'text-slate-500',
      };
    case 'warm':
      return {
        wrapper: 'border-y border-amber-200/70 bg-amber-50/50 text-[#0F172A]',
        heading: 'text-[#0F2942]',
        subtext: 'text-slate-700',
        cardBg: 'bg-white border-amber-200/80',
        muted: 'text-slate-600',
      };
    default:
      return {
        wrapper: '',
        heading: 'text-[#0F2942]',
        subtext: 'text-slate-600',
        cardBg: 'bg-white border-slate-200',
        muted: 'text-slate-500',
      };
  }
}

export const PublicWebsite: React.FC<PublicWebsiteProps> = ({
  content,
  settings,
  classes = [],
  activeDbProvider,
  toppers,
  studentCount,
  classCount,
  hydrated = true,
  websiteConfigOverride,
  pendingNotice,
  onSignOutPending,
  onOpenPortal,
  onAdmissionCreated,
}) => {
  const visible = content
    .filter((c) => c.visible)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const hero = visible.find((c) => c.section === 'banner');
  const catalog = visible.filter((c) => c.section === 'catalog');
  const gallery = visible.filter((c) => c.section === 'gallery' && c.consentVerified !== false);
  const notices = visible.filter((c) => c.section === 'notice');
  const sectionsEnabled = areSectionsEnabled(settings);
  const [selectedTopperId, setSelectedTopperId] = useState<string>('overall');

  const websiteConfig = useMemo<WebsiteConfig>(() => {
    const base = websiteConfigOverride ?? settings.websiteConfig ?? DEFAULT_WEBSITE_CONFIG;
    const existingIds = new Set(base.sections.map((s) => s.id));
    const mergedSections = [
      ...base.sections,
      ...DEFAULT_WEBSITE_CONFIG.sections.filter((d) => !existingIds.has(d.id)),
    ].sort((a, b) => a.order - b.order);
    return {
      ...DEFAULT_WEBSITE_CONFIG,
      ...base,
      sections: mergedSections,
    };
  }, [settings.websiteConfig, websiteConfigOverride]);

  const sectionMap = useMemo(
    () => new Map(websiteConfig.sections.map((s) => [s.id, s])),
    [websiteConfig.sections]
  );

  const gradeOptions = useMemo(() => {
    const dynamicNames = Array.from(
      new Set(classes.map((c) => c.name.trim()).filter(Boolean))
    );
    return dynamicNames.length > 0 ? dynamicNames : FALLBACK_GRADES;
  }, [classes]);

  const activeTopper: PublicTopper | null =
    settings.showTopperBanner === false
      ? null
      : selectedTopperId === 'overall'
        ? (toppers?.overall ?? toppers?.byClass?.[0] ?? null)
        : (toppers?.byClass?.find(
            (t) => formatClassLabel(t.className, t.section, sectionsEnabled) === selectedTopperId
          ) ??
            toppers?.overall ??
            null);

  const [applicantName, setApplicantName] = useState('');
  const [targetClass, setTargetClass] = useState(() =>
    gradeOptions.includes('Grade 5') ? 'Grade 5' : gradeOptions[0] || 'Grade 5'
  );
  const [guardianName, setGuardianName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [uploadedDoc, setUploadedDoc] = useState<UploadedAsset | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!gradeOptions.includes(targetClass) && gradeOptions[0]) {
      setTargetClass(gradeOptions[0]);
    }
  }, [gradeOptions, targetClass]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!applicantName.trim() || !guardianName.trim() || phone.trim().length < 8) {
      setFeedback({
        ok: false,
        text: 'Please enter student name, parent name, and a valid mobile number.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const documentKey = uploadedDoc?.key;
      const documentName = uploadedDoc?.name;

      const saved = await saveAdmissionEnquiry(activeDbProvider, {
        applicantName,
        targetClass,
        guardianName,
        phone,
        email,
        notes,
        documentKey,
        documentName,
      });

      onAdmissionCreated({
        id: saved.id,
        schoolId: settings.schoolId,
        applicantName: applicantName.trim(),
        targetClass,
        guardianName: guardianName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        notes: notes.trim(),
        documentKey,
        documentName,
        status: 'pending',
        createdAt: new Date().toISOString().slice(0, 10),
      });

      setApplicantName('');
      setGuardianName('');
      setPhone('');
      setEmail('');
      setNotes('');
      setUploadedDoc(null);
      setFeedback({
        ok: true,
        text: `Enquiry received (${saved.id}) and saved via ${saved.storedIn}. Our admissions desk will call you within one working day.`,
      });
    } catch (error) {
      setFeedback({
        ok: false,
        text: error instanceof Error ? error.message : 'Unable to submit enquiry right now.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const footerSection = sectionMap.get('footer');
  const mainSections = websiteConfig.sections.filter((s) => s.id !== 'footer' && s.enabled);

  const renderSection = (sec: WebsiteSectionConfig) => {
    const tone = getSectionToneClasses(sec.backgroundTone);
    const sectionAccent = sec.accentColor || websiteConfig.accentColor;

    switch (sec.id) {
      case 'topper': {
        if (!activeTopper || settings.showTopperBanner === false) return null;
        const topperWrapperBg =
          sec.backgroundTone && sec.backgroundTone !== 'navy'
            ? `border ${tone.cardBg}`
            : 'border-[#0F2942]/15 bg-gradient-to-r from-[#0F2942] via-[#163A5B] to-[#0F2942] text-white';
        const isDarkTopper = !sec.backgroundTone || sec.backgroundTone === 'navy';
        return (
          <section key="topper" id="topper" className="mx-auto max-w-[1200px] px-4 pt-6 sm:px-6">
            <div className={`overflow-hidden rounded-xl border shadow-sm ${topperWrapperBg}`}>
              <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-5 sm:p-5">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="h-[96px] w-[72px] shrink-0 overflow-hidden rounded-lg border-2 border-amber-300/80 bg-slate-800 shadow">
                    {activeTopper.photoUrl ? (
                      <SafeImage
                        src={activeTopper.photoUrl}
                        alt={activeTopper.name}
                        className="h-full w-full object-cover"
                        fallbackLabel={activeTopper.name}
                        schoolLogoUrl={settings.schoolLogoUrl}
                        schoolName={settings.schoolName}
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center text-amber-200/80">
                        <User className="h-7 w-7" />
                        <span className="mt-0.5 text-[9px] uppercase tracking-wider">3:4</span>
                      </div>
                    )}
                  </div>

                  <div className="min-w-0">
                    <div
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        isDarkTopper ? 'bg-amber-400/20 text-amber-200' : 'bg-amber-100 text-[#0F2942]'
                      }`}
                      style={sectionAccent && isDarkTopper ? { color: sectionAccent } : undefined}
                    >
                      {activeTopper.scope === 'overall' ? (
                        <Crown className="h-3.5 w-3.5" />
                      ) : (
                        <Award className="h-3.5 w-3.5" />
                      )}
                      {activeTopper.scope === 'overall'
                        ? `${sec.badgeText || sec.heading || 'Overall School Topper'} · ${settings.academicSession || '2026–27'}`
                        : `Class Topper · ${formatClassLabel(activeTopper.className, activeTopper.section, sectionsEnabled)}`}
                    </div>
                    <h2
                      className={`mt-1.5 truncate font-display text-2xl font-semibold tracking-tight ${
                        isDarkTopper ? 'text-white' : 'text-[#0F2942]'
                      }`}
                    >
                      {activeTopper.name}
                    </h2>
                    <p className={`mt-0.5 text-xs ${isDarkTopper ? 'text-slate-200' : 'text-slate-600'}`}>
                      {formatClassLabel(activeTopper.className, activeTopper.section, sectionsEnabled)}
                      {activeTopper.achievement ? ` · ${activeTopper.achievement}` : ''}
                      {!activeTopper.consentVerified && ' · Name masked pending parental consent'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-start gap-2 sm:items-end shrink-0">
                  <div className="flex items-baseline gap-2.5">
                    <span
                      className={`font-mono text-3xl font-bold tabular-nums ${
                        isDarkTopper ? 'text-amber-300' : 'text-[#0F2942]'
                      }`}
                      style={sectionAccent && isDarkTopper ? { color: sectionAccent } : undefined}
                    >
                      {activeTopper.percentage.toFixed(1)}%
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 font-mono text-xs font-semibold ${
                        isDarkTopper ? 'bg-white/15 text-white' : 'bg-[#0F2942]/10 text-[#0F2942]'
                      }`}
                    >
                      Grade {activeTopper.grade}
                    </span>
                  </div>
                  <p className={`text-[11px] ${isDarkTopper ? 'text-slate-300' : 'text-slate-500'}`}>
                    Total {activeTopper.totalScore} / {activeTopper.totalMax}
                  </p>
                </div>
              </div>

              {(toppers?.overall || (toppers?.byClass && toppers.byClass.length > 0)) && (
                <div
                  className={`flex flex-wrap items-center gap-2 border-t px-5 py-2.5 ${
                    isDarkTopper ? 'border-white/10 bg-black/15' : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <span
                    className={`text-[10px] font-medium uppercase tracking-wider mr-1 ${
                      isDarkTopper ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {sec.subheading || 'Honour Roll:'}
                  </span>
                  {toppers?.overall && (
                    <button
                      type="button"
                      onClick={() => setSelectedTopperId('overall')}
                      className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        selectedTopperId === 'overall'
                          ? 'bg-amber-300 text-[#0F2942]'
                          : isDarkTopper
                            ? 'bg-white/10 text-white hover:bg-white/20'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      School Topper ({toppers.overall.percentage.toFixed(1)}%)
                    </button>
                  )}
                  {(toppers?.byClass ?? []).map((ct) => {
                    const key = formatClassLabel(ct.className, ct.section, sectionsEnabled);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSelectedTopperId(key)}
                        className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                          selectedTopperId === key
                            ? 'bg-amber-300 text-[#0F2942]'
                            : isDarkTopper
                              ? 'bg-white/10 text-white hover:bg-white/20'
                              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {key} · {ct.percentage.toFixed(1)}%
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        );
      }

      case 'hero': {
        const heroHeading =
          sec.heading || hero?.title || 'Grounded academics, daily clarity for every family.';
        const heroSubheading =
          sec.subheading ||
          settings.schoolTagline ||
          hero?.subtitle ||
          `${settings.schoolName} unites classroom learning, NFC card attendance, transparent fee billing, and parent updates in one campus system.`;
        const heroBadge =
          sec.badgeText ||
          settings.heroBadgeText ||
          hero?.category ||
          `Admissions ${settings.academicSession || '2027–28'}`;

        return (
          <section key="hero" className={tone.wrapper}>
            <div className="mx-auto max-w-[1200px] px-4 pt-8 pb-8 sm:px-6 sm:pt-10 sm:pb-10">
              <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
                <div className="flex flex-col justify-between py-2 lg:col-span-5">
                  <div>
                    <p
                      className={`text-xs font-medium ${tone.muted}`}
                      style={sec.accentColor ? { color: sec.accentColor } : undefined}
                    >
                      {heroBadge}
                    </p>
                    <h1
                      className={`mt-4 font-display font-semibold tracking-tight leading-[1.1] ${tone.heading}`}
                      style={{ fontSize: 'clamp(2.25rem, 4vw, 3.25rem)', textWrap: 'balance' }}
                    >
                      {heroHeading}
                    </h1>
                    <p className={`mt-5 text-[15px] leading-relaxed max-w-[52ch] ${tone.subtext}`}>
                      {heroSubheading}
                    </p>
                  </div>

                  <div className="mt-8 flex flex-wrap items-center gap-5">
                    <a
                      href="#admissions"
                      className="inline-flex items-center gap-2 rounded-md bg-[#0F2942] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1A3D5C] whitespace-nowrap shrink-0"
                      style={
                        sec.accentColor && sec.backgroundTone === 'navy'
                          ? { backgroundColor: sec.accentColor, color: '#0F2942' }
                          : undefined
                      }
                    >
                      {sec.primaryCtaLabel || 'Apply for Admission'}
                      <ArrowRight className="h-4 w-4" />
                    </a>
                    <button
                      type="button"
                      onClick={onOpenPortal}
                      className={`text-sm font-medium underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer ${
                        sec.backgroundTone === 'navy'
                          ? 'text-amber-300 hover:text-amber-200'
                          : 'text-[#0F2942] hover:text-[#1A3D5C]'
                      }`}
                    >
                      {sec.secondaryCtaLabel || 'Student, Teacher & Admin ERP'}
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7 aspect-[16/9] overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                  {!hero && !hydrated ? (
                    <div
                      className="h-full w-full animate-pulse bg-gradient-to-br from-slate-100 via-slate-200/70 to-slate-100"
                      aria-hidden="true"
                    />
                  ) : (
                    <SafeImage
                      src={hero?.mediaUrl}
                      srcSet={getLocalResponsiveSrcSet(hero?.mediaUrl)}
                      sizes="(max-width: 768px) 100vw, 58vw"
                      r2Key={hero?.r2Key}
                      alt={`${settings.schoolName} campus architecture`}
                      className="h-full w-full object-cover"
                      fallbackLabel={`${settings.schoolName} Main Campus`}
                      schoolLogoUrl={settings.schoolLogoUrl}
                      schoolName={settings.schoolName}
                      loading="eager"
                      fetchPriority="high"
                      decoding="sync"
                      width={960}
                      height={536}
                    />
                  )}
                </div>
              </div>
            </div>
          </section>
        );
      }

      case 'stats': {
        return (
          <section key="stats" className={tone.wrapper}>
            <div className="mx-auto max-w-[1200px] px-4 py-4 sm:px-6">
              {sec.heading && sec.heading !== 'Campus Highlights' && (
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className={`font-display text-lg font-semibold ${tone.heading}`}>{sec.heading}</h2>
                  {sec.subheading && <p className={`text-xs ${tone.muted}`}>{sec.subheading}</p>}
                </div>
              )}
              <div className="grid grid-cols-2 border-y border-slate-200 bg-white text-[#0F172A] lg:grid-cols-4">
                <div className="border-r border-b border-slate-200 p-4 sm:p-5 lg:border-b-0">
                  <p className="text-xs text-slate-500">Enrolled Students</p>
                  <p className="mt-1 font-mono text-xl sm:text-2xl font-semibold tabular-nums text-[#0F2942]">
                    {typeof studentCount === 'number' && studentCount > 0
                      ? studentCount.toLocaleString('en-IN')
                      : '—'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {typeof classCount === 'number' && classCount > 0
                      ? `${classCount} active ${sectionsEnabled ? 'class section(s)' : 'class(es)'}`
                      : 'Grades 1 through 10'}
                  </p>
                </div>
                <div className="border-b border-slate-200 p-5 lg:border-r lg:border-b-0">
                  <p className="text-xs text-slate-500">{websiteConfig.nfcLabel || 'Attendance System'}</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F2942]">
                    {websiteConfig.nfcTitle || '13.56 MHz'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {websiteConfig.nfcSubtitle || 'NTAG213 tap confirmation < 2s'}
                  </p>
                </div>
                <div className="border-r border-slate-200 p-5">
                  <p className="text-xs text-slate-500">Library Collection</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F2942]">
                    {settings.libraryCountDisplay || '6,400+'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Cataloged print titles</p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-slate-500">Academic Session</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-[#0F2942]">
                    {settings.academicSession || '2026–27'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">NFC, Marks &amp; Parent Portal</p>
                </div>
              </div>
            </div>
          </section>
        );
      }

      case 'catalog': {
        return (
          <section key="catalog" id="catalog" className={`py-14 ${tone.wrapper}`}>
            <div className="mx-auto max-w-[1200px] px-6">
              <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
                <div>
                  {sec.badgeText && (
                    <span
                      className="mb-1.5 inline-block text-xs font-semibold uppercase tracking-wide text-amber-700"
                      style={sectionAccent ? { color: sectionAccent } : undefined}
                    >
                      {sec.badgeText}
                    </span>
                  )}
                  <h2 className={`font-display text-3xl font-semibold tracking-tight ${tone.heading}`}>
                    {sec.heading || 'Academic Catalog & Facilities'}
                  </h2>
                  <p className={`mt-1.5 text-sm ${tone.subtext}`}>
                    {sec.subheading ||
                      'Updated directly from the Success Sarthi Admin CMS with no developer deployment needed.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenPortal}
                  className={`text-sm font-medium underline underline-offset-4 self-start sm:self-auto whitespace-nowrap cursor-pointer ${
                    sec.backgroundTone === 'navy'
                      ? 'text-amber-300 hover:text-amber-200'
                      : 'text-[#0F2942] hover:text-[#1A3D5C]'
                  }`}
                >
                  {sec.secondaryCtaLabel || 'Manage content in ERP'}
                </button>
              </div>

              <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
                {catalog.map((item, idx) => (
                  <article
                    key={item.id}
                    className={`flex flex-col overflow-hidden rounded-lg border bg-white text-[#0F172A] border-slate-200 ${
                      idx === 0 ? 'lg:col-span-2 lg:flex-row' : ''
                    }`}
                  >
                    <div
                      className={`aspect-[4/3] overflow-hidden bg-slate-100 ${
                        idx === 0 ? 'lg:w-1/2' : ''
                      }`}
                    >
                      <SafeImage
                        src={item.mediaUrl}
                        srcSet={getLocalResponsiveSrcSet(item.mediaUrl)}
                        sizes="(max-width: 768px) 100vw, 33vw"
                        r2Key={item.r2Key}
                        alt={item.title}
                        fallbackLabel={item.title}
                        schoolLogoUrl={settings.schoolLogoUrl}
                        schoolName={settings.schoolName}
                        width={640}
                        height={478}
                        loading="lazy"
                        decoding="async"
                      />
                    </div>
                    <div className={`flex flex-1 flex-col justify-between p-6 ${idx === 0 ? 'lg:w-1/2' : ''}`}>
                      <div>
                        <p className="text-xs text-slate-500">
                          {item.category} · Updated {item.updatedAt}
                        </p>
                        <h3 className="mt-2 font-display text-xl font-semibold text-[#0F2942]">{item.title}</h3>
                        <p className="mt-2.5 text-sm leading-relaxed text-slate-600">{item.subtitle}</p>
                      </div>
                      <a
                        href="#admissions"
                        className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-[#0F2942] hover:underline underline-offset-4"
                      >
                        {sec.primaryCtaLabel || 'Enquire for placement'}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        );
      }

      case 'gallery': {
        const galleryWrapper =
          sec.backgroundTone && sec.backgroundTone !== 'light'
            ? tone.wrapper
            : 'border-y border-slate-200 bg-white';
        return (
          <section key="gallery" id="gallery" className={`py-14 ${galleryWrapper}`}>
            <div className="mx-auto max-w-[1200px] px-6">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
                <div>
                  {sec.badgeText && (
                    <span
                      className="mb-1.5 inline-block text-xs font-semibold uppercase tracking-wide text-amber-700"
                      style={sectionAccent ? { color: sectionAccent } : undefined}
                    >
                      {sec.badgeText}
                    </span>
                  )}
                  <h2 className={`font-display text-3xl font-semibold tracking-tight ${tone.heading}`}>
                    {sec.heading || 'Campus Gallery'}
                  </h2>
                  <p className={`mt-1.5 text-sm ${tone.subtext}`}>
                    {sec.subheading ||
                      'Student names and photographs appear publicly only after recorded parental consent (DPDP aligned).'}
                  </p>
                </div>
                <p className={`text-xs ${tone.muted}`}>{gallery.length} approved photographs</p>
              </div>

              <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
                {gallery.map((photo) => (
                  <figure key={photo.id} className="group flex flex-col">
                    <div className="aspect-[4/3] overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                      <SafeImage
                        src={photo.mediaUrl}
                        srcSet={getLocalResponsiveSrcSet(photo.mediaUrl)}
                        sizes="(max-width: 768px) 100vw, 33vw"
                        r2Key={photo.r2Key}
                        alt={photo.title}
                        fallbackLabel={photo.title}
                        schoolLogoUrl={settings.schoolLogoUrl}
                        schoolName={settings.schoolName}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                        width={640}
                        height={478}
                        loading="lazy"
                        decoding="async"
                      />
                    </div>
                    <figcaption className="mt-3">
                      <p className={`text-xs ${tone.muted}`}>{photo.category}</p>
                      <p className={`mt-0.5 text-sm font-semibold ${sec.backgroundTone === 'navy' ? 'text-white' : 'text-slate-900'}`}>
                        {photo.title}
                      </p>
                      <p className={`mt-1 text-xs leading-relaxed ${tone.subtext}`}>{photo.subtitle}</p>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          </section>
        );
      }

      case 'notices': {
        return (
          <section key="notices" id="notices" className={`py-12 ${tone.wrapper}`}>
            <div className="mx-auto max-w-[1200px] px-6">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  {sec.badgeText && (
                    <span
                      className="mb-1 inline-block text-xs font-semibold uppercase tracking-wide text-amber-700"
                      style={sectionAccent ? { color: sectionAccent } : undefined}
                    >
                      {sec.badgeText}
                    </span>
                  )}
                  <h2 className={`font-display text-3xl font-semibold tracking-tight ${tone.heading}`}>
                    {sec.heading || 'School Notices'}
                  </h2>
                  <p className={`mt-1.5 text-sm ${tone.subtext}`}>
                    {sec.subheading || 'Announcements published for families, prospective parents, and staff.'}
                  </p>
                </div>
                <span className={`text-xs ${tone.muted}`}>{notices.length} active notice(s)</span>
              </div>

              <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {notices.map((notice) => (
                  <article key={notice.id} className="rounded-lg border border-slate-200 bg-white p-5 text-[#0F172A]">
                    <p className="text-xs text-slate-500">
                      {notice.category} · {notice.updatedAt}
                    </p>
                    <h3 className="mt-1.5 text-base font-semibold text-[#0F2942]">{notice.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{notice.subtitle}</p>
                  </article>
                ))}
                {notices.length === 0 && (
                  <p className={`text-sm ${tone.muted}`}>No public notices published yet.</p>
                )}
              </div>
            </div>
          </section>
        );
      }

      case 'contact': {
        return (
          <section key="contact" id="contact" className={`py-10 ${tone.wrapper}`}>
            <div className="mx-auto max-w-[1200px] px-6">
              <div className="rounded-xl border border-slate-200 bg-white p-6 text-[#0F172A] shadow-xs">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="font-display text-2xl font-semibold text-[#0F2942]">
                      {sec.heading || 'Campus Contact & Office Hours'}
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">
                      {sec.subheading || 'Visit the admissions office or reach us by phone and email.'}
                    </p>
                  </div>
                </div>
                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3 text-sm text-slate-700">
                  <p className="flex items-start gap-2.5 rounded-lg bg-slate-50 p-3.5 border border-slate-100">
                    <MapPin className="mt-0.5 h-4 w-4 text-[#0F2942] shrink-0" />
                    <span>{settings.schoolAddress || 'Sector 14 Institutional Area, Main Campus Road'}</span>
                  </p>
                  <p className="flex items-start gap-2.5 rounded-lg bg-slate-50 p-3.5 border border-slate-100">
                    <Phone className="mt-0.5 h-4 w-4 text-[#0F2942] shrink-0" />
                    <span>{settings.schoolPhone || '+91 98201 00440 (Mon–Sat, 8:00 AM – 3:30 PM)'}</span>
                  </p>
                  <p className="flex items-start gap-2.5 rounded-lg bg-slate-50 p-3.5 border border-slate-100">
                    <Mail className="mt-0.5 h-4 w-4 text-[#0F2942] shrink-0" />
                    <span>{settings.schoolEmail || 'admissions@successsarthi.edu.in'}</span>
                  </p>
                </div>
              </div>
            </div>
          </section>
        );
      }

      case 'admissions': {
        return (
          <section key="admissions" id="admissions" className={`py-12 ${tone.wrapper}`}>
            <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
              <div className="rounded-lg border border-slate-200 bg-white p-5 sm:p-7 text-[#0F172A]">
                {sec.badgeText && (
                  <span
                    className="mb-1 inline-block text-xs font-semibold uppercase tracking-wide text-amber-700"
                    style={sectionAccent ? { color: sectionAccent } : undefined}
                  >
                    {sec.badgeText}
                  </span>
                )}
                <h2 className="font-display text-2xl font-semibold text-[#0F2942]">
                  {sec.heading || 'Admission Enquiry & Document Upload'}
                </h2>
                <p className="mt-1.5 text-sm text-slate-600">
                  {sec.subheading ||
                    'Submit an enquiry online. Documents are uploaded securely.'}
                </p>

                <form onSubmit={handleSubmit} className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="admission-applicant-name" className="block text-xs font-medium text-slate-700">Student Full Name *</label>
                    <input
                      id="admission-applicant-name"
                      type="text"
                      required
                      value={applicantName}
                      onChange={(e) => setApplicantName(e.target.value)}
                      placeholder="e.g., Anvi Sharma"
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                    />
                  </div>
                  <div>
                    <label htmlFor="admission-target-class" className="block text-xs font-medium text-slate-700">Target Class *</label>
                    <select
                      id="admission-target-class"
                      value={targetClass}
                      onChange={(e) => setTargetClass(e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                    >
                      {gradeOptions.map((cls) => (
                        <option key={cls} value={cls}>
                          {cls}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="admission-guardian-name" className="block text-xs font-medium text-slate-700">Parent / Guardian Name *</label>
                    <input
                      id="admission-guardian-name"
                      type="text"
                      required
                      value={guardianName}
                      onChange={(e) => setGuardianName(e.target.value)}
                      placeholder="e.g., Ramesh Sharma"
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                    />
                  </div>
                  <div>
                    <label htmlFor="admission-phone" className="block text-xs font-medium text-slate-700">Mobile Number *</label>
                    <input
                      id="admission-phone"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98XXXXXXXX"
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="admission-email" className="block text-xs font-medium text-slate-700">Email Address</label>
                    <input
                      id="admission-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="parent@example.in"
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="admission-notes" className="block text-xs font-medium text-slate-700">Notes or Transport Request</label>
                    <textarea
                      id="admission-notes"
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Previous school, sibling details, or preferred campus tour day..."
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <UnifiedFileUploader
                      folder="admissions"
                      schoolId={settings.schoolId}
                      allowUnauthenticated
                      enableCrop={false}
                      accept=".pdf,.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp,application/pdf"
                      maxSizeMb={5}
                      allowCamera
                      schoolLogoUrl={settings.schoolLogoUrl}
                      schoolName={settings.schoolName}
                      label="Birth Certificate / Previous Report Card (Optional)"
                      hint="PDF, JPG, PNG, or WebP up to 5 MB"
                      value={uploadedDoc}
                      onUploaded={(asset) => {
                        const single = Array.isArray(asset) ? asset[0] : asset;
                        setUploadedDoc(single ?? null);
                      }}
                      onRemove={() => setUploadedDoc(null)}
                    />
                  </div>

                  {feedback && (
                    <div
                      role={feedback.ok ? 'status' : 'alert'}
                      aria-live="polite"
                      className={`sm:col-span-2 flex items-start gap-2 rounded-md border px-4 py-3 text-sm ${
                        feedback.ok
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          : 'border-rose-200 bg-rose-50 text-rose-900'
                      }`}
                    >
                      {feedback.ok && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
                      <span>{feedback.text}</span>
                    </div>
                  )}

                  <div className="sm:col-span-2 flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                    <span className="text-xs text-slate-500">
                      Online Enquiry Desk
                    </span>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="min-h-[44px] rounded-md bg-[#0F2942] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
                    >
                      {submitting ? 'Submitting…' : sec.primaryCtaLabel || 'Submit Enquiry'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </section>
        );
      }

      default:
        return null;
    }
  };

  return (
    <div id="top" className="min-h-screen bg-[#F8F9FA] text-[#0F172A]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-md focus:bg-[#0F2942] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-2 px-4 py-3.5 sm:gap-4 sm:px-6 sm:py-4">
          <a
            href="#top"
            className="min-w-0 flex items-center gap-2 font-display text-base sm:text-xl font-semibold tracking-tight text-[#0F2942]"
          >
            <SchoolLogoMark logoUrl={settings.schoolLogoUrl} schoolName={settings.schoolName} size="md" />
            <span className="truncate">{settings.schoolName}</span>
          </a>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            {sectionMap.get('catalog')?.enabled !== false && (
              <a href="#catalog" className="hover:text-[#0F2942] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
                Catalog
              </a>
            )}
            {sectionMap.get('gallery')?.enabled !== false && (
              <a href="#gallery" className="hover:text-[#0F2942] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
                Gallery
              </a>
            )}
            {sectionMap.get('notices')?.enabled !== false && (
              <a href="#notices" className="hover:text-[#0F2942] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
                Notices
              </a>
            )}
            {sectionMap.get('admissions')?.enabled !== false && (
              <a href="#admissions" className="hover:text-[#0F2942] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
                Admissions
              </a>
            )}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {!hydrated && (
              <SchoolLogoLoader
                logoUrl={settings.schoolLogoUrl}
                schoolName={settings.schoolName}
                size="sm"
                inline
              />
            )}
            <button
              type="button"
              onClick={onOpenPortal}
              className="min-h-[40px] sm:min-h-[36px] rounded-md bg-[#0F2942] px-3 sm:px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1A3D5C] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Portal
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-controls="public-mobile-nav"
              aria-label="Toggle navigation menu"
              className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 md:hidden cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            id="public-mobile-nav"
            aria-label="Mobile navigation"
            className="border-t border-slate-200 bg-white px-4 py-3 sm:px-6 md:hidden"
          >
            <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              {sectionMap.get('catalog')?.enabled !== false && (
                <a
                  href="#catalog"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center rounded-md px-3 py-2.5 hover:bg-slate-100 hover:text-[#0F2942]"
                >
                  Catalog
                </a>
              )}
              {sectionMap.get('gallery')?.enabled !== false && (
                <a
                  href="#gallery"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center rounded-md px-3 py-2.5 hover:bg-slate-100 hover:text-[#0F2942]"
                >
                  Gallery
                </a>
              )}
              {sectionMap.get('notices')?.enabled !== false && (
                <a
                  href="#notices"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center rounded-md px-3 py-2.5 hover:bg-slate-100 hover:text-[#0F2942]"
                >
                  Notices
                </a>
              )}
              {sectionMap.get('admissions')?.enabled !== false && (
                <a
                  href="#admissions"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center rounded-md px-3 py-2.5 hover:bg-slate-100 hover:text-[#0F2942]"
                >
                  Admissions
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenPortal();
                }}
                className="mt-1 min-h-[44px] rounded-md bg-[#0F2942] px-3 py-2.5 text-left text-xs font-semibold text-white hover:bg-[#1A3D5C] cursor-pointer"
              >
                Open Portal
              </button>
            </div>
          </nav>
        )}
      </header>

      <main id="main-content">
        {!hydrated && (
          <div className="mx-auto max-w-[1200px] px-6 pt-4">
            <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
              <SchoolLogoLoader
                logoUrl={settings.schoolLogoUrl}
                schoolName={settings.schoolName}
                size="sm"
                inline
                label={`Syncing latest ${settings.schoolName} campus updates…`}
              />
            </div>
          </div>
        )}

        {pendingNotice && (
          <div className="mx-auto max-w-[1200px] px-6 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-5 py-3.5 text-xs text-amber-950">
              <div>
                <p className="font-semibold">
                  {pendingNotice.status === 'suspended'
                    ? 'Account Access Suspended'
                    : 'Signed In — Waiting for Role Assignment'}
                </p>
                <p className="mt-0.5 text-amber-900">
                  {pendingNotice.status === 'suspended' ? (
                    <>Your account ({pendingNotice.email}) is currently suspended. Please contact the school Owner/Admin.</>
                  ) : (
                    <>
                      Welcome, <strong>{pendingNotice.email}</strong>. The school Owner/Admin has been notified and will assign your role
                      (<strong>Owner</strong>, <strong>Executive</strong>, <strong>Staff</strong>, <strong>Teacher</strong>, or <strong>Parent</strong>).
                      You can browse the school home page in the meantime.
                    </>
                  )}
                </p>
              </div>
              {onSignOutPending && (
                <button
                  type="button"
                  onClick={onSignOutPending}
                  className="rounded-md border border-amber-400 bg-white px-3 py-1.5 font-medium text-amber-950 hover:bg-amber-100 cursor-pointer shrink-0"
                >
                  Sign Out
                </button>
              )}
            </div>
          </div>
        )}

        {mainSections.map((sec) => renderSection(sec))}
      </main>

      {footerSection?.enabled !== false && (
        <footer className="border-t border-slate-200 bg-white">
          <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-6 px-6 py-8 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <SchoolLogoMark logoUrl={settings.schoolLogoUrl} schoolName={settings.schoolName} size="md" />
              <div>
                <p className="font-display text-lg font-semibold text-[#0F2942]">
                  {footerSection?.heading || settings.schoolName}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {(() => {
                    const hasLegacyVendor = (text?: string | null) =>
                      Boolean(text && /cloudflare|cloudfare|firebase|amplify|vercel/i.test(text));
                    if (websiteConfig.footerText && !hasLegacyVendor(websiteConfig.footerText)) {
                      return websiteConfig.footerText;
                    }
                    if (footerSection?.subheading && !hasLegacyVendor(footerSection.subheading)) {
                      return footerSection.subheading;
                    }
                    return `Official School Portal · ${settings.schoolName}`;
                  })()}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={onOpenPortal}
                className="text-xs font-medium text-[#0F2942] underline underline-offset-4 cursor-pointer"
              >
                {footerSection?.secondaryCtaLabel || 'Staff & Parent Portal'}
              </button>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
};
