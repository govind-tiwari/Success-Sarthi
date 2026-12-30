'use client';

import React, { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type { AppUser } from '../lib/backend';
import {
  Bell,
  BookOpen,
  Cloud,
  Database,
  FileText,
  Globe,
  Layers,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Nfc,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { SchoolLogoLoader, SchoolLogoMark } from './ui/SchoolLogoLoader';
import { NotificationCenter } from './notifications/NotificationCenter';
import { StudentMarksheetCard } from './StudentMarksheetCard';
import { areSectionsEnabled, formatClassLabel } from '../lib/erpHelpers';
import {
  ASSIGNABLE_ROLES,
  ROLE_LABELS,
  canAccessModule,
  getRoleDisplayLabel,
  isOwnerRole,
  isSuperAdminRole,
  normalizeRole,
  type AssignableRole,
  type PortalModuleKey,
} from '../lib/auth/permissions';
import type {
  AcademicItem,
  AdmissionRecord,
  AttendanceEvent,
  AuditEntry,
  CardReaderDevice,
  FeeBill,
  HolidayEvent,
  ImpersonationSessionRecord,
  InventoryItem,
  NoticeRecord,
  PublicContentItem,
  PublicTopper,
  SchoolClass,
  SchoolSettings,
  StaffRecord,
  StudentRecord,
  UserProfileRecord,
  UserRole,
  WebsiteConfig,
} from '../types/erp';

type ModuleKey = PortalModuleKey;

interface Props {
  user: AppUser | null;
  users: UserProfileRecord[];
  authLoading: boolean;
  authError: string | null;
  onClearAuthError: () => void;
  backendDisplayName: string;
  canResetLocalDemo: boolean;
  hydrated?: boolean;
  saveStatus: string | null;
  toppers?: { overall: PublicTopper | null; byClass: PublicTopper[] };
  onSignIn: () => void;
  onSignOut: () => void;
  onTrackModule: (moduleKey: string) => void;
  onBackToWebsite: () => void;
  settings: SchoolSettings;
  onUpdateSettings: (next: SchoolSettings) => void;
  onSaveSettings: (next: SchoolSettings) => Promise<void>;
  onSaveWebsiteDraft?: (draft: WebsiteConfig) => Promise<void>;
  onPublishWebsite?: (config: WebsiteConfig, note?: string) => Promise<void>;
  onRollbackWebsite?: (version: number) => Promise<void>;
  onAllocateStudentId: (enrollmentType?: 'school' | 'coaching') => Promise<string>;
  onExportBackup: () => void;
  onResetDemoData?: () => Promise<void>;
  content: PublicContentItem[];
  onAddContent: (item: PublicContentItem) => void;
  onUpdateContentItem: (item: PublicContentItem) => void;
  onUpdateContent: (next: PublicContentItem[]) => void;
  onDeleteContent: (id: string) => void;
  classes: SchoolClass[];
  onAddClass: (cls: SchoolClass) => void;
  onUpdateClass: (cls: SchoolClass) => void;
  onDeleteClass: (id: string) => void;
  students: StudentRecord[];
  onAddStudents: (records: StudentRecord[]) => void;
  onUpdateStudent: (stu: StudentRecord) => void;
  onDeleteStudent: (id: string) => void;
  onResetStudentPassword?: (stu: StudentRecord) => Promise<void> | void;
  staff: StaffRecord[];
  onAddStaff: (st: StaffRecord) => void;
  onUpdateStaff: (st: StaffRecord) => void;
  onDeleteStaff: (id: string) => void;
  admissions: AdmissionRecord[];
  onAddAdmission: (adm: AdmissionRecord) => void;
  onUpdateAdmission: (adm: AdmissionRecord) => void;
  onDeleteAdmission: (id: string) => void;
  onConvertAdmission: (adm: AdmissionRecord) => Promise<StudentRecord | void>;
  readers: CardReaderDevice[];
  onAddReader: (r: CardReaderDevice) => void;
  onUpdateReader: (r: CardReaderDevice) => void;
  onDeleteReader: (id: string) => void;
  attendanceEvents: AttendanceEvent[];
  onRecordAttendance: (evt: AttendanceEvent) => void;
  onServerAttendanceEvent?: (evt: AttendanceEvent) => void;
  onUpdateAttendance: (evt: AttendanceEvent) => void;
  onDeleteAttendance: (id: string) => void;
  inventory: InventoryItem[];
  onAddInventory: (it: InventoryItem) => void;
  onUpdateInventory: (it: InventoryItem) => void;
  onDeleteInventory: (id: string) => void;
  bills: FeeBill[];
  onCreateBill: (bill: FeeBill, stockChanges: { sku: string; qty: number }[]) => void;
  onMarkBillPaid: (billId: string) => void;
  onReturnBill: (billId: string, reason: string) => void;
  onDeleteBill: (billId: string) => void;
  notices: NoticeRecord[];
  onAddNotice: (notice: NoticeRecord) => void;
  onUpdateNotice: (notice: NoticeRecord) => void;
  onDeleteNotice: (id: string) => void;
  academics: AcademicItem[];
  onAddAcademic: (item: AcademicItem) => void;
  onUpdateAcademic: (item: AcademicItem) => void;
  onDeleteAcademic: (id: string) => void;
  holidays: HolidayEvent[];
  onAddHoliday: (h: HolidayEvent) => void;
  onUpdateHoliday: (h: HolidayEvent) => void;
  onDeleteHoliday: (id: string) => void;
  auditLogs: AuditEntry[];
  onAddAudit: (action: string, entityType: string, entityId: string, reason: string) => void;
  onMarksSubmitted?: (payload: {
    updatedStudents: StudentRecord[];
    createdNotices: NoticeRecord[];
    auditEntry?: AuditEntry;
  }) => void;
  backendKind?: 'local' | 'supabase' | 'aws';
  impersonation?: ImpersonationSessionRecord | null;
  onStartImpersonation?: (
    target: {
      targetUserId: string;
      targetUserType: 'staff' | 'student';
      schoolId: string;
      targetName: string;
      targetRole: string;
    },
    reason: string
  ) => Promise<void>;
  onExitImpersonation?: () => Promise<void>;
  onSwitchSchool?: (schoolId: string) => void;
}

const ModuleLoadingFallback: React.FC<{ label?: string }> = ({ label = 'Loading module…' }) => (
  <div className="flex min-h-[240px] items-center justify-center rounded-lg border border-slate-200 bg-white p-8 text-xs text-slate-600">
    <SchoolLogoLoader size="sm" inline label={label} />
  </div>
);

const DeveloperControlPlane = dynamic(
  () => import('./developer/DeveloperControlPlane').then((m) => m.DeveloperControlPlane),
  { ssr: false, loading: () => <ModuleLoadingFallback label="Loading Developer Control Plane…" /> }
);
const CmsManagerModule = dynamic(
  () => import('./erp/CmsManagerModule').then((m) => m.CmsManagerModule),
  { ssr: false, loading: () => <ModuleLoadingFallback label="Loading Website CMS…" /> }
);
const PeopleClassesModule = dynamic(
  () => import('./erp/PeopleClassesModule').then((m) => m.PeopleClassesModule),
  { ssr: false, loading: () => <ModuleLoadingFallback label="Loading People & Admissions…" /> }
);
const BillingCounterModule = dynamic(
  () => import('./erp/BillingCounterModule').then((m) => m.BillingCounterModule),
  { ssr: false, loading: () => <ModuleLoadingFallback label="Loading Billing Counter…" /> }
);
const NfcAttendanceModule = dynamic(
  () => import('./erp/NfcAttendanceModule').then((m) => m.NfcAttendanceModule),
  { ssr: false, loading: () => <ModuleLoadingFallback label="Loading NFC Attendance…" /> }
);
const OperationsModule = dynamic(
  () => import('./erp/OperationsModule').then((m) => m.OperationsModule),
  { ssr: false, loading: () => <ModuleLoadingFallback label="Loading Operations…" /> }
);
const CloudStorageSettings = dynamic(
  () => import('./erp/CloudStorageSettings').then((m) => m.CloudStorageSettings),
  { ssr: false, loading: () => <ModuleLoadingFallback label="Loading Settings & Storage…" /> }
);
const LayeredSvgStudio = dynamic(
  () => import('./LayeredSvgStudio').then((m) => m.LayeredSvgStudio),
  { ssr: false, loading: () => <ModuleLoadingFallback label="Loading SVG Brand Studio…" /> }
);

function formatUserProviderLabel(provider?: string | null): string {
  const p = (provider || '').trim().toLowerCase();
  if (!p) return 'Account';
  if (p === 'google' || p === 'google.com') return 'Google';
  if (p === 'firebase' || p === 'password' || p === 'email') return 'Email Sign-In';
  if (p === 'local' || p === 'demo') return 'Local';
  return (provider || '').replace(/cloudflare|cloudfare|firebase|amplify|vercel|\buat\b/gi, 'Cloud');
}

const NAV_ITEMS: { key: ModuleKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'super_admin', label: 'Dev Plane', icon: ShieldAlert },
  { key: 'cms', label: 'Website CMS', icon: FileText },
  { key: 'people', label: 'People & Admissions', icon: Users },
  { key: 'attendance', label: 'NFC Attendance', icon: Nfc },
  { key: 'billing', label: 'Billing Counter', icon: Receipt },
  { key: 'academics', label: 'Academics', icon: BookOpen },
  { key: 'notices', label: 'Notices & WhatsApp', icon: Bell },
  { key: 'operations', label: 'Library & Inventory', icon: BookOpen },
  { key: 'studio', label: 'SVG Brand Studio', icon: Layers },
  { key: 'audit', label: 'Users, Audit & Alerts', icon: ShieldCheck },
  { key: 'settings', label: 'School Settings & Storage', icon: Cloud },
];

export const PortalWorkspace: React.FC<Props> = (props) => {
  const actualRole = props.user?.role ?? 'visitor';
  const actualApproval = props.user?.approvalStatus ?? 'approved';
  const isImpersonating = Boolean(props.impersonation);
  const isActualSuperAdmin = isSuperAdminRole(actualRole) && !isImpersonating;
  const isActualOwner = isOwnerRole(actualRole) && !isImpersonating;

  const [previewRole, setPreviewRole] = useState<AssignableRole | 'super_admin'>(() =>
    isActualSuperAdmin ? 'super_admin' : 'owner'
  );
  const [activeKey, setActiveKey] = useState<ModuleKey>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [exitingImpersonation, setExitingImpersonation] = useState(false);

  // Sliding tab pill geometry (front edge leads, back edge catches up)
  const navContainerRef = useRef<HTMLElement | null>(null);
  const navBtnRefs = useRef<Partial<Record<ModuleKey, HTMLButtonElement | null>>>({});
  const prevPillTopRef = useRef<number | null>(null);
  const [pillStyle, setPillStyle] = useState<{
    top: number;
    bottom: number;
    direction: 'down' | 'up';
    ready: boolean;
  }>({ top: 0, bottom: 0, direction: 'down', ready: false });

  // Stagger arrival flag on module switches (Doherty-threshold snappy <=320ms)
  const [moduleEntered, setModuleEntered] = useState(true);

  useEffect(() => {
    if (isImpersonating) {
      setPreviewRole('owner');
      setActiveKey('overview');
    } else if (isActualSuperAdmin) {
      setPreviewRole('super_admin');
      setActiveKey('super_admin');
    }
  }, [isImpersonating, isActualSuperAdmin]);

  // Only verified Owner (not impersonating) can preview school role views
  const effectiveRole: UserRole = isActualSuperAdmin
    ? 'super_admin'
    : isActualOwner
      ? previewRole === 'super_admin'
        ? 'owner'
        : previewRole
      : actualRole;
  const effectiveApproval = isActualOwner ? 'approved' : actualApproval;

  const navigateFromNotification = (rawRoute: string) => {
    const key = rawRoute.trim().toLowerCase();
    const mapped: ModuleKey =
      key === 'super_admin'
        ? 'super_admin'
        : key === 'attendance'
        ? 'attendance'
        : key === 'marks' || key === 'academics'
          ? 'academics'
          : key === 'notices' || key === 'holidays'
            ? 'notices'
            : key === 'fees' || key === 'billing'
              ? 'billing'
              : key === 'people' || key === 'admissions' || key === 'students'
                ? 'people'
                : key === 'operations' || key === 'inventory'
                  ? 'operations'
                  : key === 'audit' || key === 'users' || key === 'security'
                    ? 'audit'
                    : key === 'cms'
                      ? 'cms'
                      : key === 'settings'
                        ? 'settings'
                        : 'overview';
    if (canAccessModule(effectiveRole, effectiveApproval, mapped)) {
      setActiveKey(mapped);
      props.onTrackModule(mapped);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mod = new URLSearchParams(window.location.search).get('module');
    if (mod) navigateFromNotification(mod);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  const visibleNav = NAV_ITEMS.filter((n) => canAccessModule(effectiveRole, effectiveApproval, n.key));
  const isAuthorizedForActive = canAccessModule(effectiveRole, effectiveApproval, activeKey);
  const currentModule: ModuleKey = isAuthorizedForActive
    ? activeKey
    : (visibleNav[0]?.key ?? 'overview');
  const isParentView = normalizeRole(effectiveRole) === 'parent';

  useEffect(() => {
    const updatePill = () => {
      const container = navContainerRef.current;
      const activeBtn = navBtnRefs.current[currentModule];
      if (!container || !activeBtn) return;
      const top = activeBtn.offsetTop;
      const bottom = Math.max(0, container.scrollHeight - (activeBtn.offsetTop + activeBtn.offsetHeight));
      const prevTop = prevPillTopRef.current;
      const direction: 'down' | 'up' = prevTop !== null && top < prevTop ? 'up' : 'down';
      prevPillTopRef.current = top;
      setPillStyle({ top, bottom, direction, ready: true });
    };

    updatePill();
    window.addEventListener('resize', updatePill);
    return () => window.removeEventListener('resize', updatePill);
  }, [currentModule, visibleNav.length, effectiveRole, sidebarOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduce =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      setModuleEntered(true);
      return;
    }
    setModuleEntered(false);
    const raf = window.requestAnimationFrame(() => setModuleEntered(true));
    return () => window.cancelAnimationFrame(raf);
  }, [currentModule]);

  // Completely separate standalone Developer Shell for Super Admin (zero school navigation)
  if (isActualSuperAdmin && !isImpersonating) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F8F9FA] text-[#0F172A]">
        <a
          href="#dev-main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-md focus:bg-[#0F2942] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
        >
          Skip to developer console
        </a>
        <header className="no-print sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-[#0F2942] px-4 py-3 text-white sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white/10 text-amber-300">
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display text-sm font-semibold tracking-tight truncate">
                  Developer Control Plane
                </span>
                <span className="rounded border border-amber-300/40 bg-amber-400/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-amber-200">
                  Super Admin
                </span>
              </div>
              <p className="text-[11px] text-slate-300 truncate">
                Isolated platform engineering console · Active tenant:{' '}
                <span className="font-mono text-white">{props.settings.schoolId}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={props.onBackToWebsite}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-white/20 whitespace-nowrap cursor-pointer motion-reduce:transition-none"
            >
              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              Public Website
            </button>
            {props.user && (
              <div className="hidden sm:block text-right">
                <p className="text-xs font-medium text-white max-w-[200px] truncate">
                  {props.user.displayName || props.user.email}
                </p>
                <p className="text-[10px] text-slate-300">
                  {props.user.email || props.user.provider}
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={props.onSignOut}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0F2942] transition-colors duration-150 hover:bg-slate-100 whitespace-nowrap cursor-pointer motion-reduce:transition-none"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </header>

        {props.authError && (
          <div
            role="alert"
            className="no-print mx-auto mt-4 flex w-[calc(100%-3rem)] max-w-[1400px] items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"
          >
            <span>{props.authError}</span>
            <button
              type="button"
              onClick={props.onClearAuthError}
              className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-0.5 text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0"
              aria-label="Dismiss auth error"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <main id="dev-main-content" className="flex-1 p-4 sm:p-6 max-w-[1400px] w-full mx-auto">
          <DeveloperControlPlane
            schoolId={props.settings.schoolId}
            currentUserEmail={props.user?.email}
            activeImpersonation={props.impersonation}
            onStartImpersonation={
              props.onStartImpersonation ??
              (async () => {
                throw new Error('Impersonation handler is not configured.');
              })
            }
            onExitImpersonation={props.onExitImpersonation ?? (async () => {})}
            onSwitchSchool={props.onSwitchSchool}
          />
        </main>
      </div>
    );
  }

  const myStudent = (() => {
    if (!isParentView || !props.user) return null;
    const userId = props.user.id?.trim();
    const userEmail = props.user.email?.trim().toLowerCase();
    return (
      props.students.find((st) => {
        if (userId && st.ownerUid && st.ownerUid.trim() === userId) return true;
        if (userEmail) {
          if (st.loginId.trim().toLowerCase() === userEmail) return true;
          if (st.id.trim().toLowerCase() === userEmail) return true;
        }
        return false;
      }) ?? null
    );
  })();

  const allQuickActions: {
    key: ModuleKey;
    title: string;
    description: string;
  }[] = [
    { key: 'people', title: 'People & Classes', description: 'Students, ID rules, teachers' },
    { key: 'billing', title: 'Billing Counter', description: 'Issue fees & book receipts' },
    { key: 'attendance', title: 'NFC Attendance', description: 'Readers & card tap log' },
    { key: 'settings', title: 'School Settings & Storage', description: 'Branding, ID rules, backup & storage' },
  ];
  const quickActions = allQuickActions.filter((a) =>
    canAccessModule(effectiveRole, effectiveApproval, a.key)
  );
  const todayStr = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const todayPresent = new Set(
    props.attendanceEvents.filter((e) => e.dateKey === todayStr && e.eventType === 'tap_in').map((e) => e.personId)
  ).size;
  const totalCollected = props.bills.filter((b) => b.status === 'paid').reduce((s, b) => s + b.total, 0);
  const pendingDues = props.students.reduce((s, st) => s + st.feeDue, 0);

  return (
    <div className="min-h-screen flex bg-[#F8F9FA] text-[#0F172A]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-md focus:bg-[#0F2942] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>
      {sidebarOpen && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[2px] transition-opacity duration-200 lg:hidden motion-reduce:transition-none"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        id="portal-sidebar"
        aria-label="Portal navigation drawer"
        className={`no-print fixed inset-y-0 left-0 z-50 w-64 flex flex-col border-r border-slate-200 bg-white transition-transform duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <button
            type="button"
            onClick={props.onBackToWebsite}
            className="flex items-center gap-2.5 font-display text-lg font-semibold text-[#0F2942] whitespace-nowrap min-w-0 cursor-pointer"
          >
            <SchoolLogoMark
              logoUrl={props.settings.schoolLogoUrl}
              schoolName={props.settings.schoolName}
              size="sm"
            />
            <span className="truncate">{props.settings.schoolName}</span>
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-1 text-slate-500 hover:bg-slate-100 lg:hidden cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav
          ref={navContainerRef}
          aria-label="Portal modules"
          className="relative flex-1 overflow-y-auto overscroll-contain px-3 py-4 space-y-0.5"
        >
          {pillStyle.ready && (
            <span
              aria-hidden="true"
              style={{
                top: `${pillStyle.top}px`,
                bottom: `${pillStyle.bottom}px`,
                transitionProperty: 'top, bottom',
                transitionDuration:
                  pillStyle.direction === 'down' ? '290ms, 170ms' : '170ms, 290ms',
                transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              className="pointer-events-none absolute left-3 right-3 rounded-md bg-[#0F2942] shadow-xs motion-reduce:transition-none"
            />
          )}
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = currentModule === item.key;
            return (
              <button
                key={item.key}
                ref={(el) => {
                  navBtnRefs.current[item.key] = el;
                }}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setActiveKey(item.key);
                  setSidebarOpen(false);
                  props.onTrackModule(item.key);
                }}
                className={`relative z-10 flex min-h-[44px] lg:min-h-[40px] w-full items-center gap-2.5 rounded-md px-3 py-2.5 lg:py-2 text-xs transition-colors duration-150 whitespace-nowrap cursor-pointer motion-reduce:transition-none ${
                  active
                    ? pillStyle.ready
                      ? 'font-semibold text-white'
                      : 'bg-[#0F2942] font-semibold text-white shadow-xs'
                    : 'font-medium text-slate-600 hover:bg-slate-100/80 hover:text-[#0F2942]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-3">
          {isActualOwner ? (
            <div>
              <label htmlFor="preview-role-select" className="block text-[11px] font-medium text-slate-500">
                Preview Role View (Owner)
              </label>
              <select
                id="preview-role-select"
                value={previewRole}
                onChange={(e) => {
                  const nextRole = e.target.value as AssignableRole | 'super_admin';
                  setPreviewRole(nextRole);
                  setActiveKey(nextRole === 'super_admin' ? 'super_admin' : 'overview');
                  props.onTrackModule(`role_view:${nextRole}`);
                }}
                className="mt-1 min-h-[44px] lg:min-h-[40px] w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 transition-colors duration-150 hover:border-slate-300 motion-reduce:transition-none"
              >
                {ASSIGNABLE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="rounded-md bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              Assigned Role: <strong className="text-[#0F2942]">{getRoleDisplayLabel(actualRole)}</strong>
            </div>
          )}
          <button
            type="button"
            onClick={props.onBackToWebsite}
            className="flex min-h-[44px] lg:min-h-[40px] w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50 hover:text-[#0F2942] cursor-pointer motion-reduce:transition-none"
          >
            <Globe className="h-3.5 w-3.5" />
            View Public Website
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        {props.impersonation && (
          <div
            role="region"
            aria-label="Active impersonation session"
            className="no-print flex flex-wrap items-center justify-between gap-3 border-b-2 border-amber-400 bg-[#0F2942] px-6 py-2.5 text-xs text-white"
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <UserCheck className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
              <span className="font-semibold text-amber-300">IMPERSONATION MODE:</span>
              <span className="truncate">
                Viewing as <strong>{props.impersonation.targetUserName}</strong> (
                <span className="font-mono">{props.impersonation.targetUserRole}</span>) · School{' '}
                <span className="font-mono">{props.impersonation.schoolId}</span>
              </span>
              {props.impersonation.reason && (
                <span className="hidden md:inline text-slate-300">
                  · Reason: &ldquo;{props.impersonation.reason}&rdquo;
                </span>
              )}
            </div>
            {props.onExitImpersonation && (
              <button
                type="button"
                disabled={exitingImpersonation}
                onClick={() => {
                  if (exitingImpersonation) return;
                  setExitingImpersonation(true);
                  void props.onExitImpersonation?.().finally(() => setExitingImpersonation(false));
                }}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-md bg-amber-400 px-3.5 py-1.5 text-xs font-semibold text-[#0F2942] transition-colors duration-150 hover:bg-amber-300 disabled:opacity-60 cursor-pointer motion-reduce:transition-none"
              >
                {exitingImpersonation ? 'Exiting...' : 'Exit Impersonation'}
              </button>
            )}
          </div>
        )}
        <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2.5 sm:gap-4 sm:px-6 sm:py-3.5">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((open) => !open)}
              aria-expanded={sidebarOpen}
              aria-controls="portal-sidebar"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md p-1.5 text-slate-600 transition-colors duration-150 hover:bg-slate-100 lg:hidden cursor-pointer shrink-0 motion-reduce:transition-none"
              aria-label={sidebarOpen ? 'Close navigation' : 'Open navigation'}
            >
              <span className="relative flex h-5 w-5 items-center justify-center">
                <Menu
                  className={`absolute h-5 w-5 transition-[opacity,transform,filter] duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:blur-none ${
                    sidebarOpen ? 'opacity-0 scale-75 blur-[2px]' : 'opacity-100 scale-100 blur-0'
                  }`}
                  aria-hidden="true"
                />
                <X
                  className={`absolute h-5 w-5 transition-[opacity,transform,filter] duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:blur-none ${
                    sidebarOpen ? 'opacity-100 scale-100 blur-0' : 'opacity-0 scale-75 blur-[2px]'
                  }`}
                  aria-hidden="true"
                />
              </span>
            </button>
            <div className="hidden sm:flex lg:hidden shrink-0">
              <SchoolLogoMark
                logoUrl={props.settings.schoolLogoUrl}
                schoolName={props.settings.schoolName}
                size="sm"
              />
            </div>
            <div className="min-w-0">
              <nav aria-label="Breadcrumb" className="truncate text-xs text-slate-500">
                <ol className="flex items-center gap-1 truncate">
                  <li className="hidden sm:inline truncate">{props.settings.schoolName}</li>
                  <li aria-hidden="true" className="hidden sm:inline text-slate-400">/</li>
                  <li aria-current="page" className="truncate font-semibold text-[#0F2942]">
                    {visibleNav.find((n) => n.key === currentModule)?.label || 'Overview'}
                  </li>
                </ol>
              </nav>
              <p role="status" aria-live="polite" className="flex items-center gap-1.5 text-[10px] text-emerald-700 truncate">
                {props.hydrated === false || props.authLoading ? (
                  <SchoolLogoLoader
                    logoUrl={props.settings.schoolLogoUrl}
                    schoolName={props.settings.schoolName}
                    size="xs"
                    inline
                  />
                ) : (
                  <Database className="h-3 w-3 shrink-0" aria-hidden="true" />
                )}
                {props.saveStatus || (props.backendKind === 'local' ? 'Local Preview Mode' : 'Cloud Sync Active')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact />
            {props.user && (
              <NotificationCenter
                schoolId={props.settings.schoolId}
                authMode="staff"
                onNavigate={navigateFromNotification}
              />
            )}
            {props.user ? (
              <div className="flex items-center gap-2">
                <div className="hidden sm:block text-right">
                  <p className="text-xs font-medium text-slate-800 max-w-[180px] truncate">
                    {props.user.displayName || props.user.email}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {getRoleDisplayLabel(props.user.role)} · {formatUserProviderLabel(props.user.provider)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={props.onSignOut}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50 hover:text-[#0F2942] whitespace-nowrap cursor-pointer motion-reduce:transition-none"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={props.onSignIn}
                disabled={props.authLoading}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-[#0F2942] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#1A3D5C] disabled:opacity-60 whitespace-nowrap cursor-pointer motion-reduce:transition-none"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                {props.authLoading ? 'Signing in...' : 'Google Sign-In'}
              </button>
            )}
          </div>
        </header>

        {props.authError && (
          <div role="alert" className="no-print mx-6 mt-4 flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900 max-w-[1200px] w-[calc(100%-3rem)] self-center">
            <span>{props.authError}</span>
            <button
              type="button"
              onClick={props.onClearAuthError}
              className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 items-center justify-center rounded p-0.5 text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0"
              aria-label="Dismiss auth error"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <main id="main-content" className="flex-1 p-4 sm:p-6 max-w-[1200px] w-full mx-auto">
          <div
            key={currentModule}
            className={`transition-[opacity,transform] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:transform-none motion-reduce:opacity-100 ${
              moduleEntered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1.5'
            }`}
          >
          {!isAuthorizedForActive && activeKey !== 'overview' && (
            <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              Your assigned role ({getRoleDisplayLabel(effectiveRole)}) is not authorized to open the &ldquo;{activeKey}&rdquo; page. Showing your permitted workspace instead.
            </div>
          )}

          {currentModule === 'overview' && isParentView && !myStudent && (
            <div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white p-6 text-center shadow-xs">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-[#0F2942]">
                <Users className="h-6 w-6" aria-hidden="true" />
              </div>
              <h1 className="mt-4 font-display text-xl font-semibold text-[#0F2942]">
                No linked student profile yet
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Sign in with your child&apos;s Student ID or ask the school office to link your account.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={props.onBackToWebsite}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  Back to Home
                </button>
              </div>
            </div>
          )}

          {currentModule === 'overview' && isParentView && myStudent && (
            <div className="space-y-6">
              <div className="border-b border-slate-200 pb-4">
                <h1 className="font-display text-2xl font-semibold text-[#0F2942]">
                  {myStudent.name} — Parent & Student Portal
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  {formatClassLabel(myStudent.className, myStudent.section, areSectionsEnabled(props.settings))} · Login ID <span className="font-mono">{myStudent.loginId}</span> · Guardian: {myStudent.guardianName}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Attendance</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F2942]">{myStudent.attendancePct}%</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Pending Fee Due</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-700">₹{myStudent.feeDue.toLocaleString('en-IN')}</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">NFC Card Linked</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-slate-900">{myStudent.cardCode}</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Website Photo Consent</p>
                  <p className="mt-1 text-sm font-semibold text-[#0F2942]">
                    {myStudent.parentalConsent ? 'Granted' : 'Private'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Contact the school office to update photo consent.
                  </p>
                </div>
              </div>

              <StudentMarksheetCard
                student={myStudent}
                schoolName={props.settings.schoolName}
                sectionsEnabled={areSectionsEnabled(props.settings)}
                showPrintButton
                showAchievements
              />
            </div>
          )}

          {currentModule === 'overview' && !isParentView && (
            <div className="space-y-6">
              <div className="border-b border-slate-200 pb-4">
                <h1 className="font-display text-2xl font-semibold text-[#0F2942]">
                  {props.settings.schoolName} Operations Overview
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Session <span className="font-mono text-xs">{props.settings.academicSession || '2026–27'}</span> · Next Student ID:{' '}
                  <span className="font-mono text-xs font-semibold text-[#0F2942]">
                    {props.settings.studentIdPrefix}
                    {String(props.settings.studentIdNextSeq).padStart(props.settings.studentIdPadding, '0')}
                    {props.settings.studentIdSuffix}
                  </span>
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {[
                  {
                    label: 'Students Enrolled',
                    value: String(props.students.length),
                    valueClass: 'text-[#0F2942]',
                    sub: `${props.classes.length} active classes`,
                  },
                  {
                    label: 'Present Today (NFC)',
                    value: String(todayPresent),
                    valueClass: 'text-emerald-700',
                    sub: `Cut-off ${props.settings.cutoffTime}`,
                  },
                  {
                    label: 'Collected Billing',
                    value: `₹${totalCollected.toLocaleString('en-IN')}`,
                    valueClass: 'text-[#0F2942]',
                    sub: 'Fees + Books + Uniforms',
                  },
                  {
                    label: 'Pending Dues',
                    value: `₹${pendingDues.toLocaleString('en-IN')}`,
                    valueClass: 'text-amber-700',
                    sub: `${props.admissions.filter((a) => a.status === 'pending').length} new enquiries`,
                  },
                ].map((stat, idx) => (
                  <div
                    key={stat.label}
                    style={{ transitionDelay: `${idx * 40}ms` }}
                    className={`rounded-lg border border-slate-200 bg-white p-5 transition-[opacity,transform,border-color,box-shadow] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-slate-300 hover:shadow-xs motion-reduce:transition-none motion-reduce:transform-none motion-reduce:opacity-100 ${
                      moduleEntered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
                    }`}
                  >
                    <p className="text-xs text-slate-500">{stat.label}</p>
                    <p className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${stat.valueClass}`}>
                      {stat.value}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">{stat.sub}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div
                  style={{ transitionDelay: '120ms' }}
                  className={`rounded-lg border border-slate-200 bg-white p-5 transition-[opacity,transform] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:transform-none motion-reduce:opacity-100 ${
                    moduleEntered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
                  }`}
                >
                  <h2 className="text-sm font-semibold text-[#0F2942]">Quick Actions</h2>
                  {quickActions.length > 0 ? (
                    <div className="mt-3 grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                      {quickActions.map((action, idx) => (
                        <button
                          key={action.key}
                          type="button"
                          onClick={() => {
                            setActiveKey(action.key);
                            props.onTrackModule(action.key);
                          }}
                          style={{ transitionDelay: `${140 + idx * 35}ms` }}
                          className={`min-h-[44px] rounded-md border border-slate-200 bg-slate-50/80 p-3 text-left transition-[opacity,transform,border-color,background-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#0F2942] hover:bg-white cursor-pointer motion-reduce:transition-none motion-reduce:transform-none motion-reduce:opacity-100 ${
                            moduleEntered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1.5'
                          }`}
                        >
                          <p className="font-semibold text-[#0F2942]">{action.title}</p>
                          <p className="mt-0.5 text-slate-500">{action.description}</p>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-slate-500">
                      Use the navigation menu to open your assigned modules.
                    </p>
                  )}
                </div>

                <div
                  style={{ transitionDelay: '160ms' }}
                  className={`rounded-lg border border-slate-200 bg-white p-5 transition-[opacity,transform] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:transform-none motion-reduce:opacity-100 ${
                    moduleEntered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
                  }`}
                >
                  <h2 className="text-sm font-semibold text-[#0F2942]">Recent Audit Activity</h2>
                  <div className="mt-3 divide-y divide-slate-100 text-xs">
                    {props.auditLogs.slice(0, 4).map((log) => (
                      <div key={log.id} className="py-2.5 flex justify-between gap-3">
                        <div>
                          <p className="font-medium text-slate-900">{log.action} · {log.entityId}</p>
                          <p className="text-slate-500">{log.reason}</p>
                        </div>
                        <span className="font-mono text-[11px] text-slate-400 whitespace-nowrap">{log.actorName}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {currentModule === 'cms' && (
            <CmsManagerModule
              items={props.content}
              schoolId={props.settings.schoolId}
              settings={props.settings}
              classes={props.classes}
              userRole={effectiveRole}
              toppers={props.toppers}
              studentCount={props.students.length}
              classCount={props.classes.length}
              onAddItem={props.onAddContent}
              onUpdateItem={props.onUpdateContentItem}
              onUpdateItems={props.onUpdateContent}
              onDeleteItem={props.onDeleteContent}
              onSaveWebsiteDraft={props.onSaveWebsiteDraft}
              onPublishWebsite={props.onPublishWebsite}
              onRollbackWebsite={props.onRollbackWebsite}
              onAddAudit={props.onAddAudit}
            />
          )}

          {currentModule === 'people' && (
            <PeopleClassesModule
              settings={props.settings}
              classes={props.classes}
              students={props.students}
              staff={props.staff}
              admissions={props.admissions}
              onSaveSettings={props.onSaveSettings}
              onAllocateStudentId={props.onAllocateStudentId}
              onAddClass={props.onAddClass}
              onUpdateClass={props.onUpdateClass}
              onDeleteClass={props.onDeleteClass}
              onAddStudents={props.onAddStudents}
              onUpdateStudent={props.onUpdateStudent}
              onDeleteStudent={props.onDeleteStudent}
              onResetStudentPassword={props.onResetStudentPassword}
              onAddAdmission={props.onAddAdmission}
              onUpdateAdmission={props.onUpdateAdmission}
              onDeleteAdmission={props.onDeleteAdmission}
              onConvertAdmission={props.onConvertAdmission}
              onAddStaff={props.onAddStaff}
              onUpdateStaff={props.onUpdateStaff}
              onDeleteStaff={props.onDeleteStaff}
              onAddAudit={props.onAddAudit}
              attendanceEvents={props.attendanceEvents}
            />
          )}

          {currentModule === 'attendance' && (
            <NfcAttendanceModule
              schoolId={props.settings.schoolId}
              schoolName={props.settings.schoolName}
              sectionsEnabled={areSectionsEnabled(props.settings)}
              backendKind={props.backendKind}
              classes={props.classes}
              students={props.students}
              staff={props.staff}
              readers={props.readers}
              events={props.attendanceEvents}
              cutoffTime={props.settings.cutoffTime}
              currentUserRole={props.user?.role}
              currentUserName={props.user?.displayName ?? undefined}
              currentUserEmail={props.user?.email ?? undefined}
              onAddReader={props.onAddReader}
              onUpdateReader={props.onUpdateReader}
              onDeleteReader={props.onDeleteReader}
              onRecordEvent={props.onRecordAttendance}
              onServerAttendanceEvent={props.onServerAttendanceEvent}
              onUpdateEvent={props.onUpdateAttendance}
              onDeleteEvent={props.onDeleteAttendance}
              onAddAudit={props.onAddAudit}
            />
          )}

          {currentModule === 'billing' && (
            <BillingCounterModule
              schoolId={props.settings.schoolId}
              students={props.students}
              inventory={props.inventory}
              bills={props.bills}
              sectionsEnabled={areSectionsEnabled(props.settings)}
              onCreateBill={props.onCreateBill}
              onMarkBillPaid={props.onMarkBillPaid}
              onReturnBill={props.onReturnBill}
              onDeleteBill={props.onDeleteBill}
              onAddAudit={props.onAddAudit}
            />
          )}

          {(currentModule === 'academics' || currentModule === 'notices' || currentModule === 'operations' || currentModule === 'audit') && (
            <OperationsModule
              section={currentModule}
              schoolId={props.settings.schoolId}
              schoolName={props.settings.schoolName}
              schoolLogoUrl={props.settings.schoolLogoUrl}
              sectionsEnabled={areSectionsEnabled(props.settings)}
              currentUserRole={effectiveRole}
              currentUserEmail={props.user?.email ?? undefined}
              currentUserName={props.user?.displayName ?? props.user?.email ?? undefined}
              backendKind={props.backendKind}
              classes={props.classes}
              academics={props.academics}
              notices={props.notices}
              inventory={props.inventory}
              holidays={props.holidays}
              staff={props.staff}
              students={props.students}
              auditLogs={props.auditLogs}
              users={props.users}
              onAddAcademic={props.onAddAcademic}
              onUpdateAcademic={props.onUpdateAcademic}
              onDeleteAcademic={props.onDeleteAcademic}
              onAddNotice={props.onAddNotice}
              onUpdateNotice={props.onUpdateNotice}
              onDeleteNotice={props.onDeleteNotice}
              onAddInventory={props.onAddInventory}
              onUpdateInventory={props.onUpdateInventory}
              onDeleteInventory={props.onDeleteInventory}
              onAddHoliday={props.onAddHoliday}
              onUpdateHoliday={props.onUpdateHoliday}
              onDeleteHoliday={props.onDeleteHoliday}
              onAddAudit={props.onAddAudit}
              onMarksSubmitted={props.onMarksSubmitted}
            />
          )}

          {currentModule === 'super_admin' &&
            canAccessModule(effectiveRole, effectiveApproval, 'super_admin') &&
            !isImpersonating && (
              <DeveloperControlPlane
                schoolId={props.settings.schoolId}
                currentUserEmail={props.user?.email}
                activeImpersonation={props.impersonation}
                onStartImpersonation={
                  props.onStartImpersonation ??
                  (async () => {
                    throw new Error('Impersonation handler is not configured.');
                  })
                }
                onExitImpersonation={props.onExitImpersonation ?? (async () => {})}
                onSwitchSchool={props.onSwitchSchool}
              />
            )}

          {currentModule === 'studio' && <LayeredSvgStudio schoolId={props.settings.schoolId} />}

          {currentModule === 'settings' && (
            <CloudStorageSettings
              settings={props.settings}
              students={props.students}
              backendDisplayName={props.backendDisplayName}
              canResetLocalDemo={props.canResetLocalDemo}
              canViewPlatformInfra={isSuperAdminRole(effectiveRole) && !isImpersonating}
              onUpdateSettings={props.onUpdateSettings}
              onSaveSettings={props.onSaveSettings}
              onExportBackup={props.onExportBackup}
              onResetDemoData={props.onResetDemoData}
            />
          )}
          </div>
        </main>
      </div>
    </div>
  );
};
