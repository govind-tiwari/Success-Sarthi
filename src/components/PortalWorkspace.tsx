'use client';

import React, { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type { AppUser } from '../lib/backend';
import {
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  CalendarClock,
  ChevronRight,
  Cloud,
  FileText,
  Globe,
  IndianRupee,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Nfc,
  Receipt,
  ShieldAlert,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { SchoolLogoLoader, SchoolLogoMark } from './ui/SchoolLogoLoader';
import { EmptyStateCard } from './ui/EmptyStateCard';
import { NotificationCenter } from './notifications/NotificationCenter';
import {
  AdminFeedbackBanner,
  AdminKpiCard,
  AdminModuleSkeleton,
  AdminPageHeader,
  AdminProgressBar,
  AdminSectionCard,
  AdminStatusBadge,
  type AdminTone,
} from './ui/AdminPrimitives';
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
  onCreateBill: (bill: FeeBill, stockChanges: { sku: string; qty: number }[]) => Promise<void>;
  onMarkBillPaid: (billId: string, billOverride?: FeeBill) => void;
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
  <AdminModuleSkeleton label={label} />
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

type NavGroup = 'Workspace' | 'Students & Academics' | 'Finance & Campus' | 'Brand & System';

const NAV_ITEMS: {
  key: ModuleKey;
  label: string;
  group: NavGroup;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { key: 'overview', label: 'Overview', group: 'Workspace', icon: LayoutDashboard },
  { key: 'super_admin', label: 'Dev Plane', group: 'Workspace', icon: ShieldAlert },
  { key: 'cms', label: 'Website CMS', group: 'Workspace', icon: FileText },
  { key: 'people', label: 'People & Admissions', group: 'Students & Academics', icon: Users },
  { key: 'attendance', label: 'NFC Attendance', group: 'Students & Academics', icon: Nfc },
  { key: 'academics', label: 'Academics', group: 'Students & Academics', icon: BookOpen },
  { key: 'billing', label: 'Billing Counter', group: 'Finance & Campus', icon: Receipt },
  { key: 'notices', label: 'Notices & WhatsApp', group: 'Finance & Campus', icon: Bell },
  { key: 'studio', label: 'SVG Brand Studio', group: 'Brand & System', icon: Layers },
  // Internal key stays 'audit' for route/notification compatibility; the
  // user-facing module is user access management plus notifications.
  { key: 'audit', label: 'Users & Notifications', group: 'Brand & System', icon: Bell },
  { key: 'settings', label: 'School Settings & Storage', group: 'Brand & System', icon: Cloud },
];

const NAV_GROUP_ORDER: NavGroup[] = [
  'Workspace',
  'Students & Academics',
  'Finance & Campus',
  'Brand & System',
];

function getInitials(label?: string | null): string {
  const clean = (label || '').trim();
  if (!clean) return 'A';
  const parts = clean.split(/[\s.@_-]+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [exitingImpersonation, setExitingImpersonation] = useState(false);

  // Sliding tab pill geometry (GPU-composited transform only, zero layout thrash)
  const navContainerRef = useRef<HTMLElement | null>(null);
  const navBtnRefs = useRef<Partial<Record<ModuleKey, HTMLButtonElement | null>>>({});
  const [pillStyle, setPillStyle] = useState<{
    top: number;
    height: number;
    ready: boolean;
  }>({ top: 0, height: 0, ready: false });

  // Stagger arrival flag on module switches (skip initial mount to prevent blink/double-render)
  const prevModuleRef = useRef<ModuleKey | null>(null);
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
                  ? 'cms'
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
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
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
      setPillStyle({
        top: activeBtn.offsetTop,
        height: activeBtn.offsetHeight,
        ready: true,
      });
    };

    updatePill();
    window.addEventListener('resize', updatePill);
    return () => window.removeEventListener('resize', updatePill);
  }, [currentModule, visibleNav.length, effectiveRole, sidebarOpen]);

  useEffect(() => {
    if (prevModuleRef.current === null) {
      prevModuleRef.current = currentModule;
      return;
    }
    if (prevModuleRef.current === currentModule) return;
    prevModuleRef.current = currentModule;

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
      <div className="portal-shell min-h-screen flex flex-col bg-[var(--admin-canvas)] text-[#0F172A]">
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
             aria-label="Sign Out">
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

        <main id="dev-main-content" className="portal-container flex-1 py-4 sm:py-6">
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
    icon: React.ComponentType<{ className?: string }>;
    tone: AdminTone;
  }[] = [
    { key: 'people', title: 'People & Classes', description: 'Students, ID rules, teachers', icon: Users, tone: 'navy' },
    { key: 'billing', title: 'Billing Counter', description: 'Issue fees & book receipts', icon: Receipt, tone: 'ok' },
    { key: 'attendance', title: 'NFC Attendance', description: 'Readers & card tap log', icon: Nfc, tone: 'info' },
    { key: 'settings', title: 'School Settings & Storage', description: 'Branding, ID rules, backup & storage', icon: Cloud, tone: 'neutral' },
  ];
  const quickActions = allQuickActions.filter((a) =>
    canAccessModule(effectiveRole, effectiveApproval, a.key)
  );
  const todayStr = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const studentIds = new Set(props.students.map((st) => st.id));
  const todayPresent = new Set(
    props.attendanceEvents
      .filter(
        (e) =>
          e.dateKey === todayStr &&
          e.eventType === 'tap_in' &&
          e.personType === 'student' &&
          studentIds.has(e.personId)
      )
      .map((e) => e.personId)
  ).size;
  const canSeeBilling = canAccessModule(effectiveRole, effectiveApproval, 'billing');
  const totalCollected = props.bills.filter((b) => b.status === 'paid').reduce((s, b) => s + b.total, 0);
  const pendingDues = props.students.reduce((s, st) => s + st.feeDue, 0);
  const pendingAdmissionsCount = props.admissions.filter((a) => a.status === 'pending').length;
  const sectionsOn = areSectionsEnabled(props.settings);
  const totalBilledPool = totalCollected + pendingDues;
  const attendancePct =
    props.students.length > 0 ? Math.min(100, Math.round((todayPresent / props.students.length) * 100)) : 0;
  const collectionPct =
    totalBilledPool > 0 ? Math.min(100, Math.round((totalCollected / totalBilledPool) * 100)) : 0;

  const classDistribution = (() => {
    const counts = new Map<string, number>();
    props.students.forEach((st) => {
      const label = formatClassLabel(st.className, st.section, sectionsOn);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    });
    props.classes.forEach((cls) => {
      const label = formatClassLabel(cls.name, cls.section, sectionsOn);
      if (!counts.has(label)) counts.set(label, 0);
    });
    return Array.from(counts.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, 6);
  })();
  const maxClassCount = classDistribution.reduce((m, c) => Math.max(m, c.count), 1);

  const navBadgeCounts: Partial<Record<ModuleKey, { count: number; tone: 'warn' | 'ok' | 'info' }>> = {
    ...(pendingAdmissionsCount > 0
      ? { people: { count: pendingAdmissionsCount, tone: 'warn' } }
      : {}),
    ...(todayPresent > 0 ? { attendance: { count: todayPresent, tone: 'ok' } } : {}),
  };

  const groupedNav = NAV_GROUP_ORDER.map((group) => ({
    group,
    items: visibleNav.filter((n) => n.group === group),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="portal-shell min-h-screen flex bg-[var(--admin-canvas)] text-[#0F172A]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-md focus:bg-[#0F2942] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>
      {sidebarOpen && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-slate-900/45 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        id="portal-sidebar"
        aria-label="Portal navigation drawer"
        className={`no-print fixed inset-y-0 left-0 z-50 flex w-[min(18rem,calc(100vw-3rem))] flex-col border-r border-slate-200 bg-white shadow-xl transition-[transform,width] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:sticky lg:top-0 lg:h-dvh lg:shrink-0 lg:translate-x-0 lg:shadow-none ${
          sidebarOpen ? 'visible translate-x-0' : 'invisible -translate-x-full lg:visible'
        } ${sidebarCollapsed ? 'lg:w-[4.75rem]' : 'lg:w-64'}`}
      >
        <div className={`flex items-center justify-between border-b border-slate-200 px-4 py-4 ${sidebarCollapsed ? "lg:justify-center lg:px-2" : "sm:px-5"}`}>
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
            <span className={`truncate ${sidebarCollapsed ? "lg:sr-only" : ""}`}>{props.settings.schoolName}</span>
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
          className={`relative flex-1 overflow-y-auto overscroll-contain px-3 py-4 space-y-5 ${sidebarCollapsed ? "lg:px-2" : ""}`}
        >
          {pillStyle.ready && (
            <span
              aria-hidden="true"
              style={{
                top: 0,
                height: `${pillStyle.height}px`,
                transform: `translate3d(0, ${pillStyle.top}px, 0)`,
                transitionProperty: 'transform, height',
                transitionDuration: '240ms',
                transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              className="pointer-events-none absolute left-3 right-3 rounded-lg bg-[#0F2942] shadow-sm before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r-full before:bg-amber-400 motion-reduce:transition-none"
            />
          )}
          {groupedNav.map(({ group, items }) => (
            <div key={group} className="space-y-0.5">
              <p className={`px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500 select-none ${sidebarCollapsed ? "lg:sr-only" : ""}`}>
                {group}
              </p>
              {items.map((item) => {
                const Icon = item.icon;
                const active = currentModule === item.key;
                const badge = navBadgeCounts[item.key];
                return (
                  <button
                    key={item.key}
                    ref={(el) => {
                      navBtnRefs.current[item.key] = el;
                    }}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    aria-label={sidebarCollapsed ? item.label : undefined}
                    title={sidebarCollapsed ? item.label : undefined}
                    onClick={() => {
                      setActiveKey(item.key);
                      setSidebarOpen(false);
                      props.onTrackModule(item.key);
                    }}
                    className={`relative z-10 flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-[13px] ${sidebarCollapsed ? 'lg:justify-center lg:px-2' : ''} transition-colors duration-150 whitespace-nowrap cursor-pointer motion-reduce:transition-none ${
                      active
                        ? pillStyle.ready
                          ? 'font-semibold text-white'
                          : 'bg-[#0F2942] font-semibold text-white shadow-sm'
                        : 'font-medium text-slate-600 hover:bg-slate-100/90 hover:text-[#0F2942]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${active ? 'text-amber-300' : ''}`}
                        strokeWidth={active ? 2.25 : 1.75}
                        aria-hidden="true"
                      />
                      <span className={`truncate ${sidebarCollapsed ? "lg:sr-only" : ""}`}>{item.label}</span>
                    </span>
                    {badge && (
                      <span
                        className={`inline-flex min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${sidebarCollapsed ? 'lg:absolute lg:right-1 lg:top-1 lg:min-w-[18px] lg:px-1' : ''} ${
                          active
                            ? 'bg-white/20 text-white'
                            : badge.tone === 'warn'
                              ? 'bg-amber-100 text-amber-800'
                              : badge.tone === 'ok'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-sky-100 text-sky-800'
                        }`}
                      >
                        {badge.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className={`border-t border-slate-200 p-4 space-y-3 ${sidebarCollapsed ? "lg:p-2" : ""}`}>
          {isActualOwner ? (
            <div className={sidebarCollapsed ? "lg:hidden" : ""}>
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
            <div className={`rounded-md bg-slate-50 px-3 py-2 text-[11px] text-slate-600 ${sidebarCollapsed ? "lg:hidden" : ""}`}>
              Assigned Role: <strong className="text-[#0F2942]">{getRoleDisplayLabel(actualRole)}</strong>
            </div>
          )}
          <button
            type="button"
            onClick={props.onBackToWebsite}
            aria-label="View public website"
            title={sidebarCollapsed ? 'View public website' : undefined}
            className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50 hover:text-[#0F2942] cursor-pointer motion-reduce:transition-none"
          >
            <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className={sidebarCollapsed ? 'lg:sr-only' : ''}>View Public Website</span>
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
        <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-slate-200/90 bg-white/95 backdrop-blur-md px-3 py-2.5 sm:gap-4 sm:px-6 sm:py-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((open) => !open)}
              aria-expanded={sidebarOpen}
              aria-controls="portal-sidebar"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1.5 text-slate-600 transition-colors duration-150 hover:bg-slate-100 lg:hidden cursor-pointer shrink-0 motion-reduce:transition-none"
              aria-label={sidebarOpen ? 'Close navigation' : 'Open navigation'}
            >
              <span className="relative flex h-5 w-5 items-center justify-center">
                <Menu
                  className={`absolute h-5 w-5 transition-[opacity,scale,filter] duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:scale-none motion-reduce:blur-none ${
                    sidebarOpen ? 'opacity-0 scale-75 blur-[2px]' : 'opacity-100 scale-100 blur-0'
                  }`}
                  aria-hidden="true"
                />
                <X
                  className={`absolute h-5 w-5 transition-[opacity,scale,filter] duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:scale-none motion-reduce:blur-none ${
                    sidebarOpen ? 'opacity-100 scale-100 blur-0' : 'opacity-0 scale-75 blur-[2px]'
                  }`}
                  aria-hidden="true"
                />
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
              aria-expanded={!sidebarCollapsed}
              aria-controls="portal-sidebar"
              aria-label={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
              className="hidden min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg p-1.5 text-slate-600 transition-colors duration-150 hover:bg-slate-100 lg:inline-flex cursor-pointer motion-reduce:transition-none"
            >
              {sidebarCollapsed ? <PanelLeftOpen className="h-5 w-5" aria-hidden="true" /> : <PanelLeftClose className="h-5 w-5" aria-hidden="true" />}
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
                <ol className="flex items-center gap-1.5 truncate">
                  <li className="hidden sm:inline truncate">{props.settings.schoolName}</li>
                  <li aria-hidden="true" className="hidden sm:inline text-slate-300">/</li>
                  <li aria-current="page" className="truncate font-semibold text-[#0F2942]">
                    {visibleNav.find((n) => n.key === currentModule)?.label || 'Overview'}
                  </li>
                </ol>
              </nav>
              <div className="mt-0.5 flex items-center gap-2 min-w-0">
                <p
                  role="status"
                  aria-live="polite"
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 truncate"
                >
                  {props.hydrated === false || props.authLoading ? (
                    <SchoolLogoLoader
                      logoUrl={props.settings.schoolLogoUrl}
                      schoolName={props.settings.schoolName}
                      size="xs"
                      inline
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"
                    />
                  )}
                  <span className="truncate">
                    {props.saveStatus || (props.backendKind === 'local' ? 'Local Preview Mode' : 'Cloud Sync Active')}
                  </span>
                </p>
                <span className="hidden md:inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500">
                  {props.settings.academicSession || '2026–27'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <PWAInstallButton compact />
            {props.user && (
              <NotificationCenter
                schoolId={props.settings.schoolId}
                authMode="staff"
                onNavigate={navigateFromNotification}
              />
            )}
            {props.user ? (
              <div className="flex items-center gap-2 sm:gap-2.5 pl-1 sm:border-l sm:border-slate-200 sm:pl-3">
                <div
                  aria-hidden="true"
                  className="hidden sm:flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0F2942] text-[11px] font-semibold tracking-wide text-amber-200 ring-1 ring-[#0F2942]/15"
                >
                  {getInitials(props.user.displayName || props.user.email)}
                </div>
                <div className="hidden sm:block text-left leading-tight">
                  <p className="text-xs font-semibold text-slate-800 max-w-[160px] truncate">
                    {props.user.displayName || props.user.email}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {getRoleDisplayLabel(props.user.role)} · {formatUserProviderLabel(props.user.provider)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={props.onSignOut}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50 hover:text-[#0F2942] whitespace-nowrap cursor-pointer motion-reduce:transition-none"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline" aria-hidden="true">Sign Out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={props.onSignIn}
                disabled={props.authLoading}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#0F2942] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[#1A3D5C] disabled:opacity-60 whitespace-nowrap cursor-pointer motion-reduce:transition-none"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                {props.authLoading ? 'Signing in...' : 'Google Sign-In'}
              </button>
            )}
          </div>
        </header>

        {props.authError && (
          <div className="no-print mx-auto mt-4 w-[calc(100%-3rem)] max-w-[1200px]">
            <AdminFeedbackBanner
              tone="err"
              message={props.authError}
              onDismiss={props.onClearAuthError}
            />
          </div>
        )}

        <main id="main-content" className="portal-container flex-1 py-4 sm:py-6">
          <div
            key={currentModule}
            className={`transition-opacity duration-[200ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:opacity-100 ${
              moduleEntered ? 'opacity-100' : 'opacity-0'
            }`}
          >
          {!isAuthorizedForActive && activeKey !== 'overview' && (
            <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              Your assigned role ({getRoleDisplayLabel(effectiveRole)}) is not authorized to open the &ldquo;{activeKey}&rdquo; page. Showing your permitted workspace instead.
            </div>
          )}

          {currentModule === 'overview' && isParentView && !myStudent && (
            <EmptyStateCard
              icon={Users}
              title="No linked student profile yet"
              subtitle="Sign in with your child's Student ID or ask the school office to link your account."
              actionLabel="Back to Home"
              onAction={props.onBackToWebsite}
              className="mx-auto max-w-xl bg-white"
            />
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

              <div className="portal-kpi-grid">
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
              <AdminPageHeader
                headingLevel="h1"
                icon={LayoutDashboard}
                title={`${props.settings.schoolName} Operations Overview`}
                meta={
                  <AdminStatusBadge tone="navy" dot>
                    Session {props.settings.academicSession || '2026–27'}
                  </AdminStatusBadge>
                }
                subtitle={
                  <span>
                    Next Student ID:{' '}
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-[#0F2942]">
                      {props.settings.studentIdPrefix}
                      {String(props.settings.studentIdNextSeq).padStart(props.settings.studentIdPadding, '0')}
                      {props.settings.studentIdSuffix}
                    </span>
                    <span className="mx-2 text-slate-300">·</span>
                    Cut-off <span className="font-mono text-xs text-slate-700">{props.settings.cutoffTime} IST</span>
                  </span>
                }
                actions={
                  canAccessModule(effectiveRole, effectiveApproval, 'attendance') ? (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveKey('attendance');
                        props.onTrackModule('attendance');
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors duration-150 hover:bg-[#173A5C] cursor-pointer"
                    >
                      <Nfc className="h-3.5 w-3.5" aria-hidden="true" />
                      Open NFC Attendance
                    </button>
                  ) : canAccessModule(effectiveRole, effectiveApproval, 'people') ? (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveKey('people');
                        props.onTrackModule('people');
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors duration-150 hover:bg-[#173A5C] cursor-pointer"
                    >
                      <Users className="h-3.5 w-3.5" aria-hidden="true" />
                      Manage Students
                    </button>
                  ) : undefined
                }
              />

              {/* Executive KPI Grid (strictly real backend state) */}
              <div className="portal-kpi-grid">
                <AdminKpiCard
                  label="Students Enrolled"
                  value={props.students.length}
                  sub={`${props.classes.length} active classes`}
                  icon={Users}
                  tone="navy"
                  badge={
                    pendingAdmissionsCount > 0 ? (
                      <AdminStatusBadge tone="warn">
                        {pendingAdmissionsCount} pending
                      </AdminStatusBadge>
                    ) : undefined
                  }
                  onClick={
                    canAccessModule(effectiveRole, effectiveApproval, 'people')
                      ? () => {
                          setActiveKey('people');
                          props.onTrackModule('people');
                        }
                      : undefined
                  }
                  style={{ transitionDelay: '0ms' }}
                  className={moduleEntered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'}
                />
                <AdminKpiCard
                  label="Present Today (NFC)"
                  value={todayPresent}
                  sub={`Cut-off ${props.settings.cutoffTime}`}
                  icon={Nfc}
                  tone="ok"
                  progress={{
                    value: todayPresent,
                    max: props.students.length || 1,
                    label: `Today's attendance rate ${attendancePct}%`,
                  }}
                  onClick={
                    canAccessModule(effectiveRole, effectiveApproval, 'attendance')
                      ? () => {
                          setActiveKey('attendance');
                          props.onTrackModule('attendance');
                        }
                      : undefined
                  }
                  style={{ transitionDelay: '45ms' }}
                  className={moduleEntered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'}
                />
                {canSeeBilling && (
                <>
                <AdminKpiCard
                  label="Collected (all paid bills)"
                  value={totalCollected}
                  prefix="₹"
                  sub="Fees + Books + Uniforms"
                  icon={IndianRupee}
                  tone="info"
                  progress={
                    totalBilledPool > 0
                      ? {
                          value: totalCollected,
                          max: totalBilledPool,
                          label: `Fee collection ratio ${collectionPct}%`,
                        }
                      : undefined
                  }
                  onClick={
                    canAccessModule(effectiveRole, effectiveApproval, 'billing')
                      ? () => {
                          setActiveKey('billing');
                          props.onTrackModule('billing');
                        }
                      : undefined
                  }
                  style={{ transitionDelay: '90ms' }}
                  className={moduleEntered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'}
                />
                <AdminKpiCard
                  label="Current Student Dues"
                  value={pendingDues}
                  prefix="₹"
                  sub="Unpaid student fee balance"
                  icon={CalendarClock}
                  tone={pendingDues > 0 ? 'warn' : 'ok'}
                  badge={
                    pendingDues > 0 ? (
                      <AdminStatusBadge tone="warn">Follow-up</AdminStatusBadge>
                    ) : (
                      <AdminStatusBadge tone="ok">Clear</AdminStatusBadge>
                    )
                  }
                  onClick={
                    canAccessModule(effectiveRole, effectiveApproval, 'billing')
                      ? () => {
                          setActiveKey('billing');
                          props.onTrackModule('billing');
                        }
                      : undefined
                  }
                  style={{ transitionDelay: '135ms' }}
                  className={moduleEntered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'}
                />
                </>
                )}
              </div>

              {/* Real Operational Health & Class Strength Visualization */}
              <div
                style={{ transitionDelay: '120ms' }}
                className={`grid grid-cols-1 gap-6 lg:grid-cols-12 transition-[opacity,translate] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:translate-none motion-reduce:opacity-100 ${
                  moduleEntered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
                }`}
              >
                <AdminSectionCard
                  title="Class Enrollment Distribution"
                  subtitle={`Top ${Math.min(6, classDistribution.length)} classes from live student records`}
                  icon={BarChart3}
                  className="lg:col-span-7"
                  action={
                    canAccessModule(effectiveRole, effectiveApproval, 'people') ? (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveKey('people');
                          props.onTrackModule('people');
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#0F2942] transition-colors hover:bg-slate-100 cursor-pointer"
                      >
                        Manage
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : undefined
                  }
                >
                  {classDistribution.length === 0 ? (
                    <EmptyStateCard
                      compact
                      icon={Users}
                      title="No classes or students yet"
                      subtitle="Add classes and enroll students in People & Admissions to see live enrollment distribution."
                    />
                  ) : (
                    <div className="space-y-3">
                      {classDistribution.map((row) => (
                        <div key={row.label} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-700 truncate">{row.label}</span>
                            <span className="ml-2 shrink-0 font-mono text-[11px] font-semibold tabular-nums text-[#0F2942]">
                              {row.count} {row.count === 1 ? 'student' : 'students'}
                            </span>
                          </div>
                          <AdminProgressBar
                            value={row.count}
                            max={maxClassCount}
                            tone="navy"
                            heightClassName="h-2"
                            label={`${row.label}: ${row.count} students`}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </AdminSectionCard>

                <AdminSectionCard
                  title="Campus Pulse"
                  subtitle="Computed from today’s attendance, billing, and staffing records"
                  icon={TrendingUp}
                  className="lg:col-span-5"
                >
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700">Today’s Attendance Rate</span>
                        <span className="font-mono font-semibold tabular-nums text-emerald-700">
                          {attendancePct}%
                        </span>
                      </div>
                      <AdminProgressBar
                        value={todayPresent}
                        max={props.students.length || 1}
                        tone="ok"
                        heightClassName="h-2"
                        label="Today's attendance rate"
                      />
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {todayPresent} of {props.students.length} enrolled students tapped in
                      </p>
                    </div>

                    {canSeeBilling && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700">Collected vs Current Dues</span>
                        <span className="font-mono font-semibold tabular-nums text-sky-700">
                          {collectionPct}%
                        </span>
                      </div>
                      <AdminProgressBar
                        value={totalCollected}
                        max={totalBilledPool || 1}
                        tone="info"
                        heightClassName="h-2"
                        label="Fee collection ratio"
                      />
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        ₹{totalCollected.toLocaleString('en-IN')} collected · ₹{pendingDues.toLocaleString('en-IN')} pending
                      </p>
                    </div>
                    )}

                    <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3.5 text-xs">
                      <div className="rounded-lg bg-slate-50 px-3 py-2.5">
                        <p className="text-[11px] text-slate-500">Staff Members</p>
                        <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#0F2942]">
                          {props.staff.length}
                        </p>
                      </div>
                      <div className="rounded-lg bg-slate-50 px-3 py-2.5">
                        <p className="text-[11px] text-slate-500">Active Readers</p>
                        <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#0F2942]">
                          {props.readers.filter((r) => r.approved).length}
                          <span className="ml-1 text-[11px] font-normal text-slate-400">
                            / {props.readers.length}
                          </span>
                        </p>
                      </div>
                    </div>
                  </div>
                </AdminSectionCard>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <AdminSectionCard
                  title="Quick Actions"
                  subtitle="Jump straight into your daily operations"
                  icon={LayoutDashboard}
                  style={{ transitionDelay: '150ms' }}
                  className={`transition-[opacity,translate] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:translate-none motion-reduce:opacity-100 ${
                    moduleEntered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
                  }`}
                >
                  {quickActions.length > 0 ? (
                    <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                      {quickActions.map((action, idx) => {
                        const ActionIcon = action.icon;
                        return (
                          <button
                            key={action.key}
                            type="button"
                            onClick={() => {
                              setActiveKey(action.key);
                              props.onTrackModule(action.key);
                            }}
                            style={{ transitionDelay: `${160 + idx * 35}ms` }}
                            className={`group flex min-h-[60px] items-start gap-3 rounded-xl border border-slate-200/90 bg-slate-50/60 p-3.5 text-left transition-[opacity,translate,border-color,background-color,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#0F2942]/35 hover:bg-white hover:shadow-xs cursor-pointer motion-reduce:transition-none motion-reduce:translate-none motion-reduce:opacity-100 ${
                              moduleEntered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1.5'
                            }`}
                          >
                            <span
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#0F2942] ring-1 ring-slate-200 transition-colors group-hover:bg-[#0F2942] group-hover:text-amber-200 group-hover:ring-[#0F2942]"
                              aria-hidden="true"
                            >
                              <ActionIcon className="h-4 w-4" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1">
                                <p className="font-semibold text-[#0F2942] truncate">{action.title}</p>
                                <ChevronRight
                                  className="h-3.5 w-3.5 shrink-0 text-slate-300 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#0F2942]"
                                  aria-hidden="true"
                                />
                              </div>
                              <p className="mt-0.5 text-[11px] text-slate-500 truncate">{action.description}</p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <EmptyStateCard
                      compact
                      icon={LayoutDashboard}
                      title="All set to get started"
                      subtitle="Use the navigation menu on the left to open your assigned school modules."
                    />
                  )}
                </AdminSectionCard>

                <AdminSectionCard
                  title="Notifications & Access"
                  subtitle="Important school updates and sign-in requests, in one place"
                  icon={Bell}
                  action={
                    canAccessModule(effectiveRole, effectiveApproval, 'audit') ? (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveKey('audit');
                          props.onTrackModule('audit');
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#0F2942] transition-colors hover:bg-slate-100 cursor-pointer"
                      >
                        Manage users
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : undefined
                  }
                  style={{ transitionDelay: '185ms' }}
                  className={`transition-[opacity,translate] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:translate-none motion-reduce:opacity-100 ${
                    moduleEntered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
                  }`}
                >
                  <div className="space-y-3 text-xs">
                    <div className="flex items-start gap-3 rounded-xl border border-slate-200/90 bg-slate-50/60 p-3.5">
                      <span
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#0F2942] ring-1 ring-slate-200"
                        aria-hidden="true"
                      >
                        <Bell className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-[#0F2942]">Check the bell at the top</p>
                        <p className="mt-0.5 leading-snug text-slate-600">
                          New sign-ins waiting for a role, role or access changes, fee payments,
                          attendance alerts, marks, and notices appear there. Unread items stay
                          saved in the notification history until you open them.
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-xl bg-slate-50 px-3.5 py-3">
                        <p className="text-[11px] text-slate-500">Sign-ins waiting for review</p>
                        <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#0F2942]">
                          {props.users.filter((u) => u.approvalStatus === 'pending_review').length}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                          {canAccessModule(effectiveRole, effectiveApproval, 'audit')
                            ? 'Assign a role from Users & Notifications so they can start.'
                            : 'An admin assigns their role before they can start.'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-slate-50 px-3.5 py-3">
                        <p className="text-[11px] font-medium text-slate-700">Browser alerts</p>
                        <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                          Open the bell and choose Enable to get instant alerts on this device,
                          where the browser and school setup support them. In-app notifications
                          work either way.
                        </p>
                      </div>
                    </div>
                  </div>
                </AdminSectionCard>
              </div>
            </div>
          )}

          {currentModule === 'cms' && (
            <CmsManagerModule
              items={props.content}
              schoolId={props.settings.schoolId}
              settings={props.settings}
              classes={props.classes}
              inventory={props.inventory}
              userRole={effectiveRole}
              toppers={props.toppers}
              studentCount={props.students.length}
              classCount={props.classes.length}
              onAddItem={props.onAddContent}
              onUpdateItem={props.onUpdateContentItem}
              onUpdateItems={props.onUpdateContent}
              onDeleteItem={props.onDeleteContent}
              onAddInventory={props.onAddInventory}
              onUpdateInventory={props.onUpdateInventory}
              onDeleteInventory={props.onDeleteInventory}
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
              classes={props.classes}
              inventory={props.inventory}
              bills={props.bills}
              sectionsEnabled={areSectionsEnabled(props.settings)}
              inventoryEnabled={props.settings.websiteConfig?.inventoryEnabled === true}
              currentUserRole={effectiveRole}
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
