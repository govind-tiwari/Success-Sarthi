'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicWebsite } from './components/PublicWebsite';
import { OfflineIndicator } from './components/PWAInstallButton';
import { SchoolLogoLoader } from './components/ui/SchoolLogoLoader';
import { getBackendAdapter, type AppUser } from './lib/backend';
import { getPublicEnvironment } from './lib/config/environment';
import {
  changeLocalStudentPassword,
  ensureLocalStudentCredential,
  resetLocalStudentPassword,
  verifyLocalStudentLogin,
} from './lib/auth/localStudentAuth';
import {
  allocateNextStudentId,
  appendAuditLog,
  deleteErpRecord,
  fetchSyncVersion,
  invalidateSnapshotCache,
  loadAllErpData,
  persistSchoolSettings,
  recordActivity,
  resetErpSnapshot,
  syncUserProfile,
  upsertErpRecord,
  upsertErpRecords,
} from './lib/db/provider';
import { areSectionsEnabled, computeToppers, downloadJsonFile, formatClassLabel, newRecordId } from './lib/erpHelpers';
import { mergeAuthoritativeRecord } from './lib/snapshotMerge';
import {
  OWN_SAVE_REFETCH_DEBOUNCE_MS,
  PUBLIC_VERSION_POLL_MS,
  STAFF_VERSION_POLL_MS,
  STUDENT_VERSION_POLL_MS,
  SYNC_FOCUS_COOLDOWN_MS,
  syncVersionChanged,
} from './lib/sync/realtime';
import {
  DEFAULT_WEBSITE_CONFIG,
  INITIAL_ACADEMICS,
  INITIAL_ADMISSIONS,
  INITIAL_ATTENDANCE,
  INITIAL_AUDIT,
  INITIAL_BILLS,
  INITIAL_CLASSES,
  INITIAL_CONTENT,
  INITIAL_HOLIDAYS,
  INITIAL_INVENTORY,
  INITIAL_NOTICES,
  INITIAL_READERS,
  INITIAL_SETTINGS,
  INITIAL_STAFF,
  INITIAL_STUDENTS,
} from './lib/seedData';
import type {
  AcademicItem,
  AdmissionRecord,
  AttendanceEvent,
  AuditEntry,
  CardReaderDevice,
  ErpCollectionKey,
  ErpSnapshot,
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
  WebsiteConfig,
  WebsiteSnapshotVersion,
} from './types/erp';

const IMPERSONATION_TOKEN_STORAGE_KEY = 'ss_impersonation_token';
const STAFF_SESSION_FLAG_KEY = 'ss_has_staff_session';
const LAST_VIEW_STORAGE_KEY = 'ss_last_view';

type LastPortalView = 'portal' | 'student_portal';

export interface InitialPublicData {
  settings?: Partial<SchoolSettings>;
  items?: PublicContentItem[];
  classes?: { id: string; name: string; section: string; monthlyFee?: number }[];
  notices?: NoticeRecord[];
  toppers?: { overall: PublicTopper | null; byClass: PublicTopper[] };
  studentCount?: number;
  classCount?: number;
}

export interface AppProps {
  initialPublicData?: InitialPublicData | null;
}

function readStoredLastView(): LastPortalView | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage?.getItem(LAST_VIEW_STORAGE_KEY);
    return val === 'portal' || val === 'student_portal' ? val : null;
  } catch {
    return null;
  }
}

function writeStoredLastView(next: LastPortalView | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (next) {
      window.localStorage?.setItem(LAST_VIEW_STORAGE_KEY, next);
    } else {
      window.localStorage?.removeItem(LAST_VIEW_STORAGE_KEY);
    }
  } catch {
    // ignore storage restrictions
  }
}

const ViewLoadingOverlay: React.FC<{ label: string }> = ({ label }) => (
  <div className="flex min-h-screen items-center justify-center bg-[#F8F9FA] p-6">
    <SchoolLogoLoader size="md" label={label} />
  </div>
);

const PortalWorkspace = dynamic(
  () => import('./components/PortalWorkspace').then((m) => m.PortalWorkspace),
  { ssr: false, loading: () => <ViewLoadingOverlay label="Loading portal workspace…" /> }
);
const StudentPortalView = dynamic(
  () => import('./components/StudentPortalView').then((m) => m.StudentPortalView),
  { ssr: false, loading: () => <ViewLoadingOverlay label="Loading student portal…" /> }
);
const PortalLoginModal = dynamic(
  () => import('./components/PortalLoginModal').then((m) => m.PortalLoginModal),
  { ssr: false }
);
const ForcePasswordResetScreen = dynamic(
  () => import('./components/PortalLoginModal').then((m) => m.ForcePasswordResetScreen),
  { ssr: false, loading: () => <ViewLoadingOverlay label="Loading password reset…" /> }
);

function readStoredImpersonationToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.sessionStorage?.getItem(IMPERSONATION_TOKEN_STORAGE_KEY);
    const trimmed = val?.trim() || '';
    return trimmed || null;
  } catch {
    return null;
  }
}

function writeStoredImpersonationToken(token: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (token && token.trim()) {
      window.sessionStorage?.setItem(IMPERSONATION_TOKEN_STORAGE_KEY, token.trim());
    } else {
      window.sessionStorage?.removeItem(IMPERSONATION_TOKEN_STORAGE_KEY);
    }
    return true;
  } catch {
    return false;
  }
}

function hasReturningStaffSessionFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage?.getItem(STAFF_SESSION_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

function setReturningStaffSessionFlag(active: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (active) {
      window.localStorage?.setItem(STAFF_SESSION_FLAG_KEY, '1');
    } else {
      window.localStorage?.removeItem(STAFF_SESSION_FLAG_KEY);
    }
  } catch {
    // ignore storage restrictions
  }
}

async function getLazyFirebaseAuthHeaders(options?: {
  includeImpersonation?: boolean;
}): Promise<Record<string, string>> {
  const { getFirebaseAuthHeaders } = await import('./lib/backend/providers/firebase/auth');
  return getFirebaseAuthHeaders(options);
}

interface StudentAuthSession {
  studentId: string;
  loginId: string;
  mustChangePassword: boolean;
  source: 'server' | 'local';
  remoteData?: {
    student: StudentRecord;
    sectionsEnabled?: boolean;
    attendance: AttendanceEvent[];
    bills: FeeBill[];
    notices: NoticeRecord[];
    academics: AcademicItem[];
    holidays: HolidayEvent[];
  };
}

