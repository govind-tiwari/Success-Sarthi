'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cloud, Database, Download, HardDrive, Hash, Loader2, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { DB_PROVIDERS } from '../../lib/db/provider';
import { SchoolLogoMark } from '../ui/SchoolLogoLoader';
import { UnifiedFileUploader } from '../ui/UnifiedFileUploader';
import {
  areSectionsEnabled,
  formatClassLabel,
  formatCoachingId,
  formatStudentId,
} from '../../lib/erpHelpers';
import type { DbProviderId, SchoolSettings, StudentRecord } from '../../types/erp';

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
  onUpdateSettings,
  onSaveSettings,
  onExportBackup,
  onResetDemoData,
}) => {
  const [infra, setInfra] = useState<InfraStatus | null>(null);
  const [savedNotice, setSavedNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    fetch('/api/infra/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setInfra(data as InfraStatus);
      })
      .catch(() => {});
  }, []);

  const sectionsEnabled = areSectionsEnabled(settings);
  const previewStudentId = formatStudentId(settings, settings.studentIdNextSeq);
  const previewCoachingId = formatCoachingId(settings, settings.coachingIdNextSeq ?? 1);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setSavedNotice(null);
    try {
      await onSaveSettings(settings);
      setSavedNotice({ tone: 'ok', text: `Settings saved to ${backendDisplayName}.` });
    } catch (err) {
      setSavedNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Unable to save settings.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h2 className="font-display text-2xl font-semibold text-[#0F2942]">
          Owner Control Center — School Branding, ID Sequence, DB & R2
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Full Owner access to change school name, logo, website contact/tagline, topper banner, Student ID numbering, database provider, and storage.
        </p>
      </div>

      {/* School Website Branding & Topper Banner */}
      <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-600" />
            <h3 className="text-sm font-semibold text-[#0F2942]">School Identity, Website Content & Topper Banner</h3>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.showTopperBanner !== false}
                onChange={(e) => onUpdateSettings({ ...settings, showTopperBanner: e.target.checked })}
              />
              Show Topper Banner on Public Website
            </label>
            <label
              className="inline-flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-xs font-semibold text-emerald-900 cursor-pointer"
              title="Turn off if this school only has Classes (no A/B/C sections)."
            >
              <input
                type="checkbox"
                checked={sectionsEnabled}
                onChange={(e) => onUpdateSettings({ ...settings, sectionsEnabled: e.target.checked })}
              />
              Use Sections (A, B, C...)
            </label>
            <label className="inline-flex items-center gap-2 rounded-md border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-xs font-semibold text-indigo-900 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(settings.hasCoaching)}
                onChange={(e) => onUpdateSettings({ ...settings, hasCoaching: e.target.checked })}
              />
              Have Coaching Also?
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700">School Name (Global)</label>
            <input
              type="text"
              value={settings.schoolName}
              onChange={(e) => onUpdateSettings({ ...settings, schoolName: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">Academic Session</label>
            <input
              type="text"
              value={settings.academicSession || '2026–27'}
              onChange={(e) => onUpdateSettings({ ...settings, academicSession: e.target.value })}
              placeholder="2026–27"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">Hero Badge Text</label>
            <input
              type="text"
              value={settings.heroBadgeText || ''}
              onChange={(e) => onUpdateSettings({ ...settings, heroBadgeText: e.target.value })}
              placeholder="Admissions 2027–28 · K–12 Day Campus"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-medium text-slate-700">School Tagline / Hero Description</label>
            <textarea
              rows={2}
              value={settings.schoolTagline || ''}
              onChange={(e) => onUpdateSettings({ ...settings, schoolTagline: e.target.value })}
              placeholder="Short description shown under the headline on Web and Android..."
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">Featured School Topper (Optional Override)</label>
            <select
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
            <label className="block font-medium text-slate-700">Campus Address</label>
            <input
              type="text"
              value={settings.schoolAddress || ''}
              onChange={(e) => onUpdateSettings({ ...settings, schoolAddress: e.target.value })}
              placeholder="Sector 14 Institutional Area..."
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">Contact Phone</label>
            <input
              type="text"
              value={settings.schoolPhone || ''}
              onChange={(e) => onUpdateSettings({ ...settings, schoolPhone: e.target.value })}
              placeholder="+91 98201 00440"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">Contact Email</label>
            <input
              type="email"
              value={settings.schoolEmail || ''}
              onChange={(e) => onUpdateSettings({ ...settings, schoolEmail: e.target.value })}
              placeholder="admissions@school.edu.in"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">Library Stat Label</label>
            <input
              type="text"
              value={settings.libraryCountDisplay || '6,400+'}
              onChange={(e) => onUpdateSettings({ ...settings, libraryCountDisplay: e.target.value })}
              placeholder="6,400+"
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
                    onClick={() => onUpdateSettings({ ...settings, schoolLogoUrl: undefined })}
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
              folder="banners"
              schoolId={settings.schoolId}
              cropPreset="logo"
              allowCamera
              schoolLogoUrl={settings.schoolLogoUrl}
              schoolName={settings.schoolName}
              label="Upload or Capture School Logo"
              hint="Square 1:1 crop recommended · PNG, JPG, WebP, or SVG"
              value={
                settings.schoolLogoUrl
                  ? {
                      key: 'school-logo',
                      url: settings.schoolLogoUrl,
                      name: `${settings.schoolName} Logo`,
                      contentType: 'image/png',
                      size: 0,
                      mode: 'prototype-local',
                    }
                  : null
              }
              onUploaded={(asset) => {
                const single = Array.isArray(asset) ? asset[0] : asset;
                if (single) {
                  onUpdateSettings({ ...settings, schoolLogoUrl: single.url });
                  setSavedNotice({
                    tone: 'ok',
                    text: 'Logo uploaded. Click "Save Branding & Settings" to persist.',
                  });
                }
              }}
              onRemove={() => {
                onUpdateSettings({ ...settings, schoolLogoUrl: undefined });
              }}
            />
          </div>
        </div>
        {savedNotice && (
          <p className={`text-xs ${savedNotice.tone === 'err' ? 'text-rose-700 font-medium' : 'text-emerald-800'}`}>
            {savedNotice.text}
          </p>
        )}
      </div>

      {/* Database Provider Selector */}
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
                <Database className="h-5 w-5 text-[#0F2942]" />
                {active && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#0F2942]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Selected
                  </span>
                )}
              </div>
              <h3 className="mt-3 text-base font-semibold text-slate-900">{p.name}</h3>
              <p className="mt-1 text-xs font-mono text-slate-500">{p.hostingTarget}</p>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-600">{p.description}</p>
            </button>
          );
        })}
      </div>

      {/* Student ID Sequence Editor */}
      <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Hash className="h-4 w-4 text-[#0F2942]" />
            <h3 className="text-sm font-semibold text-[#0F2942]">
              {settings.hasCoaching ? 'School Student ID Numbering Sequence' : 'Student ID Numbering Sequence'}
            </h3>
          </div>
          <span className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1 font-mono text-xs text-[#0F2942]">
            Next School ID: <strong>{previewStudentId}</strong>
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">Prefix / Words</label>
            <input
              type="text"
              value={settings.studentIdPrefix}
              onChange={(e) => onUpdateSettings({ ...settings, studentIdPrefix: e.target.value })}
              placeholder="SS-2026-"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Next Sequence Number</label>
            <input
              type="number"
              min={1}
              value={settings.studentIdNextSeq}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  studentIdNextSeq: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                })
              }
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Zero-Padding Digits</label>
            <input
              type="number"
              min={0}
              max={8}
              value={settings.studentIdPadding}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  studentIdPadding: Math.min(8, Math.max(0, Math.floor(Number(e.target.value) || 0))),
                })
              }
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Optional Suffix</label>
            <input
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
                <Hash className="h-4 w-4 text-indigo-700" />
                <h3 className="text-sm font-semibold text-indigo-950">Coaching Student ID Numbering Sequence</h3>
              </div>
              <span className="rounded-md border border-indigo-200 bg-indigo-50 px-3 py-1 font-mono text-xs text-indigo-950">
                Next Coaching ID: <strong>{previewCoachingId}</strong>
              </span>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <div>
                <label className="block text-xs font-medium text-slate-700">Coaching Prefix</label>
                <input
                  type="text"
                  value={settings.coachingIdPrefix ?? 'SC-2026-'}
                  onChange={(e) => onUpdateSettings({ ...settings, coachingIdPrefix: e.target.value })}
                  placeholder="SC-2026-"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Starting / Next Number</label>
                <input
                  type="number"
                  min={1}
                  value={settings.coachingIdNextSeq ?? 1}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      coachingIdNextSeq: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                    })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Zero-Padding Digits</label>
                <input
                  type="number"
                  min={0}
                  max={8}
                  value={settings.coachingIdPadding ?? 3}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      coachingIdPadding: Math.min(8, Math.max(0, Math.floor(Number(e.target.value) || 0))),
                    })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Optional Suffix</label>
                <input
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

      {/* Cloudflare R2 & School Settings */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-[#0F2942]" />
            <h3 className="text-sm font-semibold text-[#0F2942]">Cloudflare R2 & Campus Defaults</h3>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Tenant School ID</label>
              <input
                type="text"
                value={settings.schoolId}
                onChange={(e) => onUpdateSettings({ ...settings, schoolId: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">R2 Bucket Name</label>
              <input
                type="text"
                value={settings.r2BucketName}
                onChange={(e) => onUpdateSettings({ ...settings, r2BucketName: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">R2 Public Domain / CDN URL</label>
              <input
                type="text"
                value={settings.r2PublicBaseUrl}
                onChange={(e) => onUpdateSettings({ ...settings, r2PublicBaseUrl: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Attendance Cut-Off Time</label>
              <input
                type="time"
                value={settings.cutoffTime}
                onChange={(e) => onUpdateSettings({ ...settings, cutoffTime: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">School GSTIN (Optional)</label>
              <input
                type="text"
                value={settings.schoolGstin}
                onChange={(e) => onUpdateSettings({ ...settings, schoolGstin: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <span className="text-xs text-slate-500">Active DB: {backendDisplayName}</span>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {saving ? 'Saving...' : 'Save All Settings'}
            </button>
          </div>
          {savedNotice && (
            <p className={`text-xs ${savedNotice.tone === 'err' ? 'text-rose-700 font-medium' : 'text-emerald-800'}`}>
              {savedNotice.text}
            </p>
          )}
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-3 text-xs">
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 text-[#0F2942]" />
              <h3 className="text-sm font-semibold text-[#0F2942]">Data Backup & Readiness</h3>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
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
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset Demo Data
                  </button>
                )
              )}
            </div>
            <div className="divide-y divide-slate-100 pt-2">
              <div className="flex justify-between py-2">
                <span className="text-slate-600">AWS Amplify Spec</span>
                <span className="font-mono text-slate-900">amplify.yml + amplify/</span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-600">Supabase Schema</span>
                <span className="font-mono text-slate-900">migrations/0001 + 0002</span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-600">Cloudflare R2 Presign</span>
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
        </div>
      </div>
    </div>
  );
};
