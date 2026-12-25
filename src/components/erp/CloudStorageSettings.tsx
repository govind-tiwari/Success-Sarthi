'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cloud, Database, Download, HardDrive, Hash, RotateCcw } from 'lucide-react';
import { DB_PROVIDERS } from '../../lib/db/provider';
import { formatStudentId } from '../../lib/erpHelpers';
import type { DbProviderId, SchoolSettings } from '../../types/erp';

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
  backendDisplayName: string;
  canResetLocalDemo: boolean;
  onUpdateSettings: (next: SchoolSettings) => void;
  onSaveSettings: (next: SchoolSettings) => Promise<void>;
  onExportBackup: () => void;
  onResetDemoData?: () => Promise<void>;
}

export const CloudStorageSettings: React.FC<Props> = ({
  settings,
  backendDisplayName,
  canResetLocalDemo,
  onUpdateSettings,
  onSaveSettings,
  onExportBackup,
  onResetDemoData,
}) => {
  const [infra, setInfra] = useState<InfraStatus | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    fetch('/api/infra/status')
      .then((r) => r.json())
      .then(setInfra)
      .catch(() => {});
  }, []);

  const previewStudentId = formatStudentId(settings, settings.studentIdNextSeq);

  const handleSave = async () => {
    setSavedNotice(null);
    try {
      await onSaveSettings(settings);
      setSavedNotice(`Settings saved to ${backendDisplayName}.`);
    } catch (err) {
      setSavedNotice(err instanceof Error ? err.message : 'Unable to save settings.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h2 className="font-display text-2xl font-semibold text-[#0F2942]">
          Database Freedom, Student ID Sequence & Cloudflare R2
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Configure Student ID numbering rules, choose database target, back up data, and route media assets to Cloudflare R2.
        </p>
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
      <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Hash className="h-4 w-4 text-[#0F2942]" />
            <h3 className="text-sm font-semibold text-[#0F2942]">Student ID Numbering Sequence</h3>
          </div>
          <span className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1 font-mono text-xs text-[#0F2942]">
            Next Admission ID: <strong>{previewStudentId}</strong>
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
          Every new student enrolment, admission conversion, and CSV import row without an explicit ID will automatically use this pattern and increment the counter.
        </p>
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
              <label className="block text-xs font-medium text-slate-700">School Name</label>
              <input
                type="text"
                value={settings.schoolName}
                onChange={(e) => onUpdateSettings({ ...settings, schoolName: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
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
            <div>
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
              onClick={handleSave}
              className="rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
            >
              Save All Settings
            </button>
          </div>
          {savedNotice && <p className="text-xs text-emerald-800">{savedNotice}</p>}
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
                        setSavedNotice('Local demo data restored to initial seed.');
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
                <span className={infra?.storage.configured ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                  {infra?.storage.configured ? 'Credentials Active' : 'Awaiting Env Vars'}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-600">Razorpay Webhook Secret</span>
                <span className={infra?.payments.razorpayConfigured ? 'text-emerald-700 font-medium' : 'text-slate-600'}>
                  {infra?.payments.razorpayConfigured ? 'Configured' : 'Prototype Verify Mode'}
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