export default function App({ initialPublicData = null }: AppProps = {}) {
  const envConfig = useMemo(() => getPublicEnvironment(), []);
  const adapter = useMemo(() => getBackendAdapter(), []);
  // True for both Supabase UAT and AWS Amplify Gen 3 PostgreSQL production mode
  const isServerApiBackend = adapter.kind === 'supabase' || Boolean(envConfig.usePostgresApi);
  const activeSchoolIdRef = useRef<string>(envConfig.schoolId);

  const [view, setView] = useState<'website' | 'portal' | 'student_portal'>('website');
  const [restoringPortalView, setRestoringPortalView] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const hasSession =
      hasReturningStaffSessionFlag() || Boolean(readStoredImpersonationToken());
    const lastView = readStoredLastView();
    return hasSession && (lastView === 'portal' || lastView === 'student_portal');
  });
  const [user, setUser] = useState<AppUser | null>(null);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [studentSession, setStudentSession] = useState<StudentAuthSession | null>(null);
  const [showStudentPasswordChange, setShowStudentPasswordChange] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [roleSyncing, setRoleSyncing] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [impersonationSession, setImpersonationSession] = useState<ImpersonationSessionRecord | null>(null);
  const [impersonatedStudentMode, setImpersonatedStudentMode] = useState(false);

  const [settings, setSettings] = useState<SchoolSettings>(() => ({
    ...INITIAL_SETTINGS,
    ...(initialPublicData?.settings ?? {}),
    schoolId: initialPublicData?.settings?.schoolId || envConfig.schoolId,
    dbProvider: envConfig.backendProvider === 'aws' ? 'aws-amplify' : 'postgres-rest',
  }));
  const [content, setContent] = useState<PublicContentItem[]>(() => {
    if (Array.isArray(initialPublicData?.items)) {
      return initialPublicData.items;
    }
    return adapter.kind === 'local' ? INITIAL_CONTENT : [];
  });
  const [classes, setClasses] = useState<SchoolClass[]>(() => {
    if (Array.isArray(initialPublicData?.classes)) {
      return initialPublicData.classes.map((c) => ({
        id: c.id,
        schoolId: envConfig.schoolId,
        name: c.name,
        section: c.section,
        capacity: null,
        classTeacherId: '',
        teacherName: '',
        coTeachers: [],
        monthlyFee: typeof (c as { monthlyFee?: number }).monthlyFee === 'number' ? (c as { monthlyFee?: number }).monthlyFee! : 0,
        studentCount: 0,
      }));
    }
    return adapter.kind === 'local' ? INITIAL_CLASSES : [];
  });
  const [students, setStudents] = useState<StudentRecord[]>(() => (adapter.kind === 'local' ? INITIAL_STUDENTS : []));
  const [staff, setStaff] = useState<StaffRecord[]>(() => (adapter.kind === 'local' ? INITIAL_STAFF : []));
  const [admissions, setAdmissions] = useState<AdmissionRecord[]>(() => (adapter.kind === 'local' ? INITIAL_ADMISSIONS : []));
  const [readers, setReaders] = useState<CardReaderDevice[]>(() => (adapter.kind === 'local' ? INITIAL_READERS : []));
  const [attendanceEvents, setAttendanceEvents] = useState<AttendanceEvent[]>(() => (adapter.kind === 'local' ? INITIAL_ATTENDANCE : []));
  const [inventory, setInventory] = useState<InventoryItem[]>(() => (adapter.kind === 'local' ? INITIAL_INVENTORY : []));
  const [bills, setBills] = useState<FeeBill[]>(() => (adapter.kind === 'local' ? INITIAL_BILLS : []));
  const [notices, setNotices] = useState<NoticeRecord[]>(() => {
    if (Array.isArray(initialPublicData?.notices)) return initialPublicData.notices;
    return adapter.kind === 'local' ? INITIAL_NOTICES : [];
  });
  const [academics, setAcademics] = useState<AcademicItem[]>(() => (adapter.kind === 'local' ? INITIAL_ACADEMICS : []));
  const [holidays, setHolidays] = useState<HolidayEvent[]>(() => (adapter.kind === 'local' ? INITIAL_HOLIDAYS : []));
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>(() => (adapter.kind === 'local' ? INITIAL_AUDIT : []));
  const [users, setUsers] = useState<UserProfileRecord[]>([]);
  const [publicOverview, setPublicOverview] = useState<{
    toppers: { overall: PublicTopper | null; byClass: PublicTopper[] };
    studentCount: number;
    classCount: number;
  } | null>(() => {
    if (!initialPublicData) return null;
    if (
      initialPublicData.toppers ||
      typeof initialPublicData.studentCount === 'number' ||
      typeof initialPublicData.classCount === 'number'
    ) {
      return {
        toppers: initialPublicData.toppers ?? { overall: null, byClass: [] },
        studentCount: initialPublicData.studentCount ?? 0,
        classCount: initialPublicData.classCount ?? 0,
      };
    }
    return null;
  });

  const syncedUserRef = useRef<string | null>(null);
  const authListenerUnsubRef = useRef<(() => void) | null>(null);
  const pendingPortalAfterSignInRef = useRef(false);
  const snapshotInFlightRef = useRef<{ schoolId: string; promise: Promise<void> } | null>(null);
  // Settings form edits are local-only until Save (onUpdateSettings is
  // setSettings), so a snapshot poll must not revert typing. Track the
  // last authoritative settings + a mirror of current settings and
  // three-way merge on hydrate (see lib/snapshotMerge).
  const settingsRef = useRef(settings);
  const lastAuthoritativeSettingsRef = useRef<SchoolSettings | null>(null);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  const studentRefreshInFlightRef = useRef<Promise<boolean> | null>(null);
  const lastSyncAtRef = useRef<number>(0);
  const syncVersionRef = useRef<string | null>(null);
  const pendingMutationsRef = useRef(0);
  const ownSaveRefetchTimerRef = useRef<number>(0);
  const hydrateSnapshotRef = useRef<((schoolId?: string) => Promise<void>) | null>(null);
  const superAdminSnapshotRef = useRef<{
    view: 'website' | 'portal' | 'student_portal';
    schoolId: string;
    settings: SchoolSettings;
    content: PublicContentItem[];
    classes: SchoolClass[];
    students: StudentRecord[];
    staff: StaffRecord[];
    admissions: AdmissionRecord[];
    readers: CardReaderDevice[];
    attendanceEvents: AttendanceEvent[];
    inventory: InventoryItem[];
    bills: FeeBill[];
    notices: NoticeRecord[];
    academics: AcademicItem[];
    holidays: HolidayEvent[];
    auditLogs: AuditEntry[];
    users: UserProfileRecord[];
  } | null>(null);
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashStatus = useCallback((msg: string, durationMs = 3000) => {
    setSaveStatus(msg);
    if (statusTimer.current) clearTimeout(statusTimer.current);
    statusTimer.current = setTimeout(() => setSaveStatus(null), durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimer.current) clearTimeout(statusTimer.current);
    };
  }, []);

  const syncAdapterSchoolId = useCallback(
    (schoolId: string) => {
      activeSchoolIdRef.current = schoolId;
      if (
        'setActiveSchoolId' in adapter &&
        typeof (adapter as { setActiveSchoolId?: (id: string) => void }).setActiveSchoolId === 'function'
      ) {
        (adapter as { setActiveSchoolId: (id: string) => void }).setActiveSchoolId(schoolId);
      }
    },
    [adapter]
  );

  const applyLocalUserProfile = (currentUser: AppUser, targets: string[], isSignIn: boolean) => {
    const nowIso = new Date().toISOString();
    setUsers((prev) => {
      const idx = prev.findIndex((u) => u.id === currentUser.id);
      const existing = idx >= 0 ? prev[idx] : null;
      const mergedTargets = Array.from(new Set([...(existing?.syncedTo ?? []), ...targets]));
      const next: UserProfileRecord = {
        id: currentUser.id,
        schoolId: settings.schoolId,
        email: currentUser.email,
        displayName: currentUser.displayName || currentUser.email || 'Signed-in User',
        emailVerified: Boolean(currentUser.emailVerified),
        role: currentUser.role,
        authProvider: currentUser.provider,
        loginCount: (existing?.loginCount ?? 0) + (isSignIn ? 1 : 0),
        lastLoginAt: isSignIn ? nowIso : (existing?.lastLoginAt ?? nowIso),
        syncedTo: mergedTargets,
      };
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = next;
        return copy;
      }
      return [next, ...prev];
    });
  };

  const syncSignedInUser = (currentUser: AppUser, isSignIn: boolean) => {
    setRoleSyncing(true);
    const applyResolvedUser = (
      resolvedRole?: string,
      resolvedApproval?: 'pending_review' | 'approved' | 'suspended',
      targets: string[] = []
    ) => {
      const mergedUser: AppUser = {
        ...currentUser,
        role: (resolvedRole as AppUser['role']) || currentUser.role,
        approvalStatus: resolvedApproval ?? currentUser.approvalStatus,
      };
      setUser(mergedUser);
      const label = targets.length ? targets.join(', ') : adapter.kind;
      applyLocalUserProfile(mergedUser, targets.length ? targets : [adapter.kind], isSignIn);
      if (isSignIn) {
        if (mergedUser.approvalStatus === 'pending_review' || mergedUser.approvalStatus === 'suspended') {
          pendingPortalAfterSignInRef.current = false;
          writeStoredLastView(null);
          setRestoringPortalView(false);
          setView('website');
          flashStatus('Signed in — waiting for Owner/Admin role assignment');
        } else if (mergedUser.approvalStatus === 'approved') {
          if (pendingPortalAfterSignInRef.current) {
            pendingPortalAfterSignInRef.current = false;
            writeStoredLastView('portal');
            setRestoringPortalView(false);
            setView('portal');
          } else if (readStoredLastView() === 'portal' && !readStoredImpersonationToken()) {
            setRestoringPortalView(false);
            setView('portal');
          }
          flashStatus(`Synced profile to ${label}`);
        } else {
          if (pendingPortalAfterSignInRef.current) {
            pendingPortalAfterSignInRef.current = false;
            writeStoredLastView('portal');
            setRestoringPortalView(false);
            setView('portal');
          } else if (readStoredLastView() === 'portal' && !readStoredImpersonationToken()) {
            setRestoringPortalView(false);
            setView('portal');
          }
          flashStatus(`Synced profile to ${label}`);
        }
      }
    };

    if (isServerApiBackend) {
      import('./lib/db/sync')
        .then(({ syncUserProfileWithMeta }) =>
          syncUserProfileWithMeta(settings.schoolId, currentUser, isSignIn)
        )
        .then((meta) => applyResolvedUser(meta.role, meta.approvalStatus, meta.syncedTo))
        .catch((err) => console.warn('User profile sync skipped:', err))
        .finally(() => setRoleSyncing(false));
    } else {
      syncUserProfile(currentUser, isSignIn)
        .then((targets) => applyResolvedUser(currentUser.role, currentUser.approvalStatus, targets))
        .catch((err) => console.warn('User profile sync skipped:', err))
        .finally(() => setRoleSyncing(false));
    }

    if (isSignIn) {
      recordActivity({
        actorUid: currentUser.id,
        actorEmail: currentUser.email,
        actorName: currentUser.displayName || currentUser.email || 'Signed-in User',
        actorRole: currentUser.role,
        authProvider: currentUser.provider,
        eventType: 'auth_sign_in',
        action: 'SIGN_IN',
        entityType: 'user',
        entityId: currentUser.id,
        reason: `Signed in via ${currentUser.provider}`,
      }).catch((err) => console.warn('Sign-in activity sync skipped:', err));
    }
  };

  // After our own save succeeds, refetch authoritatively (debounced, and
  // only once no optimistic mutations are in flight) instead of trusting
  // the optimistic copy. Server normalization/CAS revisions then replace
  // local state; a conflict/failure rolls back to server truth.
  const scheduleAuthoritativeRefetch = () => {
    window.clearTimeout(ownSaveRefetchTimerRef.current);
    ownSaveRefetchTimerRef.current = window.setTimeout(() => {
      if (pendingMutationsRef.current > 0) {
        scheduleAuthoritativeRefetch();
        return;
      }
      invalidateSnapshotCache();
      syncVersionRef.current = null;
      void hydrateSnapshotRef.current?.();
    }, OWN_SAVE_REFETCH_DEBOUNCE_MS);
  };

  const persistOne = async <T extends { id: string }>(collection: ErpCollectionKey, record: T, label: string): Promise<void> => {
    if (!hydrated) return;
    pendingMutationsRef.current += 1;
    await upsertErpRecord(collection, record)
      .then(() => {
        flashStatus(`Saved ${label}`);
        scheduleAuthoritativeRefetch();
      })
      .catch((err) => {
        console.error(`Failed saving ${collection}:`, err);
        flashStatus(`Save error (${label}): ${err instanceof Error ? err.message : 'Please retry'}`);
        // Roll optimistic state back to the shared server truth.
        invalidateSnapshotCache();
        void hydrateSnapshot();
      })
      .finally(() => {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      });
  };

  const persistMany = <T extends { id: string }>(collection: ErpCollectionKey, records: T[], label: string) => {
    if (!hydrated || !records.length) return;
    pendingMutationsRef.current += 1;
    upsertErpRecords(collection, records)
      .then(() => {
        flashStatus(`Saved ${label}`);
        scheduleAuthoritativeRefetch();
      })
      .catch((err) => {
        console.error(`Failed saving ${collection}:`, err);
        flashStatus(`Save error (${label}): ${err instanceof Error ? err.message : 'Please retry'}`);
        invalidateSnapshotCache();
        void hydrateSnapshot();
      })
      .finally(() => {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      });
  };

  const hydrateSnapshot = useCallback(
    async (overrideSchoolId?: string) => {
      const targetSchoolId = overrideSchoolId || activeSchoolIdRef.current || envConfig.schoolId;
      if (
        snapshotInFlightRef.current &&
        snapshotInFlightRef.current.schoolId === targetSchoolId
      ) {
        return snapshotInFlightRef.current.promise;
      }

      lastSyncAtRef.current = Date.now();
      const promise = (async () => {
        try {
          let snap: ErpSnapshot;
          if (isServerApiBackend && targetSchoolId !== envConfig.schoolId) {
            const headers = await getLazyFirebaseAuthHeaders();
            const res = await fetch(
              `/api/uat/erp?schoolId=${encodeURIComponent(targetSchoolId)}`,
              { headers, cache: 'no-store' }
            );
            if (res.ok) {
              snap = (await res.json()) as ErpSnapshot;
            } else {
              snap = await loadAllErpData();
            }
          } else {
            snap = await loadAllErpData();
          }
          const localSettings = settingsRef.current;
          const lastAuthoritative = lastAuthoritativeSettingsRef.current;
          lastAuthoritativeSettingsRef.current = snap.settings;
          setSettings(
            !lastAuthoritative || snap.settings.schoolId !== localSettings.schoolId
              ? snap.settings
              : mergeAuthoritativeRecord(
                  lastAuthoritative as unknown as Record<string, unknown>,
                  localSettings as unknown as Record<string, unknown>,
                  snap.settings as unknown as Record<string, unknown>,
                ) as unknown as SchoolSettings,
          );
          setContent(snap.content);
          setClasses(snap.classes);
          setStudents(snap.students);
          setStaff(snap.staff);
          setAdmissions(snap.admissions);
          setReaders(snap.readers);
          setAttendanceEvents(snap.attendance);
          setInventory(snap.inventory);
          setBills(snap.bills);
          setNotices(snap.notices);
          setAcademics(snap.academics);
          setHolidays(snap.holidays);
          setAuditLogs(snap.audit_logs);
          setUsers(snap.users ?? []);
          setHydrated(true);
        } catch (err) {
          console.warn('Hydration warning, falling back to seed state:', err);
          setHydrated(true);
        }
      })();

      snapshotInFlightRef.current = { schoolId: targetSchoolId, promise };
      try {
        await promise;
      } finally {
        if (snapshotInFlightRef.current?.promise === promise) {
          snapshotInFlightRef.current = null;
        }
      }
    },
    [adapter.kind, envConfig.schoolId]
  );

  hydrateSnapshotRef.current = hydrateSnapshot;

  const removeOne = (
    collection: ErpCollectionKey,
    id: string,
    label: string,
    onRollback?: () => void
  ) => {
    if (!hydrated) {
      onRollback?.();
      flashStatus(`Still loading campus data — please retry deleting ${label}`, 5000);
      return;
    }
    pendingMutationsRef.current += 1;
    deleteErpRecord(collection, id)
      .then(() => {
        flashStatus(`Deleted ${label}`);
        scheduleAuthoritativeRefetch();
      })
      .catch((err) => {
        console.error(`Failed deleting ${collection}:`, err);
        onRollback?.();
        flashStatus(
          `Delete failed (${label}): ${err instanceof Error ? err.message : 'Please retry'}`,
          6000
        );
        invalidateSnapshotCache();
        void hydrateSnapshot();
      })
      .finally(() => {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      });
  };

  const refreshPublicOverview = useCallback(async () => {
    if (!isServerApiBackend) return;
    try {
      const res = await fetch(
        `/api/uat/erp?collection=public_overview&schoolId=${encodeURIComponent(envConfig.schoolId)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        settings?: SchoolSettings;
        items?: PublicContentItem[];
        classes?: { id: string; name: string; section: string; monthlyFee?: number }[];
        notices?: NoticeRecord[];
        toppers?: { overall: PublicTopper | null; byClass: PublicTopper[] };
        studentCount?: number;
        classCount?: number;
      } | null;
      if (!data) return;
      if (data.settings) {
        const publicSettings = data.settings;
        setSettings((prev) => ({
          ...prev,
          ...publicSettings,
          // Explicit empty must clear a removed logo, not keep the stale one.
          schoolLogoUrl: publicSettings.schoolLogoUrl ?? '',
          schoolLogoKey: publicSettings.schoolLogoKey ?? '',
        }));
      }
      if (Array.isArray(data.items)) setContent(data.items);
      if (Array.isArray(data.classes)) {
        setClasses(
          data.classes.map((c) => ({
            id: c.id,
            schoolId: envConfig.schoolId,
            name: c.name,
            section: c.section,
            capacity: null,
            classTeacherId: '',
            teacherName: '',
            coTeachers: [],
            monthlyFee: typeof c.monthlyFee === 'number' ? c.monthlyFee : 0,
            studentCount: 0,
          }))
        );
      }
      if (Array.isArray(data.notices)) setNotices(data.notices);
      if (data.toppers) {
        setPublicOverview({
          toppers: data.toppers,
          studentCount: data.studentCount ?? 0,
          classCount: data.classCount ?? 0,
        });
      }
    } catch {
      // keep existing state when offline
    }
  }, [adapter.kind, envConfig.schoolId]);

  const hydrateTargetSchoolSettings = useCallback(
    async (targetSchoolId: string) => {
      if (!targetSchoolId || targetSchoolId === envConfig.schoolId) return;
      if (!isServerApiBackend) return;
      try {
        const headers = await getLazyFirebaseAuthHeaders();
        const res = await fetch(
          `/api/uat/erp?collection=settings&schoolId=${encodeURIComponent(targetSchoolId)}`,
          { headers, cache: 'no-store' }
        );
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as { settings?: SchoolSettings } | null;
        if (data?.settings) {
          setSettings((prev) => ({ ...prev, ...data.settings }));
        }
      } catch {
        // keep existing metadata if offline
      }
    },
    [adapter.kind, envConfig.schoolId]
  );

  const attachAuthListener = useCallback(() => {
    if (authListenerUnsubRef.current) return;
    try {
      authListenerUnsubRef.current = adapter.onAuthChange((currentUser) => {
        if (!currentUser) {
          setUser(null);
          setRoleSyncing(false);
          syncedUserRef.current = null;
          pendingPortalAfterSignInRef.current = false;
          setReturningStaffSessionFlag(false);
          writeStoredLastView(null);
          writeStoredImpersonationToken(null);
          setRestoringPortalView(false);
          setImpersonationSession(null);
          setImpersonatedStudentMode(false);
          superAdminSnapshotRef.current = null;
          syncAdapterSchoolId(envConfig.schoolId);
          return;
        }
        setReturningStaffSessionFlag(true);
        const storedLastView = readStoredLastView();
        if (syncedUserRef.current !== currentUser.id) {
          setRoleSyncing(true);
          setUser(currentUser);
          syncedUserRef.current = currentUser.id;
          syncSignedInUser(currentUser, true);
          void hydrateSnapshot();

          const storedImpToken = readStoredImpersonationToken();
          if (storedImpToken && isServerApiBackend) {
            void getLazyFirebaseAuthHeaders()
              .then((headers) =>
                fetch('/api/super-admin/impersonate', { headers, cache: 'no-store' })
              )
              .then((res) => (res.ok ? res.json() : null))
              .then(
                (
                  data: {
                    activeSession?: ImpersonationSessionRecord | null;
                  } | null
                ) => {
                  const activeSess = data?.activeSession ?? null;
                  if (!activeSess) {
                    writeStoredImpersonationToken(null);
                    setImpersonationSession(null);
                    setImpersonatedStudentMode(false);
                    setRestoringPortalView(false);
                    return;
                  }
                  setImpersonationSession(activeSess);
                  syncAdapterSchoolId(activeSess.schoolId);
                  if (activeSess.targetUserType === 'student') {
                    setImpersonatedStudentMode(true);
                    void Promise.all([
                      hydrateTargetSchoolSettings(activeSess.schoolId),
                      loadRemoteStudentPortalData(
                        activeSess.targetUserId,
                        activeSess.targetUserId
                      ),
                    ]).then(([, ok]) => {
                      setRestoringPortalView(false);
                      if (ok) {
                        writeStoredLastView('student_portal');
                        setView('student_portal');
                      }
                    });
                  } else {
                    setImpersonatedStudentMode(false);
                    void hydrateSnapshot(activeSess.schoolId).then(() => {
                      setRestoringPortalView(false);
                      writeStoredLastView('portal');
                      setView('portal');
                    });
                  }
                }
              )
              .catch(() => {
                writeStoredImpersonationToken(null);
                setRestoringPortalView(false);
              });
          } else if (storedLastView === 'portal') {
            void hydrateSnapshot().finally(() => {
              setRestoringPortalView(false);
              setView('portal');
            });
          } else {
            setRestoringPortalView(false);
          }
        }
      });
    } catch (error) {
      console.warn('Backend auth listener unavailable in current setup:', error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adapter, envConfig.schoolId, hydrateSnapshot, hydrateTargetSchoolSettings, syncAdapterSchoolId]);

  const hasInitialPublicData = useMemo(
    () =>
      Boolean(
        initialPublicData &&
          (Array.isArray(initialPublicData.items) ||
            Array.isArray(initialPublicData.classes) ||
            Array.isArray(initialPublicData.notices) ||
            initialPublicData.toppers)
      ),
    [initialPublicData]
  );

  // Defer Firebase Auth initialization on public `/` unless a returning session flag or impersonation token exists
  useEffect(() => {
    const shouldRestoreSession =
      hasReturningStaffSessionFlag() ||
      Boolean(readStoredImpersonationToken());

    let restoreTimeout: ReturnType<typeof setTimeout> | null = null;
    if (shouldRestoreSession) {
      if (readStoredLastView() === 'portal' || readStoredLastView() === 'student_portal') {
        restoreTimeout = setTimeout(() => {
          setRestoringPortalView(false);
        }, 8000);
      }
      if (adapter.kind !== 'local') {
        void import('./lib/backend/providers/firebase/auth')
          .then(() => attachAuthListener())
          .catch((error) => {
            console.warn('Deferred Firebase Auth load failed:', error);
            setRestoringPortalView(false);
          });
      } else {
        attachAuthListener();
      }
      void hydrateSnapshot();
      if (!hasInitialPublicData) {
        void refreshPublicOverview();
      }
    } else if (adapter.kind === 'local') {
      void hydrateSnapshot();
      void refreshPublicOverview();
    } else if (hasInitialPublicData) {
      setHydrated(true);
    } else {
      void refreshPublicOverview().finally(() => setHydrated(true));
    }

    return () => {
      if (restoreTimeout) clearTimeout(restoreTimeout);
      if (authListenerUnsubRef.current) {
        authListenerUnsubRef.current();
        authListenerUnsubRef.current = null;
      }
    };
  }, [adapter.kind, attachAuthListener, hasInitialPublicData, hydrateSnapshot, refreshPublicOverview]);

  const handleSignIn = async () => {
    setAuthError(null);
    setAuthLoading(true);
    pendingPortalAfterSignInRef.current = true;
    try {
      if (adapter.kind !== 'local') {
        await import('./lib/backend/providers/firebase/auth');
      }
      attachAuthListener();
      const signedIn = await adapter.signIn();
      if (signedIn) {
        setReturningStaffSessionFlag(true);
        setStudentSession(null);
        setLoginModalOpen(false);
        if (syncedUserRef.current !== signedIn.id) {
          setRoleSyncing(true);
          setUser(signedIn);
          syncedUserRef.current = signedIn.id;
          syncSignedInUser(signedIn, true);
          void hydrateSnapshot();
        } else {
          setUser(signedIn);
        }
        // Only jump to portal immediately if already approved; otherwise wait for /api/sync/user-event resolution
        if (signedIn.approvalStatus === 'approved') {
          pendingPortalAfterSignInRef.current = false;
          writeStoredLastView('portal');
          setRestoringPortalView(false);
          setView('portal');
        }
      }
    } catch (err) {
      pendingPortalAfterSignInRef.current = false;
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed. Please try again.';
      console.error('Sign-In failed:', err);
      setAuthError(msg);
    } finally {
      setAuthLoading(false);
    }
  };

  const loadRemoteStudentPortalData = useCallback(async (loginIdFallback: string, studentIdFallback: string) => {
    if (studentRefreshInFlightRef.current) {
      return studentRefreshInFlightRef.current;
    }
    lastSyncAtRef.current = Date.now();
    const promise = (async () => {
      const headers = await getLazyFirebaseAuthHeaders();
      const res = await fetch('/api/auth/student/me', { headers, cache: 'no-store' });
      const data = (await res.json().catch(() => null)) as {
        authenticated?: boolean;
        mustChangePassword?: boolean;
        student?: StudentRecord;
        attendance?: AttendanceEvent[];
        bills?: FeeBill[];
        notices?: NoticeRecord[];
        academics?: AcademicItem[];
        holidays?: HolidayEvent[];
        sectionsEnabled?: boolean;
      } | null;
      if (res.ok && data?.authenticated && !data.mustChangePassword && data.student) {
        setStudentSession({
          studentId: data.student.id,
          loginId: data.student.loginId,
          mustChangePassword: false,
          source: 'server',
          remoteData: {
            student: data.student,
            sectionsEnabled: data.sectionsEnabled,
            attendance: data.attendance ?? [],
            bills: data.bills ?? [],
            notices: data.notices ?? [],
            academics: data.academics ?? [],
            holidays: data.holidays ?? [],
          },
        });
        return true;
      }
      if (res.ok && data?.authenticated && data.mustChangePassword) {
        setStudentSession({
          studentId: studentIdFallback,
          loginId: loginIdFallback,
          mustChangePassword: true,
          source: 'server',
        });
        return true;
      }
      return false;
    })();
    studentRefreshInFlightRef.current = promise;
    try {
      return await promise;
    } finally {
      if (studentRefreshInFlightRef.current === promise) {
        studentRefreshInFlightRef.current = null;
      }
    }
  }, []);

  // Version-checked background sync for every audience (see
  // lib/sync/realtime for exact latency; this is polling, not push):
  // staff/teacher/admin probe every 10s, public/student every 15s, only
  // while visible; focus/visibility/online probes immediately. A changed
  // version triggers the authoritative refetch for that audience.
  useEffect(() => {
    if (!isServerApiBackend) return;
    const isStaffActive = Boolean(user) && !impersonatedStudentMode;
    const isStudentActive =
      Boolean(studentSession) &&
      studentSession?.source === 'server' &&
      view === 'student_portal';
    const isPublicActive = !user && !studentSession && view === 'website';
    if (!isStaffActive && !isStudentActive && !isPublicActive) return;

    const intervalMs = isStaffActive
      ? STAFF_VERSION_POLL_MS
      : isStudentActive
        ? STUDENT_VERSION_POLL_MS
        : PUBLIC_VERSION_POLL_MS;
    let cancelled = false;

    const runSync = async (forceRefetch: boolean) => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (pendingMutationsRef.current > 0) return;
      const now = Date.now();
      if (!forceRefetch && now - lastSyncAtRef.current < SYNC_FOCUS_COOLDOWN_MS) return;
      lastSyncAtRef.current = now;

      const version = await fetchSyncVersion(
        isStaffActive ? activeSchoolIdRef.current || envConfig.schoolId : envConfig.schoolId
      );
      if (cancelled) return;
      const changed = syncVersionChanged(syncVersionRef.current, version);
      if (version) syncVersionRef.current = version;
      // First probe after mount only records the version (initial data
      // was just loaded); later changes refetch. A null version (probe
      // unavailable) falls back to a direct refetch on wake events.
      if (!changed && version) return;
      if (!version && !forceRefetch) return;

      if (isStaffActive) {
        void hydrateSnapshot();
      } else if (isStudentActive && studentSession) {
        void loadRemoteStudentPortalData(studentSession.loginId, studentSession.studentId).catch(
          () => {}
        );
        void refreshPublicOverview();
      } else if (isPublicActive) {
        void refreshPublicOverview();
      }
    };

    const onWake = () => void runSync(true);
    const onVisibilityChange = () => {
      if (!document.hidden) onWake();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(
        () => {
          void runSync(false);
          schedule();
        },
        intervalMs + Math.floor(Math.random() * 2_000)
      );
    };
    schedule();

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
      window.clearTimeout(timer);
    };
  }, [
    envConfig.schoolId,
    hydrateSnapshot,
    impersonatedStudentMode,
    loadRemoteStudentPortalData,
    refreshPublicOverview,
    studentSession,
    user,
    view,
  ]);

  const handleStudentLogin = async (
    loginId: string,
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    setAuthError(null);
    if (isServerApiBackend) {
      const res = await fetch('/api/auth/student/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schoolId: settings.schoolId, loginId, password }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        mustChangePassword?: boolean;
        student?: { id: string; loginId: string; name: string };
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.student) {
        return { ok: false, error: data?.error || 'Invalid Student ID or password.' };
      }
      setLoginModalOpen(false);
      setShowStudentPasswordChange(false);
      if (data.mustChangePassword) {
        setStudentSession({
          studentId: data.student.id,
          loginId: data.student.loginId,
          mustChangePassword: true,
          source: 'server',
        });
      } else {
        await loadRemoteStudentPortalData(data.student.loginId, data.student.id);
      }
      writeStoredLastView('student_portal');
      setRestoringPortalView(false);
      setView('student_portal');
      return { ok: true };
    }

    // Local preview DB student auth (salted SHA-256 in localStorage)
    const localRes = await verifyLocalStudentLogin(loginId, password, students);
    if (!localRes.ok || !localRes.studentId || !localRes.loginId) {
      return { ok: false, error: localRes.error || 'Invalid Student ID or password.' };
    }
    setLoginModalOpen(false);
    setShowStudentPasswordChange(false);
    setStudentSession({
      studentId: localRes.studentId,
      loginId: localRes.loginId,
      mustChangePassword: Boolean(localRes.mustChangePassword),
      source: 'local',
    });
    writeStoredLastView('student_portal');
    setRestoringPortalView(false);
    setView('student_portal');
    return { ok: true };
  };

  const handleStudentChangePassword = async (
    newPassword: string,
    currentPassword?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!studentSession) return { ok: false, error: 'Not signed in.' };
    if (studentSession.source === 'server') {
      const res = await fetch('/api/auth/student/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        return { ok: false, error: data?.error || 'Could not update password.' };
      }
      setShowStudentPasswordChange(false);
      await loadRemoteStudentPortalData(studentSession.loginId, studentSession.studentId);
      flashStatus('Student password updated');
      return { ok: true };
    }

    const res = await changeLocalStudentPassword(
      studentSession.studentId,
      studentSession.loginId,
      newPassword,
      currentPassword
    );
    if (!res.ok) return res;
    setStudents((prev) => {
      const next = prev.map((s) =>
        s.id === studentSession.studentId
          ? { ...s, mustChangePassword: false, passwordChangedAt: res.passwordChangedAt }
          : s
      );
      const updated = next.find((s) => s.id === studentSession.studentId);
      if (updated) persistOne('students', updated, updated.loginId);
      return next;
    });
    setStudentSession({ ...studentSession, mustChangePassword: false });
    setShowStudentPasswordChange(false);
    flashStatus('Password updated — welcome to your Student Portal');
    return { ok: true };
  };

  const handleStudentSignOut = async () => {
    if (impersonatedStudentMode) {
      await handleExitImpersonation();
      return;
    }
    await import('./lib/notifications/fcmClient')
      .then(({ unregisterCurrentWebPushToken }) =>
        unregisterCurrentWebPushToken({ schoolId: settings.schoolId, authMode: 'student' })
      )
      .catch(() => {});
    if (studentSession?.source === 'server') {
      await fetch('/api/auth/student/logout', { method: 'POST' }).catch(() => {});
    }
    setStudentSession(null);
    setShowStudentPasswordChange(false);
    writeStoredLastView(null);
    setRestoringPortalView(false);
    setView('website');
  };

  const handleStartImpersonation = async (
    target: {
      targetUserId: string;
      targetUserType: 'staff' | 'student';
      schoolId: string;
      targetName: string;
      targetRole: string;
    },
    reason: string
  ) => {
    const headers = await getLazyFirebaseAuthHeaders({ includeImpersonation: false });
    const res = await fetch('/api/super-admin/impersonate', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'start',
        targetUserId: target.targetUserId,
        targetUserType: target.targetUserType,
        schoolId: target.schoolId,
        reason,
      }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      session?: ImpersonationSessionRecord;
      impersonationToken?: string;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok || !data.session || !data.impersonationToken) {
      throw new Error(data?.error || 'Failed to start impersonation session.');
    }

    const prevSchoolId = activeSchoolIdRef.current || envConfig.schoolId;
    if (!impersonationSession) {
      superAdminSnapshotRef.current = {
        view,
        schoolId: prevSchoolId,
        settings,
        content,
        classes,
        students,
        staff,
        admissions,
        readers,
        attendanceEvents,
        inventory,
        bills,
        notices,
        academics,
        holidays,
        auditLogs,
        users,
      };
    }

    writeStoredImpersonationToken(data.impersonationToken);
    setImpersonationSession(data.session);
    syncAdapterSchoolId(target.schoolId);

    if (target.targetUserType === 'student') {
      setImpersonatedStudentMode(true);
      setShowStudentPasswordChange(false);
      if (isServerApiBackend) {
        const [, loaded] = await Promise.all([
          hydrateTargetSchoolSettings(target.schoolId),
          loadRemoteStudentPortalData(target.targetUserId, target.targetUserId),
        ]);
        if (!loaded) {
          writeStoredImpersonationToken(null);
          setImpersonationSession(null);
          setImpersonatedStudentMode(false);
          superAdminSnapshotRef.current = null;
          syncAdapterSchoolId(prevSchoolId);
          throw new Error('Failed to load impersonated student portal data.');
        }
      } else {
        await hydrateTargetSchoolSettings(target.schoolId);
        setStudentSession({
          studentId: target.targetUserId,
          loginId: target.targetUserId,
          mustChangePassword: false,
          source: 'local',
        });
      }
      setView('student_portal');
      flashStatus(`Impersonating student ${target.targetName}`);
      return;
    }

    setImpersonatedStudentMode(false);
    setStudentSession(null);
    await hydrateSnapshot(target.schoolId);
    setView('portal');
    flashStatus(`Impersonating ${target.targetName} (${target.targetRole})`);
  };

  const handleExitImpersonation = async () => {
    const sessionId = impersonationSession?.id;
    const prevToken = readStoredImpersonationToken();
    const cleared = writeStoredImpersonationToken(null);
    if (!cleared) {
      console.error('Failed to clear impersonation token from sessionStorage.');
      if (prevToken) writeStoredImpersonationToken(prevToken);
      flashStatus('Unable to clear impersonation session token — please retry');
      return;
    }

    const snap = superAdminSnapshotRef.current;
    superAdminSnapshotRef.current = null;

    // Immediately restore Super Admin view/role/school in memory without waiting on network
    setImpersonationSession(null);
    setImpersonatedStudentMode(false);
    setStudentSession(null);
    setShowStudentPasswordChange(false);

    if (snap) {
      syncAdapterSchoolId(snap.schoolId);
      lastAuthoritativeSettingsRef.current = snap.settings;
      setSettings(snap.settings);
      setContent(snap.content);
      setClasses(snap.classes);
      setStudents(snap.students);
      setStaff(snap.staff);
      setAdmissions(snap.admissions);
      setReaders(snap.readers);
      setAttendanceEvents(snap.attendanceEvents);
      setInventory(snap.inventory);
      setBills(snap.bills);
      setNotices(snap.notices);
      setAcademics(snap.academics);
      setHolidays(snap.holidays);
      setAuditLogs(snap.auditLogs);
      setUsers(snap.users);
      setView(snap.view);
    } else {
      syncAdapterSchoolId(envConfig.schoolId);
      setView(user ? 'portal' : 'website');
      void hydrateSnapshot(envConfig.schoolId);
    }
    flashStatus('Exited impersonation session');

    if (isServerApiBackend) {
      void getLazyFirebaseAuthHeaders({ includeImpersonation: false })
        .then((headers) =>
          fetch('/api/super-admin/impersonate', {
            method: 'POST',
            headers,
            keepalive: true,
            body: JSON.stringify({
              action: 'exit',
              sessionId,
            }),
          })
        )
        .then((res) => {
          if (!res.ok) {
            console.warn(`Background impersonation exit returned HTTP ${res.status}`);
          }
        })
        .catch((err) => {
          console.warn('Background impersonation exit failed:', err);
        });
    }
  };

  const handleSwitchSchool = (nextSchoolId: string) => {
    syncAdapterSchoolId(nextSchoolId);
    void hydrateSnapshot(nextSchoolId);
    flashStatus(`Switched active school to ${nextSchoolId}`);
  };

  const handleResetStudentPassword = async (stu: StudentRecord) => {
    if (isServerApiBackend) {
      const headers = await getLazyFirebaseAuthHeaders();
      const res = await fetch('/api/admin/students/reset-password', {
        method: 'POST',
        headers,
        body: JSON.stringify({ schoolId: settings.schoolId, studentId: stu.id, loginId: stu.loginId }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error || `Failed to reset student password (HTTP ${res.status}).`);
      }
    } else {
      await resetLocalStudentPassword(stu.id, stu.loginId);
    }
    const updated = { ...stu, mustChangePassword: true, passwordChangedAt: undefined };
    setStudents((prev) => prev.map((s) => (s.id === stu.id ? updated : s)));
    persistOne('students', updated, stu.loginId);
    addAudit('RESET_STUDENT_PASSWORD', 'student', stu.loginId, 'Reset portal password to default (forced reset on next login)');
    flashStatus(`Reset password for ${stu.loginId} to default "password"`);
  };

  const handleOpenPortalEntry = () => {
    setAuthError(null);
    if (studentSession) {
      writeStoredLastView('student_portal');
      setView('student_portal');
      return;
    }
    if (user) {
      if (user.approvalStatus === 'pending_review' || user.approvalStatus === 'suspended') {
        writeStoredLastView(null);
        setView('website');
        return;
      }
      writeStoredLastView('portal');
      setView('portal');
      handleTrackNavigation('portal_overview');
      return;
    }
    setLoginModalOpen(true);
  };

  const handleSignOut = async () => {
    setAuthError(null);
    const current = user;
    try {
      if (current) {
        await recordActivity({
          actorUid: current.id,
          actorEmail: current.email,
          actorName: current.displayName || current.email || 'Signed-in User',
          actorRole: current.role,
          authProvider: current.provider,
          eventType: 'auth_sign_out',
          action: 'SIGN_OUT',
          entityType: 'user',
          entityId: current.id,
          reason: `Signed out from ${current.provider}`,
        }).catch(() => {});
      }
      await import('./lib/notifications/fcmClient')
        .then(({ unregisterCurrentWebPushToken }) =>
          unregisterCurrentWebPushToken({ schoolId: settings.schoolId, authMode: 'staff' })
        )
        .catch(() => {});
      setReturningStaffSessionFlag(false);
      writeStoredLastView(null);
      writeStoredImpersonationToken(null);
      setRestoringPortalView(false);
      superAdminSnapshotRef.current = null;
      setImpersonationSession(null);
      setImpersonatedStudentMode(false);
      syncAdapterSchoolId(envConfig.schoolId);
      await adapter.signOut();
      syncedUserRef.current = null;
      setUser(null);
      setRoleSyncing(false);
      setShowStudentPasswordChange(false);
      setLoginModalOpen(false);
      writeStoredLastView(null);
      setView('website');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-Out failed.';
      console.error('Sign-Out failed:', err);
      setAuthError(msg);
      setRoleSyncing(false);
      setShowStudentPasswordChange(false);
      setLoginModalOpen(false);
      writeStoredLastView(null);
      setView('website');
    }
  };

  const handleTrackNavigation = (moduleKey: string) => {
    recordActivity({
      actorUid: user?.id || 'local-visitor',
      actorEmail: user?.email ?? null,
      actorName: user?.displayName || user?.email || 'Guest / Admin',
      actorRole: user?.role || 'admin',
      authProvider: user?.provider || adapter.kind,
      eventType: 'navigation',
      moduleKey,
      action: 'VIEW_MODULE',
      entityType: 'module',
      entityId: moduleKey,
      reason: `Opened ${moduleKey}`,
    }).catch(() => {});
  };

  const handleSaveSettings = async (next: SchoolSettings) => {
    const previous = settingsRef.current;
    setSettings(next);
    try {
      const authoritative = await persistSchoolSettings(next);
      const saved: SchoolSettings = authoritative ? authoritative : next;
      lastAuthoritativeSettingsRef.current = saved;
      setSettings(saved);
      syncVersionRef.current = null;
    } catch (err) {
      // No stale optimistic logo/settings: roll back, then refetch truth
      // (covers the 409 settings-conflict case).
      setSettings(previous);
      invalidateSnapshotCache();
      void hydrateSnapshot();
      throw err;
    }
    flashStatus('Saved settings & Student ID sequence');
  };

  const handleSaveWebsiteDraft = async (draft: WebsiteConfig) => {
    const next: SchoolSettings = {
      ...settings,
      websiteDraft: draft,
    };
    setSettings(next);
    const authoritative = await persistSchoolSettings(next);
    const saved: SchoolSettings = authoritative ? authoritative : next;
    lastAuthoritativeSettingsRef.current = saved;
    setSettings(saved);
    flashStatus('Saved website draft');
  };

  const handlePublishWebsite = async (config: WebsiteConfig, note?: string) => {
    if (isServerApiBackend) {
      const headers = await getLazyFirebaseAuthHeaders();
      const res = await fetch('/api/uat/erp', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'publishWebsite',
          schoolId: settings.schoolId,
          config,
          note,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        version?: number;
        websiteConfig?: WebsiteConfig;
        websiteHistory?: WebsiteSnapshotVersion[];
        settingsRevision?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.websiteConfig) {
        throw new Error(data?.error || 'Failed to publish website configuration.');
      }
      setSettings((prev) => ({
        ...prev,
        websiteConfig: data.websiteConfig,
        websiteHistory: data.websiteHistory ?? prev.websiteHistory,
        websiteDraft: undefined,
        settingsRevision: data.settingsRevision ?? prev.settingsRevision,
      }));
      if (lastAuthoritativeSettingsRef.current) {
        lastAuthoritativeSettingsRef.current = {
          ...lastAuthoritativeSettingsRef.current,
          websiteConfig: data.websiteConfig,
          websiteHistory: data.websiteHistory ?? lastAuthoritativeSettingsRef.current.websiteHistory,
          websiteDraft: undefined,
          settingsRevision:
            data.settingsRevision ?? lastAuthoritativeSettingsRef.current.settingsRevision,
        };
      }
      syncVersionRef.current = null;
      flashStatus(`Published website v${data.version ?? data.websiteConfig.version}`);
      return;
    }

    const existingConfig = settings.websiteConfig ?? DEFAULT_WEBSITE_CONFIG;
    const existingHistory = settings.websiteHistory ?? [];
    const maxHistVer = existingHistory.reduce((max, h) => Math.max(max, h.version), 0);
    const nextVersion = Math.max(existingConfig.version, maxHistVer, 0) + 1;
    const now = new Date().toISOString();
    const actorName = user?.displayName || user?.email || 'Owner';
    const publishedConfig: WebsiteConfig = {
      ...config,
      version: nextVersion,
      updatedAt: now,
      updatedBy: actorName,
    };
    const snapshot: WebsiteSnapshotVersion = {
      version: nextVersion,
      publishedAt: now,
      publishedBy: actorName,
      note,
      config: publishedConfig,
    };
    const next: SchoolSettings = {
      ...settings,
      websiteConfig: publishedConfig,
      websiteHistory: [snapshot, ...existingHistory].slice(0, 15),
      websiteDraft: undefined,
    };
    setSettings(next);
    await persistSchoolSettings(next);
    addAudit('PUBLISH_WEBSITE', 'website', `v${nextVersion}`, note || `Published website v${nextVersion}`);
    flashStatus(`Published website v${nextVersion}`);
  };

  const handleRollbackWebsite = async (version: number) => {
    if (isServerApiBackend) {
      const headers = await getLazyFirebaseAuthHeaders();
      const res = await fetch('/api/uat/erp', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'rollbackWebsite',
          schoolId: settings.schoolId,
          version,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        version?: number;
        restoredFromVersion?: number;
        websiteConfig?: WebsiteConfig;
        websiteHistory?: WebsiteSnapshotVersion[];
        settingsRevision?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.websiteConfig) {
        throw new Error(data?.error || 'Failed to restore website version.');
      }
      setSettings((prev) => ({
        ...prev,
        websiteConfig: data.websiteConfig,
        websiteHistory: data.websiteHistory ?? prev.websiteHistory,
        websiteDraft: undefined,
        settingsRevision: data.settingsRevision ?? prev.settingsRevision,
      }));
      if (lastAuthoritativeSettingsRef.current) {
        lastAuthoritativeSettingsRef.current = {
          ...lastAuthoritativeSettingsRef.current,
          websiteConfig: data.websiteConfig,
          websiteHistory: data.websiteHistory ?? lastAuthoritativeSettingsRef.current.websiteHistory,
          websiteDraft: undefined,
          settingsRevision:
            data.settingsRevision ?? lastAuthoritativeSettingsRef.current.settingsRevision,
        };
      }
      syncVersionRef.current = null;
      flashStatus(`Restored website from v${version} as v${data.version ?? data.websiteConfig.version}`);
      return;
    }

    const existingHistory = settings.websiteHistory ?? [];
    const target = existingHistory.find((h) => h.version === version);
    if (!target) {
      throw new Error(`Website snapshot v${version} not found.`);
    }
    const existingConfig = settings.websiteConfig ?? DEFAULT_WEBSITE_CONFIG;
    const maxHistVer = existingHistory.reduce((max, h) => Math.max(max, h.version), 0);
    const nextVersion = Math.max(existingConfig.version, maxHistVer, 0) + 1;
    const now = new Date().toISOString();
    const actorName = user?.displayName || user?.email || 'Owner';
    const restoredConfig: WebsiteConfig = {
      ...target.config,
      version: nextVersion,
      updatedAt: now,
      updatedBy: actorName,
    };
    const snapshot: WebsiteSnapshotVersion = {
      version: nextVersion,
      publishedAt: now,
      publishedBy: actorName,
      note: `Rollback to v${version}`,
      config: restoredConfig,
    };
    const next: SchoolSettings = {
      ...settings,
      websiteConfig: restoredConfig,
      websiteHistory: [snapshot, ...existingHistory].slice(0, 15),
      websiteDraft: undefined,
    };
    setSettings(next);
    await persistSchoolSettings(next);
    addAudit('ROLLBACK_WEBSITE', 'website', `v${nextVersion}`, `Rolled back to v${version}`);
    flashStatus(`Restored website from v${version} as v${nextVersion}`);
  };

  const handleReturnToWebsite = () => {
    writeStoredLastView(null);
    setRestoringPortalView(false);
    setView('website');
    handleTrackNavigation('public_website');
    void refreshPublicOverview();
    void hydrateSnapshot();
  };

  const handleAllocateStudentId = async (enrollmentType: 'school' | 'coaching' = 'school'): Promise<string> => {
    const res = await allocateNextStudentId(settings, enrollmentType);
    setSettings((prev) =>
      enrollmentType === 'coaching'
        ? { ...prev, coachingIdNextSeq: res.nextSeq }
        : { ...prev, studentIdNextSeq: res.nextSeq }
    );
    return res.studentId;
  };

  const addAudit = (action: string, entityType: string, entityId: string, reason: string) => {
    const actorName = user?.displayName || user?.email || 'Admin';
    const actorRole = user?.role === 'admin' ? 'Admin' : 'Staff';
    const entry: AuditEntry = {
      id: newRecordId('aud'),
      actorName,
      actorRole,
      action,
      entityType,
      entityId,
      reason,
      createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    setAuditLogs((prev) => [entry, ...prev]);

    appendAuditLog({
      actorUid: user?.id || 'local-admin',
      actorName,
      actorRole,
      actorEmail: user?.email ?? null,
      authProvider: user?.provider || adapter.kind,
      action,
      entityType,
      entityId,
      reason,
    }).catch((e) => console.warn('Audit log write skipped:', e));

    recordActivity({
      actorUid: user?.id || 'local-admin',
      actorEmail: user?.email ?? null,
      actorName,
      actorRole,
      authProvider: user?.provider || adapter.kind,
      eventType: 'crud_action',
      action,
      entityType,
      entityId,
      reason,
    }).catch((e) => console.warn('Activity log write skipped:', e));
  };

  // Bi-directional helper to keep teacher.assignedClasses aligned when class teacher changes
  const syncTeacherClassLink = (cls: SchoolClass) => {
    const classTag = formatClassLabel(cls.name, cls.section, areSectionsEnabled(settings));
    setStaff((prev) => {
      const updatedStaff = prev.map((st) => {
        const isPrimary = cls.classTeacherId ? st.id === cls.classTeacherId : st.name === cls.teacherName;
        const isCo = Boolean(cls.coTeachers?.includes(st.name));
        const hasTag = st.assignedClasses.includes(classTag);
        if ((isPrimary || isCo) && !hasTag) {
          return { ...st, assignedClasses: [...st.assignedClasses, classTag] };
        }
        return st;
      });
      const changed = updatedStaff.filter((st, idx) => st !== prev[idx]);
      if (changed.length > 0) persistMany('staff', changed, 'teacher class assignments');
      return updatedStaff;
    });
  };

  // Billing handlers
  const handleCreateBill = async (bill: FeeBill, stockChanges: { sku: string; qty: number }[]): Promise<void> => {
    setBills((prev) => [bill, ...prev.filter((b) => b.id !== bill.id)]);
    // Await the bill row first: gateway verification looks the bill up
    // server-side, so verifying before this resolves always 404s.
    await persistOne('bills', bill, bill.billNumber);

    if (stockChanges.length > 0) {
      setInventory((prev) => {
        const changed: InventoryItem[] = [];
        const next = prev.map((item) => {
          const change = stockChanges.find((c) => c.sku === item.sku);
          if (!change) return item;
          const updated = { ...item, stock: Math.max(0, item.stock - change.qty) };
          changed.push(updated);
          return updated;
        });
        persistMany('inventory', changed, 'inventory stock');
        return next;
      });
    }

    if (bill.status === 'paid') {
      const tuitionTotal = bill.items
        .filter((i) => !i.sku)
        .reduce((sum, i) => sum + i.price * i.qty, 0);
      if (tuitionTotal > 0) {
        setStudents((prev) => {
          const next = prev.map((s) =>
            s.id === bill.studentId ? { ...s, feeDue: Math.max(0, s.feeDue - tuitionTotal) } : s
          );
          const updatedStu = next.find((s) => s.id === bill.studentId);
          if (updatedStu) persistOne('students', updatedStu, updatedStu.loginId);
          return next;
        });
      }
    }
  };

  const handleMarkBillPaid = (billId: string, billOverride?: FeeBill) => {
    const target = billOverride ?? bills.find((b) => b.id === billId);
    if (!target || target.status === 'paid') return;
    const updated: FeeBill = { ...target, status: 'paid' };
    setBills((prev) =>
      prev.some((b) => b.id === billId)
        ? prev.map((b) => (b.id === billId ? updated : b))
        : [updated, ...prev]
    );
    persistOne('bills', updated, updated.billNumber);

    const tuitionTotal = target.items
      .filter((i) => !i.sku)
      .reduce((sum, i) => sum + i.price * i.qty, 0);
    if (tuitionTotal > 0) {
      setStudents((prev) => {
        const next = prev.map((s) =>
          s.id === target.studentId ? { ...s, feeDue: Math.max(0, s.feeDue - tuitionTotal) } : s
        );
        const updatedStu = next.find((s) => s.id === target.studentId);
        if (updatedStu) persistOne('students', updatedStu, updatedStu.loginId);
        return next;
      });
    }
  };

  const handleReturnBill = (billId: string, reason: string) => {
    const target = bills.find((b) => b.id === billId);
    if (!target || target.status !== 'paid') return;
    const updatedBill: FeeBill = { ...target, status: 'returned', reason };
    setBills((prev) => prev.map((b) => (b.id === billId ? updatedBill : b)));
    persistOne('bills', updatedBill, updatedBill.billNumber);

    const skuLines = target.items.filter((i) => i.sku);
    if (skuLines.length > 0) {
      setInventory((prev) => {
        const changed: InventoryItem[] = [];
        const next = prev.map((inv) => {
          const returned = skuLines.find((l) => l.sku === inv.sku);
          if (!returned) return inv;
          const updatedInv = { ...inv, stock: inv.stock + returned.qty };
          changed.push(updatedInv);
          return updatedInv;
        });
        persistMany('inventory', changed, 'restored stock');
        return next;
      });
    }

    // Re-open tuition due amount for non-inventory lines
    const tuitionReturned = target.items
      .filter((i) => !i.sku)
      .reduce((sum, i) => sum + i.price * i.qty, 0);
    if (tuitionReturned > 0) {
      setStudents((prev) => {
        const next = prev.map((s) =>
          s.id === target.studentId ? { ...s, feeDue: s.feeDue + tuitionReturned } : s
        );
        const updatedStu = next.find((s) => s.id === target.studentId);
        if (updatedStu) persistOne('students', updatedStu, updatedStu.loginId);
        return next;
      });
    }
    addAudit('RETURN_BILL', 'bill', target.billNumber, reason);
  };

  const handleConvertAdmission = async (adm: AdmissionRecord): Promise<StudentRecord> => {
    const allocatedId = await handleAllocateStudentId();
    const clsMatch = classes.find((c) => c.name === adm.targetClass);
    const classCount = students.filter((s) => s.className === adm.targetClass).length;
    const newStu: StudentRecord = {
      id: newRecordId('stu'),
      schoolId: settings.schoolId,
      loginId: allocatedId,
      name: adm.applicantName,
      className: adm.targetClass,
      section: areSectionsEnabled(settings) ? (clsMatch?.section || 'A') : '',
      rollNo: String(classCount + 1).padStart(2, '0'),
      cardCode: `NTAG-NEW-${Math.floor(1000 + Math.random() * 8999)}`,
      guardianName: adm.guardianName,
      guardianPhone: adm.phone,
      parentalConsent: false,
      status: 'active',
      feeDue: clsMatch?.monthlyFee ?? 3000,
      attendancePct: 100,
      lastRemarks: `Converted from admission enquiry ${adm.id}.`,
      achievements: [],
      marks: [],
      mustChangePassword: true,
    };
    const updatedAdm: AdmissionRecord = { ...adm, status: 'converted' };
    setStudents((prev) => [newStu, ...prev]);
    setAdmissions((prev) => prev.map((a) => (a.id === adm.id ? updatedAdm : a)));
    persistOne('students', newStu, newStu.loginId);
    persistOne('admissions', updatedAdm, adm.applicantName);
    if (!isServerApiBackend) {
      void ensureLocalStudentCredential(newStu.id, newStu.loginId);
    }
    addAudit('CONVERT_ADMISSION', 'admission', adm.id, `Created student ${newStu.loginId} (default password: password)`);
    return newStu;
  };

  const handleExportBackup = () => {
    downloadJsonFile(
      {
        exportedAt: new Date().toISOString(),
        settings,
        content,
        classes,
        students,
        staff,
        admissions,
        readers,
        attendance: attendanceEvents,
        inventory,
        bills,
        notices,
        academics,
        holidays,
        audit_logs: auditLogs,
        users,
      },
      `${settings.schoolId}-backup-${new Date().toISOString().slice(0, 10)}.json`
    );
    flashStatus('Exported full JSON backup');
  };

  const handleResetDemoData = async () => {
    const snap = await resetErpSnapshot();
    if (!snap) return;
    lastAuthoritativeSettingsRef.current = snap.settings;
    setSettings(snap.settings);
    setContent(snap.content);
    setClasses(snap.classes);
    setStudents(snap.students);
    setStaff(snap.staff);
    setAdmissions(snap.admissions);
    setReaders(snap.readers);
    setAttendanceEvents(snap.attendance);
    setInventory(snap.inventory);
    setBills(snap.bills);
    setNotices(snap.notices);
    setAcademics(snap.academics);
    setHolidays(snap.holidays);
    setAuditLogs(snap.audit_logs);
    setUsers(snap.users ?? []);
    flashStatus('Local preview data reset to initial seed');
  };

  const activeStudentRecord = studentSession
    ? studentSession.remoteData?.student ??
      students.find((s) => s.id === studentSession.studentId || s.loginId === studentSession.loginId) ??
      null
    : null;

  const computedToppers = useMemo(
    () =>
      computeToppers(students, {
        featuredTopperStudentId: settings.featuredTopperStudentId || undefined,
        publicOnly: true,
        sectionsEnabled: areSectionsEnabled(settings),
      }),
    [students, settings.featuredTopperStudentId, settings.sectionsEnabled]
  );

  const effectiveToppers =
    user || adapter.kind === 'local'
      ? computedToppers
      : publicOverview?.toppers ?? computedToppers;
  const effectiveStudentCount =
    user || adapter.kind === 'local' ? students.length : (publicOverview?.studentCount ?? students.length);
  const effectiveClassCount =
    user || adapter.kind === 'local' ? classes.length : (publicOverview?.classCount ?? classes.length);

  const handleMarksSubmitted = ({
    updatedStudents,
    createdNotices,
    auditEntry,
  }: {
    updatedStudents: StudentRecord[];
    createdNotices: NoticeRecord[];
    auditEntry?: AuditEntry;
  }) => {
    if (updatedStudents.length > 0) {
      const map = new Map(updatedStudents.map((s) => [s.id, s]));
      setStudents((prev) => prev.map((s) => map.get(s.id) ?? s));
    }
    if (createdNotices.length > 0) {
      setNotices((prev) => [...createdNotices, ...prev]);
    }
    if (auditEntry) {
      setAuditLogs((prev) => [auditEntry, ...prev]);
    }
    flashStatus(`Saved marks for ${updatedStudents.length} student(s)`);
  };

  const effectiveUser: AppUser | null =
    user && impersonationSession && impersonationSession.targetUserType === 'staff'
      ? {
          ...user,
          id: impersonationSession.targetUserId,
          email: impersonationSession.targetUserEmail ?? user.email,
          displayName: impersonationSession.targetUserName || user.displayName,
          role: (impersonationSession.targetUserRole as AppUser['role']) || 'visitor',
          approvalStatus: 'approved',
        }
      : user;

  const pendingWebsiteNotice =
    user &&
    !roleSyncing &&
    !impersonationSession &&
    (user.approvalStatus === 'pending_review' || user.approvalStatus === 'suspended')
      ? { email: user.email || user.displayName || 'Your account', status: user.approvalStatus }
      : null;

  return (
    <ErrorBoundary>
      {restoringPortalView && view === 'website' ? (
        <ViewLoadingOverlay label="Restoring your portal…" />
      ) : roleSyncing && !impersonationSession && view !== 'student_portal' ? (
        <ViewLoadingOverlay label="Verifying your account access…" />
      ) : view === 'student_portal' && studentSession ? (
        studentSession.mustChangePassword || showStudentPasswordChange ? (
          <ForcePasswordResetScreen
            loginId={studentSession.loginId}
            studentName={activeStudentRecord?.name || studentSession.loginId}
            forced={studentSession.mustChangePassword}
            onSubmit={handleStudentChangePassword}
            onCancelOrLogout={() => {
              if (studentSession.mustChangePassword) {
                void handleStudentSignOut();
              } else {
                setShowStudentPasswordChange(false);
              }
            }}
          />
        ) : activeStudentRecord ? (
          <StudentPortalView
            schoolId={impersonatedStudentMode && impersonationSession ? impersonationSession.schoolId : settings.schoolId}
            schoolName={settings.schoolName}
            schoolLogoUrl={settings.schoolLogoUrl}
            sectionsEnabled={studentSession.remoteData?.sectionsEnabled ?? areSectionsEnabled(settings)}
            student={activeStudentRecord}
            attendance={studentSession.remoteData?.attendance ?? attendanceEvents}
            bills={studentSession.remoteData?.bills ?? bills}
            notices={studentSession.remoteData?.notices ?? notices}
            academics={studentSession.remoteData?.academics ?? academics}
            holidays={studentSession.remoteData?.holidays ?? holidays}
            onToggleConsent={
              studentSession.source === 'local' && !impersonatedStudentMode
                ? (updated) => {
                    setStudents((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
                    persistOne('students', updated, updated.loginId);
                  }
                : undefined
            }
            onChangePassword={() => setShowStudentPasswordChange(true)}
            onBackToWebsite={handleReturnToWebsite}
            onSignOut={() => void handleStudentSignOut()}
            impersonation={
              impersonatedStudentMode && impersonationSession
                ? {
                    superAdminEmail: impersonationSession.superAdminEmail,
                    reason: impersonationSession.reason,
                    targetUserName: impersonationSession.targetUserName,
                    targetUserRole: impersonationSession.targetUserRole,
                    schoolId: impersonationSession.schoolId,
                  }
                : null
            }
            onExitImpersonation={impersonatedStudentMode ? handleExitImpersonation : undefined}
          />
        ) : (
          <PublicWebsite
            content={content}
            settings={settings}
            classes={classes}
            activeDbProvider={settings.dbProvider}
            toppers={effectiveToppers}
            studentCount={effectiveStudentCount}
            classCount={effectiveClassCount}
            hydrated={hydrated}
            pendingNotice={pendingWebsiteNotice}
            onSignOutPending={handleSignOut}
            onOpenPortal={handleOpenPortalEntry}
            onAdmissionCreated={(record) => {
              // Already persisted server-side by POST /api/uat/erp (action: submitAdmission).
              setAdmissions((prev) => [record, ...prev]);
            }}
          />
        )
      ) : view === 'website' || (!user && !impersonationSession && !restoringPortalView) ? (
        <PublicWebsite
          content={content}
          settings={settings}
          classes={classes}
          activeDbProvider={settings.dbProvider}
          toppers={effectiveToppers}
          studentCount={effectiveStudentCount}
          classCount={effectiveClassCount}
          hydrated={hydrated}
          pendingNotice={pendingWebsiteNotice}
          onSignOutPending={handleSignOut}
          onOpenPortal={handleOpenPortalEntry}
          onAdmissionCreated={(record) => {
            // Already persisted server-side by POST /api/uat/erp (action: submitAdmission).
            setAdmissions((prev) => [record, ...prev]);
          }}
        />
      ) : (
        <PortalWorkspace
          user={effectiveUser}
          users={users}
          impersonation={impersonationSession}
          onStartImpersonation={handleStartImpersonation}
          onExitImpersonation={handleExitImpersonation}
          onSwitchSchool={handleSwitchSchool}
          authLoading={authLoading}
          authError={authError}
          onClearAuthError={() => setAuthError(null)}
          backendDisplayName={adapter.displayName}
          canResetLocalDemo={adapter.kind === 'local'}
          hydrated={hydrated}
          saveStatus={saveStatus}
          toppers={effectiveToppers}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onTrackModule={handleTrackNavigation}
          onBackToWebsite={handleReturnToWebsite}
          settings={settings}
          onUpdateSettings={setSettings}
          onSaveSettings={handleSaveSettings}
          onSaveWebsiteDraft={handleSaveWebsiteDraft}
          onPublishWebsite={handlePublishWebsite}
          onRollbackWebsite={handleRollbackWebsite}
          onAllocateStudentId={handleAllocateStudentId}
          onExportBackup={handleExportBackup}
          onResetDemoData={adapter.kind === 'local' ? handleResetDemoData : undefined}
          content={content}
          onAddContent={(item) => {
            setContent((prev) => [...prev, item]);
            persistOne('content', item, item.title);
          }}
          onUpdateContentItem={(item) => {
            setContent((prev) => prev.map((c) => (c.id === item.id ? item : c)));
            persistOne('content', item, item.title);
          }}
          onUpdateContent={(next) => {
            setContent(next);
            persistMany('content', next, 'website content');
          }}
          onDeleteContent={(id) => {
            const snapshot = content;
            setContent((prev) => prev.filter((c) => c.id !== id));
            removeOne('content', id, 'content item', () => setContent(snapshot));
          }}
          classes={classes}
          onAddClass={(cls) => {
            setClasses((prev) => [...prev, cls]);
            persistOne('classes', cls, formatClassLabel(cls.name, cls.section, areSectionsEnabled(settings)));
            syncTeacherClassLink(cls);
          }}
          onUpdateClass={(cls) => {
            setClasses((prev) => prev.map((c) => (c.id === cls.id ? cls : c)));
            persistOne('classes', cls, formatClassLabel(cls.name, cls.section, areSectionsEnabled(settings)));
            syncTeacherClassLink(cls);
          }}
          onDeleteClass={(id) => {
            const snapshot = classes;
            setClasses((prev) => prev.filter((c) => c.id !== id));
            removeOne('classes', id, 'class', () => setClasses(snapshot));
          }}
          students={students}
          onAddStudents={(recs) => {
            setStudents((prev) => [...recs, ...prev]);
            persistMany('students', recs, `${recs.length} student(s)`);
            if (!isServerApiBackend) {
              for (const stu of recs) {
                void ensureLocalStudentCredential(stu.id, stu.loginId);
              }
            }
          }}
          onUpdateStudent={(stu) => {
            setStudents((prev) => prev.map((s) => (s.id === stu.id ? stu : s)));
            persistOne('students', stu, stu.loginId);
          }}
          onDeleteStudent={(id) => {
            const snapshot = students;
            setStudents((prev) => prev.filter((s) => s.id !== id));
            removeOne('students', id, 'student', () => setStudents(snapshot));
          }}
          onResetStudentPassword={handleResetStudentPassword}
          staff={staff}
          onAddStaff={(st) => {
            setStaff((prev) => [...prev, st]);
            persistOne('staff', st, st.name);
          }}
          onUpdateStaff={(st) => {
            setStaff((prev) => prev.map((x) => (x.id === st.id ? st : x)));
            persistOne('staff', st, st.name);
          }}
          onDeleteStaff={(id) => {
            const snapshot = staff;
            setStaff((prev) => prev.filter((x) => x.id !== id));
            removeOne('staff', id, 'staff member', () => setStaff(snapshot));
          }}
          admissions={admissions}
          onAddAdmission={(adm) => {
            setAdmissions((prev) => [adm, ...prev]);
            persistOne('admissions', adm, adm.applicantName);
          }}
          onUpdateAdmission={(adm) => {
            setAdmissions((prev) => prev.map((a) => (a.id === adm.id ? adm : a)));
            persistOne('admissions', adm, adm.applicantName);
          }}
          onDeleteAdmission={(id) => {
            const snapshot = admissions;
            setAdmissions((prev) => prev.filter((a) => a.id !== id));
            removeOne('admissions', id, 'admission enquiry', () => setAdmissions(snapshot));
          }}
          onConvertAdmission={handleConvertAdmission}
          readers={readers}
          onAddReader={(r) => {
            setReaders((prev) => [...prev, r]);
            persistOne('readers', r, r.name);
          }}
          onUpdateReader={(r) => {
            setReaders((prev) => prev.map((x) => (x.id === r.id ? r : x)));
            persistOne('readers', r, r.name);
          }}
          onDeleteReader={(id) => {
            const snapshot = readers;
            setReaders((prev) => prev.filter((x) => x.id !== id));
            removeOne('readers', id, 'reader', () => setReaders(snapshot));
          }}
          attendanceEvents={attendanceEvents}
          onRecordAttendance={(evt) => {
            setAttendanceEvents((prev) => [evt, ...prev.filter((e) => e.id !== evt.id)]);
            persistOne('attendance', evt, evt.personName);
          }}
          onServerAttendanceEvent={(evt) => {
            setAttendanceEvents((prev) => [evt, ...prev.filter((e) => e.id !== evt.id)]);
          }}
          onUpdateAttendance={(evt) => {
            setAttendanceEvents((prev) => prev.map((e) => (e.id === evt.id ? evt : e)));
            persistOne('attendance', evt, evt.personName);
          }}
          onDeleteAttendance={(id) => {
            const snapshot = attendanceEvents;
            setAttendanceEvents((prev) => prev.filter((e) => e.id !== id));
            removeOne('attendance', id, 'attendance log', () => setAttendanceEvents(snapshot));
          }}
          inventory={inventory}
          onAddInventory={(it) => {
            setInventory((prev) => [it, ...prev]);
            persistOne('inventory', it, it.sku);
          }}
          onUpdateInventory={(it) => {
            setInventory((prev) => prev.map((x) => (x.id === it.id ? it : x)));
            persistOne('inventory', it, it.sku);
          }}
          onDeleteInventory={(id) => {
            const snapshot = inventory;
            setInventory((prev) => prev.filter((x) => x.id !== id));
            removeOne('inventory', id, 'inventory item', () => setInventory(snapshot));
          }}
          bills={bills}
          onCreateBill={handleCreateBill}
          onMarkBillPaid={handleMarkBillPaid}
          onReturnBill={handleReturnBill}
          onDeleteBill={(id) => {
            const snapshot = bills;
            const target = bills.find((b) => b.id === id);
            setBills((prev) => prev.filter((b) => b.id !== id));
            removeOne('bills', id, 'bill', () => setBills(snapshot));
            // A pending bill already decremented stock at creation; deleting
            // it must restore stock or inventory leaks.
            if (target && target.status === 'pending') {
              const skuLines = target.items.filter((i) => i.sku);
              if (skuLines.length > 0) {
                setInventory((prev) => {
                  const changed: InventoryItem[] = [];
                  const next = prev.map((inv) => {
                    const line = skuLines.find((l) => l.sku === inv.sku);
                    if (!line) return inv;
                    const updatedInv = { ...inv, stock: inv.stock + line.qty };
                    changed.push(updatedInv);
                    return updatedInv;
                  });
                  persistMany('inventory', changed, 'restored stock');
                  return next;
                });
              }
            }
          }}
          notices={notices}
          onAddNotice={(n) => {
            setNotices((prev) => [n, ...prev]);
            persistOne('notices', n, n.title);
          }}
          onUpdateNotice={(n) => {
            setNotices((prev) => prev.map((x) => (x.id === n.id ? n : x)));
            persistOne('notices', n, n.title);
          }}
          onDeleteNotice={(id) => {
            const snapshot = notices;
            setNotices((prev) => prev.filter((x) => x.id !== id));
            removeOne('notices', id, 'notice', () => setNotices(snapshot));
          }}
          academics={academics}
          onAddAcademic={(ac) => {
            setAcademics((prev) => [ac, ...prev]);
            persistOne('academics', ac, ac.title);
          }}
          onUpdateAcademic={(ac) => {
            setAcademics((prev) => prev.map((x) => (x.id === ac.id ? ac : x)));
            persistOne('academics', ac, ac.title);
          }}
          onDeleteAcademic={(id) => {
            const snapshot = academics;
            setAcademics((prev) => prev.filter((x) => x.id !== id));
            removeOne('academics', id, 'academic item', () => setAcademics(snapshot));
          }}
          holidays={holidays}
          onAddHoliday={(h) => {
            setHolidays((prev) => [...prev, h].sort((a, b) => a.date.localeCompare(b.date)));
            persistOne('holidays', h, h.title);
          }}
          onUpdateHoliday={(h) => {
            setHolidays((prev) =>
              prev.map((x) => (x.id === h.id ? h : x)).sort((a, b) => a.date.localeCompare(b.date))
            );
            persistOne('holidays', h, h.title);
          }}
          onDeleteHoliday={(id) => {
            const snapshot = holidays;
            setHolidays((prev) => prev.filter((x) => x.id !== id));
            removeOne('holidays', id, 'holiday', () => setHolidays(snapshot));
          }}
          auditLogs={auditLogs}
          onAddAudit={addAudit}
          onMarksSubmitted={handleMarksSubmitted}
          backendKind={adapter.kind}
        />
      )}
      {loginModalOpen && (
        <PortalLoginModal
          open={loginModalOpen}
          schoolName={settings.schoolName}
          schoolLogoUrl={settings.schoolLogoUrl}
          authLoading={authLoading}
          authError={authError}
          onClose={() => setLoginModalOpen(false)}
          onGoogleSignIn={handleSignIn}
          onStudentLogin={handleStudentLogin}
        />
      )}
      {!hydrated && (
        <div className="pointer-events-none fixed bottom-4 left-4 z-40 rounded-full border border-slate-200 bg-white/95 px-3.5 py-1.5 shadow-md backdrop-blur-xs">
          <SchoolLogoLoader
            logoUrl={settings.schoolLogoUrl}
            schoolName={settings.schoolName}
            size="sm"
            inline
            label="Loading campus data…"
          />
        </div>
      )}
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
