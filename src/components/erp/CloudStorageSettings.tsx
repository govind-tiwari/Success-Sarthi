import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cloud, Database, HardDrive } from 'lucide-react';
import { DB_PROVIDERS, persistSchoolSettings } from '../../lib/db/provider';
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
  isAdminSignedIn: boolean;
  onUpdateSettings: (next: SchoolSettings) => void;
}

export const CloudStorageSettings: React.FC<Props> = ({ settings, isAdminSignedIn, onUpdateSettings }) => {
  const [infra, setInfra] = useState<InfraStatus | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/infra/status')
      .then((r) => r.json())
      .then(setInfra)
      .catch(() => {});
  }, []);

  const handleSave = async () => {
    setSavedNotice(null);
    if (isAdminSignedIn) {
      await persistSchoolSettings(settings);
      setSavedNotice('Settings saved to Firebase Firestore and reflected across the active adapter.');
    } else {
      setSavedNotice('Updated locally for preview. Sign in as Admin with Google to persist to Firestore.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h2 className="font-display text-2xl font-semibold text-[#0F2942]">
          Database Freedom, AWS Amplify & Cloudflare R2
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Choose where Success Sarthi keeps its database while routing all images, documents, ID cards, and PDF receipts to Cloudflare R2.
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

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-slate-500">Secrets remain strictly server-side in AWS Amplify env vars.</span>
            <button
              type="button"
              onClick={handleSave}
              className="rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
            >
              Save Configuration
            </button>
          </div>
          {savedNotice && <p className="text-xs text-emerald-800">{savedNotice}</p>}
        </div>

        <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-6 space-y-3 text-xs">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-[#0F2942]" />
            <h3 className="text-sm font-semibold text-[#0F2942]">Production Deployment Readiness</h3>
          </div>
          <div className="divide-y divide-slate-100">
            <div className="flex justify-between py-2">
              <span className="text-slate-600">AWS Amplify Spec</span>
              <span className="font-mono text-slate-900">amplify.yml + amplify/</span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-slate-600">Next.js PWA Blueprint</span>
              <span className="font-mono text-slate-900">nextjs-pwa-blueprint/</span>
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
            <div className="flex justify-between py-2">
              <span className="text-slate-600">Setup Guide</span>
              <span className="font-mono text-slate-900">docs/AWS_AMPLIFY_AND_R2_SETUP.md</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
