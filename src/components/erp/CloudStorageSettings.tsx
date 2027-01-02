'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cloud, Database, Download, HardDrive, Hash, Loader2, Plus, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { DB_PROVIDERS } from '../../lib/db/provider';
import { getFirebaseAuthHeaders } from '../../lib/backend/providers/firebase/auth';
import { SchoolLogoMark } from '../ui/SchoolLogoLoader';
import { AdminFeedbackBanner, AdminPageHeader } from '../ui/AdminPrimitives';
import { SquashToggle } from '../ui/motion';
import { UnifiedFileUploader } from '../ui/UnifiedFileUploader';
import {
  areSectionsEnabled,
  formatClassLabel,
  formatCoachingId,
  formatStudentId,
} from '../../lib/erpHelpers';
import type { DbProviderId, SchoolSettings, StudentRecord } from '../../types/erp';
import { parseOptionalNumber, PhoneInput, PremiumNumberInput, validateNumericDraft } from '@/components/ui/FormControls';
import {
  MAX_INLINE_LOGO_BYTES,
  acceptForFolder,
  assetMetadataFromUrl,
  inlineLogoDataUrlFits,
} from '../../lib/storage/imageUpload';

interface InfraStatus {
  schoolId: string;
  activeDbProvider: string;
  storage: { provider: string; configured: boolean; bucket: string; publicBaseUrl: string };
  payments: { razorpayConfigured: boolean; cashfreeConfigured: boolean };
  whatsappConfigured: boolean;
  geminiStudioConfigured: boolean;
}

interface Props {
  settings: SchoolSettings;
  students?: StudentRecord[];
  backendDisplayName: string;
  canResetLocalDemo: boolean;
  canViewPlatformInfra?: boolean;
  onUpdateSettings: (next: SchoolSettings) => void;
  onSaveSettings: (next: SchoolSettings) => Promise<void>;
  onExportBackup: () => void;
  onResetDemoData?: () => Promise<void>;
}

export const CloudStorageSettings: React.FC<Props> = ({
  settings,
  students = [],
  backendDisplayName,
  canResetLocalDemo,
  canViewPlatformInfra = false,
  onUpdateSettings,
  onSaveSettings,
  onExportBackup,
  onResetDemoData,
}) => {
  const [infra, setInfra] = useState<InfraStatus | null>(null);
  const [savedNotice, setSavedNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [numericDrafts, setNumericDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!canViewPlatformInfra) {
      setInfra(null);
      return;
    }
    let active = true;
    void getFirebaseAuthHeaders()
      .then((headers) => fetch('/api/infra/status', { headers, cache: 'no-store' }))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setInfra(data as InfraStatus);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [canViewPlatformInfra]);

  const sectionsEnabled = areSectionsEnabled(settings);
  const previewStudentId = formatStudentId(settings, settings.studentIdNextSeq);
  const previewCoachingId = formatCoachingId(settings, settings.coachingIdNextSeq ?? 1);

  const handleSave = async () => {
    if (saving) return;
    const numericRules: Record<string, { min: number; max?: number; label: string }> = {
      studentIdNextSeq: { min: 1, label: 'Student ID next sequence' },
      studentIdPadding: { min: 0, max: 8, label: 'Student ID padding' },
      coachingIdNextSeq: { min: 1, label: 'Coaching ID next sequence' },
      coachingIdPadding: { min: 0, max: 8, label: 'Coaching ID padding' },
    };
    for (const [key, draft] of Object.entries(numericDrafts)) {
      const rule = numericRules[key];
      if (rule && validateNumericDraft(draft, { required: true, min: rule.min, max: rule.max, allowDecimal: false })) {
        setSavedNotice({ tone: 'err', text: `${rule.label} is required and must be a whole number${rule.max === undefined ? ` of at least ${rule.min}` : ` between ${rule.min} and ${rule.max}`}.` });
        return;
      }
    }
    setSaving(true);
    setSavedNotice(null);
    try {
      const cleanedPhones = (
        Array.isArray(settings.schoolPhones) && settings.schoolPhones.length > 0
          ? settings.schoolPhones
          : settings.schoolPhone
            ? [settings.schoolPhone]
            : []
      )
        .map((p) => p.trim())
        .filter(Boolean);
      await onSaveSettings({
        ...settings,
        schoolPhone: cleanedPhones[0] ?? '',
        schoolPhones: cleanedPhones,
      });
      setSavedNotice({ tone: 'ok', text: `Settings saved to ${backendDisplayName}.` });
    } catch (err) {
      setSavedNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Unable to save settings.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={Cloud}
        title="School Settings & Storage"
        subtitle="Manage school name, crest logo, website contact details, topper banner, Student ID numbering, campus defaults, and data backups."
      />

      {/* School Website Branding & Topper Banner */}
      <div className="rounded-xl border border-slate-200/90 bg-white p-6 shadow-[var(--admin-shadow-card)] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-600" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#0F2942]">School Identity, Website Content &amp; Topper Banner</h3>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5">
              <SquashToggle
                size="sm"
                checked={settings.showTopperBanner !== false}
                onChange={(checked) => onUpdateSettings({ ...settings, showTopperBanner: checked })}
                label={<span className="text-xs font-medium text-slate-700">Show Topper Banner</span>}
                trackOnClassName="bg-[#0F2942]"
              />
            </div>
            <div
              className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5"
              title="Turn off if this school only has Classes (no A/B/C sections)."
            >
              <SquashToggle
                size="sm"
                checked={sectionsEnabled}
                onChange={(checked) => onUpdateSettings({ ...settings, sectionsEnabled: checked })}
                label={<span className="text-xs font-semibold text-emerald-900">Use Sections (A, B, C...)</span>}
                trackOnClassName="bg-emerald-700"
              />
            </div>
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-1.5">
              <SquashToggle
                size="sm"
                checked={Boolean(settings.hasCoaching)}
                onChange={(checked) => onUpdateSettings({ ...settings, hasCoaching: checked })}
                label={<span className="text-xs font-semibold text-indigo-900">Have Coaching Also?</span>}
                trackOnClassName="bg-indigo-700"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs">
          <div>
            <label htmlFor="settings-school-name" className="block font-medium text-slate-700">School Name (Global)</label>
            <input
              id="settings-school-name"
              type="text"
              value={settings.schoolName}
              onChange={(e) => onUpdateSettings({ ...settings, schoolName: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label htmlFor="settings-academic-session" className="block font-medium text-slate-700">Academic Session</label>
            <input
              id="settings-academic-session"
              type="text"
              value={settings.academicSession || '2026–27'}
              onChange={(e) => onUpdateSettings({ ...settings, academicSession: e.target.value })}
              placeholder="2026–27"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label htmlFor="settings-hero-badge" className="block font-medium text-slate-700">Hero Badge Text</label>
            <input
              id="settings-hero-badge"
              type="text"
              value={settings.heroBadgeText || ''}
              onChange={(e) => onUpdateSettings({ ...settings, heroBadgeText: e.target.value })}
              placeholder="Admissions 2027–28 · K–12 Day Campus"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="settings-tagline" className="block font-medium text-slate-700">School Tagline / Hero Description</label>
            <textarea
              id="settings-tagline"
              rows={2}
              value={settings.schoolTagline || ''}
              onChange={(e) => onUpdateSettings({ ...settings, schoolTagline: e.target.value })}
              placeholder="Short description shown under the headline on Web and Android..."
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label htmlFor="settings-featured-topper" className="block font-medium text-slate-700">Featured School Topper (Optional Override)</label>
            <select
              id="settings-featured-topper"
              value={settings.featuredTopperStudentId || ''}
              onChange={(e) => onUpdateSettings({ ...settings, featuredTopperStudentId: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2"
            >
              <option value="">Auto-select highest % topper</option>
              {students.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name} ({formatClassLabel(st.className, st.section, sectionsEnabled)}) {st.parentalConsent ? '✓ Consent' : '• Private'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="settings-address" className="block font-medium text-slate-700">Campus Address</label>
            <input
              id="settings-address"
              type="text"
              value={settings.schoolAddress || ''}
              onChange={(e) => onUpdateSettings({ ...settings, schoolAddress: e.target.value })}
              placeholder="Enter campus address"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>
          <div className="sm:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="settings-phone-0" className="block font-medium text-slate-700">
                Contact Phone Numbers
              </label>
              <button
                type="button"
                onClick={() => {
                  const current =
                    Array.isArray(settings.schoolPhones) && settings.schoolPhones.length > 0
                      ? settings.schoolPhones
                      : [settings.schoolPhone || ''];
                  if (current.length >= 10) return;
                  const next = [...current, ''];
                  onUpdateSettings({
                    ...settings,
                    schoolPhones: next,
                    schoolPhone: next.find((p) => p.trim())?.trim() ?? '',
                  });
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-[#0F2942] hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Phone
              </button>
            </div>
            <div className="mt-1 space-y-2">
              {(() => {
                const phoneList =
                  Array.isArray(settings.schoolPhones) && settings.schoolPhones.length > 0
                    ? settings.schoolPhones
                    : [settings.schoolPhone || ''];
                return phoneList.map((phoneVal, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <PhoneInput
                      id={`settings-phone-${idx}`}
                      aria-label={idx === 0 ? 'Primary phone number' : `Additional phone ${idx + 1}`}
                      value={phoneVal}
                      onChange={(e) => {
                        const next = [...phoneList];
                        next[idx] = e.target.value;
                        onUpdateSettings({
                          ...settings,
                          schoolPhones: next,
                          schoolPhone: next.find((p) => p.trim())?.trim() ?? '',
                        });
                      }}
                      placeholder="98765 43210"
                      className="w-full rounded-md border border-slate-300 px-3 py-2"
                    />
                    {phoneList.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove phone number ${idx + 1}`}
                        onClick={() => {
                          const next = phoneList.filter((_, i) => i !== idx);
                          onUpdateSettings({
                            ...settings,
                            schoolPhones: next,
                            schoolPhone: next.find((p) => p.trim())?.trim() ?? '',
                          });
                        }}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ));
              })()}
            </div>
          </div>
          <div>
            <label htmlFor="settings-email" className="block font-medium text-slate-700">Contact Email</label>
            <input
              id="settings-email"
              type="email"
              value={settings.schoolEmail || ''}
              onChange={(e) => onUpdateSettings({ ...settings, schoolEmail: e.target.value })}
              placeholder="admissions@school.edu.in"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label htmlFor="settings-library-count" className="block font-medium text-slate-700">Library Stat Label</label>
            <input
              id="settings-library-count"
              type="text"
              value={settings.libraryCountDisplay || ''}
              onChange={(e) => onUpdateSettings({ ...settings, libraryCountDisplay: e.target.value })}
              placeholder="e.g. 5,000+"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono"
            />
          </div>
          <div className="sm:col-span-3 flex flex-col gap-3 pt-1 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-3">
                <SchoolLogoMark
                  logoUrl={settings.schoolLogoUrl}
                  schoolName={settings.schoolName}
                  size="lg"
                />
                <div>
                  <p className="font-medium text-slate-800">School Logo / Crest</p>
                  <p className="text-[11px] text-slate-500">
                    Shown across Public Website, Student Portal, and loading indicators.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {settings.schoolLogoUrl && (
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, schoolLogoUrl: '', schoolLogoKey: '', schoolLogoContentType: undefined, schoolLogoSize: undefined, schoolLogoWidth: undefined, schoolLogoHeight: undefined })}
                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove Logo
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {saving ? 'Saving...' : 'Save Branding & Settings'}
                </button>
              </div>
            </div>
            <UnifiedFileUploader
              folder="logo"
              schoolId={settings.schoolId}
              cropPreset="logo"
              allowCamera
              accept={acceptForFolder('logo')}
              schoolLogoUrl={settings.schoolLogoUrl}
              schoolName={settings.schoolName}
              label="Upload or Capture School Logo"
              hint="Square 1:1 crop recommended. Logo is stored in object storage; saving publishes it to web and app."
              value={
                settings.schoolLogoUrl || settings.schoolLogoKey
                  ? (() => {
                      const meta = assetMetadataFromUrl(settings.schoolLogoUrl);
                      return {
                        key: settings.schoolLogoKey || meta.key,
                        url: settings.schoolLogoUrl || '',
                        name: meta.name,
                        contentType: settings.schoolLogoContentType || meta.contentType,
                        size: settings.schoolLogoSize ?? meta.size,
                        width: settings.schoolLogoWidth,
                        height: settings.schoolLogoHeight,
                        mode: settings.schoolLogoKey || meta.key ? 'cloudflare-r2' : 'inline',
                      };
                    })()
                  : null
              }
              onUploaded={(asset) => {
                const single = Array.isArray(asset) ? asset[0] : asset;
                if (!single) return;
                // Never clear the existing logo on a failed/empty upload:
                // storage failures now throw in the uploader, and an asset
                // without a real key or URL is not a successful logo.
                const hasRealKey = Boolean(single.key && single.key.includes('/logo/'));
                const hasRealUrl = Boolean(single.url && !single.url.startsWith('blob:'));
                if (!hasRealKey && !hasRealUrl) {
                  setSavedNotice({
                    tone: 'err',
                    text: 'Logo was not stored (no storage key returned). Your current logo was kept. Check storage configuration and retry.',
                  });
                  return;
                }
                if (
                  single.url.startsWith('data:') &&
                  !inlineLogoDataUrlFits(single.url)
                ) {
                  setSavedNotice({
                    tone: 'err',
                    text: `Inline logo exceeds the safe limit (about ${Math.floor(MAX_INLINE_LOGO_BYTES / 1024)} KB). Your current logo was kept.`,
                  });
                  return;
                }
                onUpdateSettings({
                  ...settings,
                  schoolLogoUrl: hasRealUrl ? single.url : '',
                  schoolLogoKey: hasRealKey ? single.key : '',
                  schoolLogoContentType: single.contentType,
                  schoolLogoSize: single.size,
                  schoolLogoWidth: single.width,
                  schoolLogoHeight: single.height,
                });
                setSavedNotice({
                  tone: 'ok',
                  text: 'Logo uploaded. Click "Save Branding & Settings" to publish it to web and app.',
                });
              }}
              onRemove={() => {
                onUpdateSettings({
                  ...settings,
                  schoolLogoUrl: '',
                  schoolLogoKey: '',
                  schoolLogoContentType: undefined,
                  schoolLogoSize: undefined,
                  schoolLogoWidth: undefined,
                  schoolLogoHeight: undefined,
                });
              }}
            />
          </div>
        </div>
        {savedNotice && (
          <p
            role={savedNotice.tone === 'err' ? 'alert' : 'status'}
            aria-live="polite"
            className={`text-xs ${savedNotice.tone === 'err' ? 'text-rose-700 font-medium' : 'text-emerald-800'}`}
          >
            {savedNotice.text}
          </p>
        )}
      </div>

      {/* Student ID Sequence Editor */}
      <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Hash className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#0F2942]">
              {settings.hasCoaching ? 'School Student ID Numbering Sequence' : 'Student ID Numbering Sequence'}
            </h3>
          </div>
          <span className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1 font-mono text-xs text-[#0F2942]">
            Next School ID: <strong>{previewStudentId}</strong>
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="id-seq-prefix" className="block text-xs font-medium text-slate-700">Prefix / Words</label>
            <input
              id="id-seq-prefix"
              type="text"
              value={settings.studentIdPrefix}
              onChange={(e) => onUpdateSettings({ ...settings, studentIdPrefix: e.target.value })}
              placeholder="SS-2026-"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="id-seq-next" className="block text-xs font-medium text-slate-700">Next Sequence Number</label>
            <PremiumNumberInput
              id="id-seq-next"
              required
              allowDecimal={false}
              min={1}
              value={settings.studentIdNextSeq}
              onChange={(e) => {
                  const draft = e.target.value;
                  setNumericDrafts((prev) => ({ ...prev, studentIdNextSeq: draft }));
                  const parsed = parseOptionalNumber(draft);
                  if (parsed !== null && Number.isInteger(parsed) && parsed >= 1) {
                    onUpdateSettings({ ...settings, studentIdNextSeq: parsed });
                  }
                }}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="id-seq-padding" className="block text-xs font-medium text-slate-700">Zero-Padding Digits</label>
            <PremiumNumberInput
              id="id-seq-padding"
              min={0}
              max={8}
              value={settings.studentIdPadding}
              onChange={(e) => {
                  const draft = e.target.value;
                  setNumericDrafts((prev) => ({ ...prev, studentIdPadding: draft }));
                  const parsed = parseOptionalNumber(draft);
                  if (parsed !== null && Number.isInteger(parsed) && parsed >= 0 && parsed <= 8) {
                    onUpdateSettings({ ...settings, studentIdPadding: parsed });
                  }
                }}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="id-seq-suffix" className="block text-xs font-medium text-slate-700">Optional Suffix</label>
            <input
              id="id-seq-suffix"
              type="text"
              value={settings.studentIdSuffix}
              onChange={(e) => onUpdateSettings({ ...settings, studentIdSuffix: e.target.value })}
              placeholder="-A"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>
        </div>
        <p className="text-xs text-slate-500">
          Every new student enrolment, admission conversion, and CSV import row without an explicit ID will automatically use this pattern and increment the counter. You can also enter a custom Student ID during registration.
        </p>

        {settings.hasCoaching && (
          <div className="border-t border-indigo-100 pt-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Hash className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-indigo-950">Coaching Student ID Numbering Sequence</h3>
              </div>
              <span className="rounded-md border border-indigo-200 bg-indigo-50 px-3 py-1 font-mono text-xs text-indigo-950">
                Next Coaching ID: <strong>{previewCoachingId}</strong>
              </span>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="coaching-seq-prefix" className="block text-xs font-medium text-slate-700">Coaching Prefix</label>
                <input
                  id="coaching-seq-prefix"
                  type="text"
                  value={settings.coachingIdPrefix ?? 'SC-2026-'}
                  onChange={(e) => onUpdateSettings({ ...settings, coachingIdPrefix: e.target.value })}
                  placeholder="SC-2026-"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="coaching-seq-next" className="block text-xs font-medium text-slate-700">Starting / Next Number</label>
                <PremiumNumberInput
                  id="coaching-seq-next"
                  required
                  allowDecimal={false}
                  min={1}
                  value={settings.coachingIdNextSeq ?? 1}
                  onChange={(e) => {
                  const draft = e.target.value;
                  setNumericDrafts((prev) => ({ ...prev, coachingIdNextSeq: draft }));
                  const parsed = parseOptionalNumber(draft);
                  if (parsed !== null && Number.isInteger(parsed) && parsed >= 1) {
                    onUpdateSettings({ ...settings, coachingIdNextSeq: parsed });
                  }
                }}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="coaching-seq-padding" className="block text-xs font-medium text-slate-700">Zero-Padding Digits</label>
                <PremiumNumberInput
                  id="coaching-seq-padding"
                  min={0}
                  max={8}
                  value={settings.coachingIdPadding ?? 3}
                  onChange={(e) => {
                  const draft = e.target.value;
                  setNumericDrafts((prev) => ({ ...prev, coachingIdPadding: draft }));
                  const parsed = parseOptionalNumber(draft);
                  if (parsed !== null && Number.isInteger(parsed) && parsed >= 0 && parsed <= 8) {
                    onUpdateSettings({ ...settings, coachingIdPadding: parsed });
                  }
                }}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="coaching-seq-suffix" className="block text-xs font-medium text-slate-700">Optional Suffix</label>
                <input
                  id="coaching-seq-suffix"
                  type="text"
                  value={settings.coachingIdSuffix ?? ''}
                  onChange={(e) => onUpdateSettings({ ...settings, coachingIdSuffix: e.target.value })}
                  placeholder="-C"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>
            <p className="text-xs text-indigo-800/80">
              Students enrolled under &ldquo;Coaching&rdquo; receive IDs from this separate sequence (e.g.,{' '}
              <span className="font-mono font-semibold">{previewCoachingId}</span>) unless a custom ID is entered.
            </p>
          </div>
        )}
      </div>

      {/* Campus Defaults & Data Backup */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#0F2942]">Campus Defaults</h3>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="settings-school-id" className="block text-xs font-medium text-slate-700">
                  Tenant School ID
                </label>
              </div>
              <input
                id="settings-school-id"
                type="text"
                readOnly
                disabled
                value={settings.schoolId}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs disabled:bg-slate-100 disabled:text-slate-500"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Locked. The Tenant School ID is fixed for this school; changing it would fork records into a different tenant. Tenant rename needs a super-admin migration.
              </p>
            </div>
            <div>
              <label htmlFor="settings-cutoff-time" className="block text-xs font-medium text-slate-700">
                Attendance Cut-Off Time
              </label>
              <input
                id="settings-cutoff-time"
                type="time"
                value={settings.cutoffTime}
                onChange={(e) => onUpdateSettings({ ...settings, cutoffTime: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label htmlFor="settings-gstin" className="block text-xs font-medium text-slate-700">
                School GSTIN (Optional)
              </label>
              <input
                id="settings-gstin"
                type="text"
                value={settings.schoolGstin}
                onChange={(e) => onUpdateSettings({ ...settings, schoolGstin: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#173A5C] disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              {saving ? 'Saving...' : 'Save All Settings'}
            </button>
          </div>
          {savedNotice && (
            <AdminFeedbackBanner
              tone={savedNotice.tone}
              message={savedNotice.text}
              onDismiss={() => setSavedNotice(null)}
            />
          )}
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-3 text-xs">
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#0F2942]">Data Backup &amp; Restore</h3>
            </div>
            <p className="text-slate-600">
              Download a full backup of students, staff, fee receipts, attendance, and school notices.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export JSON Backup
              </button>
              {canResetLocalDemo && onResetDemoData && (
                confirmReset ? (
                  <span className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await onResetDemoData();
                        setConfirmReset(false);
                        setSavedNotice({ tone: 'ok', text: 'Local demo data restored to initial seed.' });
                      }}
                      className="rounded-md bg-rose-700 px-3 py-2 font-medium text-white cursor-pointer"
                    >
                      Confirm Reset
                    </button>
                    <button type="button" onClick={() => setConfirmReset(false)} className="text-slate-600 cursor-pointer">
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-800 hover:bg-rose-100 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Reset Demo Data
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Collapsible Technical & System Diagnostics (Super Admin / Platform Infra only) */}
      {canViewPlatformInfra && (
        <details className="rounded-lg border border-slate-200 bg-white px-6 py-4 text-xs">
          <summary className="cursor-pointer font-semibold text-[#0F2942] select-none">
            Technical &amp; System Diagnostics (Advanced)
          </summary>
          <div className="mt-4 space-y-6 border-t border-slate-100 pt-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {DB_PROVIDERS.map((p) => {
                const active = settings.dbProvider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, dbProvider: p.id as DbProviderId })}
                    className={`flex flex-col items-start rounded-lg border p-5 text-left transition-colors cursor-pointer ${
                      active ? 'border-[#0F2942] bg-[#0F2942]/[0.03]' : 'border-slate-200 bg-white hover:border-slate-400'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <Database className="h-5 w-5 text-[#0F2942]" aria-hidden="true" />
                      {active && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#0F2942]">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Selected
                        </span>
                      )}
                    </div>
                    <h4 className="mt-3 text-base font-semibold text-slate-900">{p.name}</h4>
                    <p className="mt-1 text-xs font-mono text-slate-500">{p.hostingTarget}</p>
                    <p className="mt-2.5 text-xs leading-relaxed text-slate-600">{p.description}</p>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="settings-r2-bucket" className="block text-xs font-medium text-slate-700">R2 Bucket Name</label>
                <input
                  id="settings-r2-bucket"
                  type="text"
                  value={settings.r2BucketName}
                  onChange={(e) => onUpdateSettings({ ...settings, r2BucketName: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="settings-r2-url" className="block text-xs font-medium text-slate-700">R2 Public Domain / CDN URL</label>
                <input
                  id="settings-r2-url"
                  type="text"
                  value={settings.r2PublicBaseUrl}
                  onChange={(e) => onUpdateSettings({ ...settings, r2PublicBaseUrl: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div className="divide-y divide-slate-100 rounded-md border border-slate-200 px-4">
              <div className="flex justify-between py-2">
                <span className="text-slate-600">Active Database Adapter</span>
                <span className="font-mono text-slate-900">{backendDisplayName}</span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-600">Cloud Backend Spec</span>
                <span className="font-mono text-slate-900">Managed Cloud Config</span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-600">Supabase Schema</span>
                <span className="font-mono text-slate-900">migrations/0001 + 0002</span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-600">Cloud Storage Presign</span>
                <span className={infra?.storage?.configured ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                  {infra?.storage?.configured ? 'Credentials Active' : 'Awaiting Env Vars'}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-600">Razorpay Webhook Secret</span>
                <span className={infra?.payments?.razorpayConfigured ? 'text-emerald-700 font-medium' : 'text-slate-600'}>
                  {infra?.payments?.razorpayConfigured ? 'Configured' : 'Prototype Verify Mode'}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-600">WhatsApp Business API</span>
                <span className={infra?.whatsappConfigured ? 'text-emerald-700 font-medium' : 'text-slate-600'}>
                  {infra?.whatsappConfigured ? 'Configured' : 'Template Preview Mode'}
                </span>
              </div>
            </div>
          </div>
        </details>
      )}
    </div>
  );
};
