'use client';

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Eye,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserCog,
  Users,
  XCircle,
} from 'lucide-react';
import { getFirebaseAuthHeaders } from '../../lib/backend/providers/firebase/auth';
import { ClientPaginationBar, useClientPagination } from '../ui/ClientPaginationBar';
import {
  ASSIGNABLE_ROLES,
  ROLE_LABELS,
  getRoleDisplayLabel,
  isSuperAdminRole,
  type AssignableRole,
} from '../../lib/auth/permissions';
import { getRecentImageErrors, type ImageErrorEntry } from '../SafeImage';
import { ModalDialog } from '../ui/ModalDialog';
import { PhoneInput } from '../ui/FormControls';
import type {
  ApprovalStatus,
  ImpersonationAuditRecord,
  ImpersonationSessionRecord,
} from '../../types/erp';

type SuperAdminTab = 'overview' | 'schools' | 'users' | 'logs';
type UserRoleFilter = 'all' | 'admins' | 'teacher' | 'student' | 'staff' | 'pending';

interface OverviewResponse {
  superAdmin: {
    uid: string;
    email: string | null;
    displayName: string | null;
  };
  counts: {
    schools: number;
    usersTotal: number;
    usersByRole: Record<string, number>;
    usersByStatus: Record<string, number>;
    studentsTotal: number;
    admissionsTotal: number;
    billsTotal: number;
    classesTotal: number;
    staffRecordsTotal: number;
    activeImpersonations: number;
  };
  schools: {
    schoolId: string;
    schoolName: string;
    dbProvider: string;
    storageBucket: string;
    updatedAt: string;
  }[];
  activeImpersonations: ImpersonationSessionRecord[];
  recentImpersonationSessions: ImpersonationSessionRecord[];
  recentImpersonationAudits: ImpersonationAuditRecord[];
  recentAccountAudits: {
    id: string;
    schoolId: string;
    actorUid: string;
    actorEmail: string | null;
    targetUid: string;
    targetEmail: string | null;
    action: string;
    previousValue: Record<string, unknown>;
    newValue: Record<string, unknown>;
    createdAt: string;
  }[];
  notificationsSummary: {
    total: number;
    sent: number;
    pending: number;
    failed: number;
    skippedUnconfigured: number;
    recentErrors: {
      id: string;
      schoolId: string;
      channel: string;
      eventType: string;
      recipient: string;
      lastError: string | null;
      createdAt: string;
    }[];
  };
  health: {
    dbOk: boolean;
    dbPingMs: number;
    appEnv: string;
    backendProvider: string;
    storageProvider: string;
    storageConfigured: boolean;
    resendConfigured: boolean;
    fcmConfigured: boolean;
    whatsappConfigured: boolean;
    razorpayConfigured: boolean;
    cashfreeConfigured: boolean;
    geminiConfigured: boolean;
  };
  warnings?: string[];
}

interface SchoolDirectoryItem {
  schoolId: string;
  schoolName: string;
  dbProvider: string;
  r2BucketName?: string;
  cutoffTime: string;
  studentIdPrefix: string;
  schoolEmail: string;
  schoolPhone: string;
  schoolAddress: string;
  academicSession: string;
  usersCount: number;
  activeUsersCount: number;
  ownersCount: number;
  studentsCount: number;
  classesCount: number;
  staffCount: number;
  hasSettingsRow: boolean;
  updatedAt: string | null;
}

interface SuperAdminUserItem {
  id: string;
  schoolId: string;
  email: string | null;
  displayName: string;
  emailVerified: boolean;
  role: string;
  approvalStatus: ApprovalStatus | string;
  isProtectedAdmin: boolean;
  isSuperAdmin: boolean;
  authProvider: string;
  authMethods: string[];
  loginCount: number;
  firstLoginAt: string;
  lastLoginAt: string;
}

interface SuperAdminStudentItem {
  id: string;
  schoolId: string;
  loginId: string;
  name: string;
  className: string;
  section: string;
  rollNo: string;
  guardianName: string;
  guardianPhone: string;
  status: string;
  updatedAt: string | null;
}

interface ImpersonationDataResponse {
  activeSession: ImpersonationSessionRecord | null;
  sessions: ImpersonationSessionRecord[];
  auditLogs: ImpersonationAuditRecord[];
  warnings?: string[];
}

export interface SuperAdminDashboardProps {
  schoolId: string;
  currentUserEmail?: string | null;
  activeImpersonation?: ImpersonationSessionRecord | null;
  onStartImpersonation: (
    target: {
      targetUserId: string;
      targetUserType: 'staff' | 'student';
      schoolId: string;
      targetName: string;
      targetRole: string;
    },
    reason: string
  ) => Promise<void>;
  onExitImpersonation: () => Promise<void>;
  onSwitchSchool?: (schoolId: string) => void;
}

function formatDateTimeShort(raw?: string | null): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusBadgeClass(status: string): string {
  if (status === 'approved' || status === 'active') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-800';
  }
  if (status === 'suspended' || status === 'revoked') {
    return 'border-rose-200 bg-rose-50 text-rose-800';
  }
  if (status === 'pending_review') {
    return 'border-amber-200 bg-amber-50 text-amber-900';
  }
  return 'border-slate-200 bg-slate-50 text-slate-700';
}

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  schoolId,
  currentUserEmail,
  activeImpersonation,
  onStartImpersonation,
  onExitImpersonation,
  onSwitchSchool,
}) => {
  const idPrefix = useId();
  const [activeTab, setActiveTab] = useState<SuperAdminTab>('overview');

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  const [schools, setSchools] = useState<SchoolDirectoryItem[]>([]);
  const [schoolsLoading, setSchoolsLoading] = useState(false);

  const [users, setUsers] = useState<SuperAdminUserItem[]>([]);
  const [students, setStudents] = useState<SuperAdminStudentItem[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);

  const [impersonationData, setImpersonationData] = useState<ImpersonationDataResponse | null>(null);
  const [logsLoading, setLogsLoading] = useState(false);

  const impersonationAuditItems = impersonationData?.auditLogs ?? overview?.recentImpersonationAudits ?? [];
  const accountAuditItems = overview?.recentAccountAudits ?? [];
  const impersonationAuditPagination = useClientPagination(impersonationAuditItems, 10, schoolId);
  const accountAuditPagination = useClientPagination(accountAuditItems, 10, schoolId);

  const [imageErrors, setImageErrors] = useState<ImageErrorEntry[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Schools create form state
  const [newSchoolId, setNewSchoolId] = useState('');
  const [newSchoolName, setNewSchoolName] = useState('');
  const [newSchoolSession, setNewSchoolSession] = useState('2026–27');
  const [newSchoolPrefix, setNewSchoolPrefix] = useState('');
  const [newSchoolCutoff, setNewSchoolCutoff] = useState('08:30');
  const [newSchoolEmail, setNewSchoolEmail] = useState('');
  const [newSchoolPhone, setNewSchoolPhone] = useState('');
  const [newSchoolAddress, setNewSchoolAddress] = useState('');
  const [creatingSchool, setCreatingSchool] = useState(false);

  // Users filter state
  const [roleFilter, setRoleFilter] = useState<UserRoleFilter>('all');
  const [schoolFilter, setSchoolFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | ApprovalStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Inspection & role edit modal state
  // Derive inspected records from the refreshed lists by id+school so a
  // profile dialog never shows (or edits) a stale copy after a refresh.
  const [inspectedUserKey, setInspectedUserKey] = useState<{ id: string; schoolId: string } | null>(null);
  const [inspectedStudentKey, setInspectedStudentKey] = useState<{ id: string; schoolId: string } | null>(null);
  const inspectedUser = useMemo(
    () => users.find((u) => u.id === inspectedUserKey?.id && u.schoolId === inspectedUserKey?.schoolId) ?? null,
    [users, inspectedUserKey],
  );
  const inspectedStudent = useMemo(
    () => students.find((s) => s.id === inspectedStudentKey?.id && s.schoolId === inspectedStudentKey?.schoolId) ?? null,
    [students, inspectedStudentKey],
  );
  const setInspectedUser = (u: SuperAdminUserItem | null) =>
    setInspectedUserKey(u ? { id: u.id, schoolId: u.schoolId } : null);
  const setInspectedStudent = (s: SuperAdminStudentItem | null) =>
    setInspectedStudentKey(s ? { id: s.id, schoolId: s.schoolId } : null);
  const [editRole, setEditRole] = useState<AssignableRole>('staff');
  const [editStatus, setEditStatus] = useState<ApprovalStatus>('approved');
  const [editReason, setEditReason] = useState('');
  const [savingUserEdit, setSavingUserEdit] = useState(false);

  // Impersonation modal state
  const [impersonateTarget, setImpersonateTarget] = useState<{
    targetUserId: string;
    targetUserType: 'staff' | 'student';
    schoolId: string;
    targetName: string;
    targetRole: string;
    secondaryLabel?: string;
  } | null>(null);
  const [impersonateReason, setImpersonateReason] = useState('');
  const [impersonateError, setImpersonateError] = useState<string | null>(null);
  const [impersonating, setImpersonating] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);

  const fetchOverview = useCallback(async () => {
    setOverviewLoading(true);
    setErrorMsg(null);
    try {
      const headers = await getFirebaseAuthHeaders({ includeImpersonation: false });
      const res = await fetch('/api/super-admin/overview', { headers, cache: 'no-store' });
      const data = (await res.json().catch(() => null)) as (OverviewResponse & { error?: string }) | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || `Failed to load platform overview (${res.status}).`);
      }
      setOverview(data);
      setImageErrors(getRecentImageErrors());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load platform overview.');
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const fetchSchools = useCallback(async () => {
    setSchoolsLoading(true);
    setErrorMsg(null);
    try {
      const headers = await getFirebaseAuthHeaders({ includeImpersonation: false });
      const res = await fetch('/api/super-admin/schools', { headers, cache: 'no-store' });
      const data = (await res.json().catch(() => null)) as {
        schools?: SchoolDirectoryItem[];
        error?: string;
      } | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || `Failed to load schools (${res.status}).`);
      }
      setSchools(Array.isArray(data.schools) ? data.schools : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load schools directory.');
    } finally {
      setSchoolsLoading(false);
    }
  }, []);

  const fetchUsers = useCallback(async () => {
    setUsersLoading(true);
    setErrorMsg(null);
    try {
      const headers = await getFirebaseAuthHeaders({ includeImpersonation: false });
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (schoolFilter) params.set('schoolId', schoolFilter);
      if (statusFilter !== 'all') params.set('status', statusFilter);

      if (roleFilter === 'student') {
        params.set('role', 'student');
        params.set('includeStudents', 'true');
      } else if (roleFilter === 'teacher') {
        params.set('role', 'teacher');
        params.set('includeStudents', 'false');
      } else if (roleFilter === 'staff') {
        params.set('role', 'staff');
        params.set('includeStudents', 'false');
      } else if (roleFilter === 'pending') {
        params.set('status', 'pending_review');
        params.set('includeStudents', 'false');
      } else if (roleFilter === 'admins') {
        params.set('includeStudents', 'false');
      } else {
        params.set('includeStudents', statusFilter === 'all' ? 'true' : 'false');
      }

      const res = await fetch(`/api/super-admin/users?${params.toString()}`, {
        headers,
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => null)) as {
        users?: SuperAdminUserItem[];
        students?: SuperAdminStudentItem[];
        error?: string;
      } | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || `Failed to load users (${res.status}).`);
      }
      setUsers(Array.isArray(data.users) ? data.users : []);
      setStudents(Array.isArray(data.students) ? data.students : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load users directory.');
    } finally {
      setUsersLoading(false);
    }
  }, [roleFilter, schoolFilter, searchQuery, statusFilter]);

  const fetchImpersonationLogs = useCallback(async () => {
    setLogsLoading(true);
    setErrorMsg(null);
    try {
      const headers = await getFirebaseAuthHeaders({ includeImpersonation: false });
      const res = await fetch('/api/super-admin/impersonate', { headers, cache: 'no-store' });
      const data = (await res.json().catch(() => null)) as (ImpersonationDataResponse & { error?: string }) | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || `Failed to load impersonation logs (${res.status}).`);
      }
      setImpersonationData(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load impersonation logs.');
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOverview();
    void fetchSchools();
    void fetchUsers();
  }, [fetchOverview, fetchSchools, fetchUsers]);

  useEffect(() => {
    if (activeTab === 'logs') {
      void fetchImpersonationLogs();
    } else if (activeTab === 'schools') {
      void fetchSchools();
    }
  }, [activeTab, fetchImpersonationLogs, fetchSchools]);

  const filteredUsers = useMemo(() => {
    if (roleFilter === 'student') return [];
    if (roleFilter === 'admins') {
      return users.filter(
        (u) => u.isSuperAdmin || u.role === 'owner' || u.role === 'admin'
      );
    }
    return users;
  }, [roleFilter, users]);

  const recentRegistrations = useMemo(() => {
    return users
      .toSorted((a, b) => (b.firstLoginAt || b.lastLoginAt).localeCompare(a.firstLoginAt || a.lastLoginAt))
      .slice(0, 6);
  }, [users]);

  const handleRefreshAll = async () => {
    setStatusMsg(null);
    await Promise.all([
      fetchOverview(),
      fetchSchools(),
      fetchUsers(),
      activeTab === 'logs' ? fetchImpersonationLogs() : Promise.resolve(),
    ]);
    setStatusMsg('Platform metrics refreshed.');
  };

  const handleCreateSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingSchool) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setCreatingSchool(true);
    try {
      const headers = await getFirebaseAuthHeaders({ includeImpersonation: false });
      const res = await fetch('/api/super-admin/schools', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          schoolId: newSchoolId.trim().toLowerCase(),
          schoolName: newSchoolName.trim(),
          academicSession: newSchoolSession.trim(),
          studentIdPrefix: newSchoolPrefix.trim(),
          cutoffTime: newSchoolCutoff.trim(),
          schoolEmail: newSchoolEmail.trim(),
          schoolPhone: newSchoolPhone.trim(),
          schoolAddress: newSchoolAddress.trim(),
        }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; school?: SchoolDirectoryItem } | null;
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Unable to create school tenant.');
      }
      setStatusMsg(`Created school tenant "${data.school?.schoolName}" (${data.school?.schoolId}).`);
      setNewSchoolId('');
      setNewSchoolName('');
      setNewSchoolPrefix('');
      setNewSchoolEmail('');
      setNewSchoolPhone('');
      setNewSchoolAddress('');
      await Promise.all([fetchSchools(), fetchOverview()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create school.');
    } finally {
      setCreatingSchool(false);
    }
  };

  const openInspectUser = (u: SuperAdminUserItem) => {
    setInspectedStudent(null);
    setInspectedUser(u);
    const normalized =
      u.role === 'owner' || u.role === 'executive' || u.role === 'staff' || u.role === 'teacher' || u.role === 'parent'
        ? u.role
        : 'staff';
    setEditRole(normalized);
    const st =
      u.approvalStatus === 'approved' || u.approvalStatus === 'suspended' || u.approvalStatus === 'pending_review'
        ? u.approvalStatus
        : 'pending_review';
    setEditStatus(st);
    setEditReason('');
  };

  const handleSaveUserChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectedUser || savingUserEdit || inspectedUser.isSuperAdmin) return;
    setSavingUserEdit(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const headers = await getFirebaseAuthHeaders({ includeImpersonation: false });
      const res = await fetch('/api/super-admin/users', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          schoolId: inspectedUser.schoolId,
          targetUserId: inspectedUser.id,
          role: editRole,
          approvalStatus: editStatus,
          reason: editReason.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Failed to update user role/status.');
      }
      setStatusMsg(`Updated ${inspectedUser.displayName} (${editRole}, ${editStatus}).`);
      setInspectedUser(null);
      await Promise.all([fetchUsers(), fetchOverview()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update user.');
    } finally {
      setSavingUserEdit(false);
    }
  };

  const handleConfirmImpersonation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!impersonateTarget || impersonating) return;
    const trimmedReason = impersonateReason.trim();
    if (trimmedReason.length < 5) {
      setImpersonateError('Impersonation reason must be at least 5 characters.');
      return;
    }
    setImpersonating(true);
    setImpersonateError(null);
    setErrorMsg(null);
    try {
      await onStartImpersonation(
        {
          targetUserId: impersonateTarget.targetUserId,
          targetUserType: impersonateTarget.targetUserType,
          schoolId: impersonateTarget.schoolId,
          targetName: impersonateTarget.targetName,
          targetRole: impersonateTarget.targetRole,
        },
        trimmedReason
      );
      setImpersonateTarget(null);
      setImpersonateReason('');
      setImpersonateError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to start impersonation session.';
      setImpersonateError(msg);
      setErrorMsg(msg);
    } finally {
      setImpersonating(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    if (revokingSessionId) return;
    setRevokingSessionId(sessionId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (activeImpersonation?.id === sessionId) {
        await onExitImpersonation();
      } else {
        const headers = await getFirebaseAuthHeaders({ includeImpersonation: false });
        const res = await fetch('/api/super-admin/impersonate', {
          method: 'POST',
          headers,
          body: JSON.stringify({ action: 'revoke', sessionId }),
        });
        const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || 'Failed to revoke impersonation session.');
        }
      }
      setStatusMsg(`Revoked impersonation session ${sessionId}.`);
      await Promise.all([fetchImpersonationLogs(), fetchOverview()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to revoke session.');
    } finally {
      setRevokingSessionId(null);
    }
  };

  const adminsTotal =
    (overview?.counts.usersByRole.owner ?? 0) +
    (overview?.counts.usersByRole.admin ?? 0) +
    (overview?.counts.usersByRole.super_admin ?? 0);
  const teachersTotal = overview?.counts.usersByRole.teacher ?? 0;
  const activeUsersTotal = overview?.counts.usersByStatus.approved ?? 0;
  const inactiveOrSuspendedTotal =
    (overview?.counts.usersByStatus.pending_review ?? 0) +
    (overview?.counts.usersByStatus.suspended ?? 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-[#0F2942]" aria-hidden="true" />
            <h1 className="font-display text-2xl font-semibold text-[#0F2942]">
              Platform Super Admin Console
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Multi-school governance, user role &amp; access control, audited impersonation, and infrastructure health
            {currentUserEmail ? (
              <>
                {' '}
                · Signed in as <span className="font-mono text-xs text-[#0F2942]">{currentUserEmail}</span>
              </>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600">
            Active Tenant: <strong className="font-mono text-[#0F2942]">{schoolId}</strong>
          </span>
          <button
            type="button"
            onClick={() => void handleRefreshAll()}
            disabled={overviewLoading || schoolsLoading || usersLoading || logsLoading}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${overviewLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </button>
        </div>
      </div>

      {/* Feedback banners */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="min-h-[28px] min-w-[28px] rounded px-2 text-rose-700 hover:bg-rose-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            {statusMsg}
          </span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="min-h-[28px] rounded px-2 text-emerald-800 hover:bg-emerald-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Super Admin sections"
        className="flex flex-wrap gap-1.5 rounded-lg border border-slate-200 bg-white p-1.5 text-xs font-medium"
      >
        {(
          [
            ['overview', 'Overview', Activity],
            ['schools', `Schools (${schools.length})`, Building2],
            ['users', 'Users & Impersonation', Users],
            ['logs', 'Logs & Platform', Server],
          ] as const
        ).map(([key, label, Icon]) => {
          const selected = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(key)}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3.5 py-1.5 transition-colors cursor-pointer ${
                selected
                  ? 'bg-[#0F2942] text-white'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-[#0F2942]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {overviewLoading && !overview ? (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-6 text-xs text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-[#0F2942]" aria-hidden="true" />
              Loading live platform metrics...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Total Schools</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F2942]">
                    {overview?.counts.schools ?? 0}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {overview?.counts.classesTotal ?? 0} classes
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Admins / Owners</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F2942]">
                    {adminsTotal}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {overview?.counts.usersByRole.executive ?? 0} executives
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Teachers</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F2942]">
                    {teachersTotal}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {overview?.counts.staffRecordsTotal ?? 0} staff records
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Students</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0F2942]">
                    {overview?.counts.studentsTotal ?? 0}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {overview?.counts.admissionsTotal ?? 0} admissions
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Active Users</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-emerald-700">
                    {activeUsersTotal}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {overview?.counts.usersTotal ?? 0} total profiles
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Pending / Suspended</p>
                  <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-700">
                    {inactiveOrSuspendedTotal}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {overview?.counts.usersByStatus.pending_review ?? 0} pending ·{' '}
                    {overview?.counts.usersByStatus.suspended ?? 0} suspended
                  </p>
                </div>
              </div>

              {/* Infrastructure & Readiness */}
              {overview?.health && (
                <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Server className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
                      <h2 className="text-sm font-semibold text-[#0F2942]">
                        Platform Health &amp; Service Readiness
                      </h2>
                    </div>
                    <span className="font-mono text-xs text-slate-600">
                      Env: <strong>{overview.health.appEnv}</strong> · DB Ping:{' '}
                      <strong>{overview.health.dbPingMs} ms</strong>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-8 text-xs">
                    {[
                      ['Database', overview.health.dbOk, overview.health.backendProvider],
                      ['Storage', overview.health.storageConfigured, overview.health.storageProvider],
                      ['Push (FCM)', overview.health.fcmConfigured, overview.health.fcmConfigured ? 'Ready' : 'Not configured'],
                      ['Email (Resend)', overview.health.resendConfigured, overview.health.resendConfigured ? 'Ready' : 'Not configured'],
                      ['WhatsApp', overview.health.whatsappConfigured, overview.health.whatsappConfigured ? 'Ready' : 'Not configured'],
                      ['Razorpay', overview.health.razorpayConfigured, overview.health.razorpayConfigured ? 'Ready' : 'Not configured'],
                      ['Cashfree', overview.health.cashfreeConfigured, overview.health.cashfreeConfigured ? 'Ready' : 'Not configured'],
                      ['Gemini AI', overview.health.geminiConfigured, overview.health.geminiConfigured ? 'Ready' : 'Not configured'],
                    ].map(([label, ok, detail]) => (
                      <div key={String(label)} className="rounded-md border border-slate-200 bg-slate-50/60 p-3">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-medium text-slate-700">{label}</span>
                          {ok ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                          )}
                        </div>
                        <p className="mt-1 truncate font-mono text-[11px] text-slate-500">{String(detail)}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Recent Registrations & Recent Admin Actions */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#0F2942]">Recent User Registrations</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('users')}
                      className="min-h-[28px] text-xs font-medium text-[#0F2942] underline underline-offset-4 cursor-pointer"
                    >
                      Manage users
                    </button>
                  </div>
                  {recentRegistrations.length === 0 ? (
                    <p className="text-xs text-slate-500">No user profiles recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 text-xs">
                      {recentRegistrations.map((u) => (
                        <div key={`${u.schoolId}-${u.id}`} className="flex items-center justify-between gap-3 py-2.5">
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-900">{u.displayName}</p>
                            <p className="truncate font-mono text-[11px] text-slate-500">
                              {u.email || u.id} · {u.schoolId}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              {getRoleDisplayLabel(u.role)}
                            </span>
                            <span
                              className={`rounded border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(
                                u.approvalStatus
                              )}`}
                            >
                              {u.approvalStatus}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#0F2942]">Recent Admin Actions</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('logs')}
                      className="min-h-[28px] text-xs font-medium text-[#0F2942] underline underline-offset-4 cursor-pointer"
                    >
                      View all logs
                    </button>
                  </div>
                  {(overview?.recentAccountAudits ?? []).length === 0 ? (
                    <p className="text-xs text-slate-500">No recent account or admin actions logged.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 text-xs">
                      {(overview?.recentAccountAudits ?? []).slice(0, 6).map((a) => (
                        <div key={a.id} className="flex items-start justify-between gap-3 py-2.5">
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900">
                              {a.action} · <span className="font-mono text-[11px]">{a.schoolId}</span>
                            </p>
                            <p className="truncate text-[11px] text-slate-500">
                              Actor: {a.actorEmail || a.actorUid} → Target: {a.targetEmail || a.targetUid}
                            </p>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-slate-400">
                            {formatDateTimeShort(a.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Outbox Notification Errors & Client Image Errors */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#0F2942]">Outbox Notification Errors</h2>
                    <span className="font-mono text-[11px] text-slate-500">
                      Sent: {overview?.notificationsSummary.sent ?? 0} · Failed:{' '}
                      {overview?.notificationsSummary.failed ?? 0} · Pending:{' '}
                      {overview?.notificationsSummary.pending ?? 0}
                    </span>
                  </div>
                  {(overview?.notificationsSummary.recentErrors ?? []).length === 0 ? (
                    <p className="text-xs text-emerald-700">No recent notification delivery failures.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 text-xs">
                      {overview!.notificationsSummary.recentErrors.map((err) => (
                        <div key={err.id} className="py-2.5 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-rose-800">
                              {err.channel} · {err.eventType}
                            </span>
                            <span className="font-mono text-[11px] text-slate-400">
                              {formatDateTimeShort(err.createdAt)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600">
                            {err.recipient} ({err.schoolId})
                          </p>
                          {err.lastError && (
                            <p className="font-mono text-[11px] text-rose-700">{err.lastError}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#0F2942]">Client Image Load Errors</h2>
                    <span className="font-mono text-[11px] text-slate-500">
                      {imageErrors.length} recorded in session
                    </span>
                  </div>
                  {imageErrors.length === 0 ? (
                    <p className="text-xs text-emerald-700">No broken image loads observed in this browser session.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 text-xs">
                      {imageErrors.map((img, idx) => (
                        <div key={`${img.timestamp}-${idx}`} className="py-2 space-y-0.5">
                          <p className="truncate font-mono text-[11px] text-rose-700">{img.url}</p>
                          <p className="text-[11px] text-slate-500">
                            {img.r2Key ? `Key: ${img.r2Key} · ` : ''}
                            {formatDateTimeShort(img.timestamp)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: SCHOOLS */}
      {activeTab === 'schools' && (
        <div className="space-y-6">
          <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#0F2942]">School Tenants Directory</h2>
              <span className="text-xs text-slate-500">{schools.length} school(s) registered</span>
            </div>
            {schoolsLoading && schools.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <Loader2 className="h-4 w-4 animate-spin text-[#0F2942]" aria-hidden="true" />
                Loading schools...
              </div>
            ) : schools.length === 0 ? (
              <p className="text-xs text-slate-500">No schools found.</p>
            ) : (
              <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                      <th scope="col" className="py-2.5 pr-4">School</th>
                      <th scope="col" className="py-2.5 pr-4">Session &amp; ID Prefix</th>
                      <th scope="col" className="py-2.5 pr-4">Students</th>
                      <th scope="col" className="py-2.5 pr-4">Staff</th>
                      <th scope="col" className="py-2.5 pr-4">Users</th>
                      <th scope="col" className="py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {schools.map((s) => {
                      const isCurrent = s.schoolId === schoolId;
                      return (
                        <tr key={s.schoolId} className={isCurrent ? 'bg-[#0F2942]/[0.03]' : ''}>
                          <td className="py-3 pr-4">
                            <p className="font-semibold text-[#0F2942]">{s.schoolName}</p>
                            <p className="font-mono text-[11px] text-slate-500">{s.schoolId}</p>
                          </td>
                          <td className="py-3 pr-4">
                            <p className="text-slate-800">{s.academicSession || '2026–27'}</p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {s.studentIdPrefix} · Cut-off {s.cutoffTime}
                            </p>
                          </td>
                          <td className="py-3 pr-4 font-mono tabular-nums text-slate-800">
                            {s.studentsCount}
                          </td>
                          <td className="py-3 pr-4 font-mono tabular-nums text-slate-800">
                            {s.staffCount}
                          </td>
                          <td className="py-3 pr-4">
                            <p className="font-mono tabular-nums text-slate-800">
                              {s.usersCount} total ({s.activeUsersCount} active)
                            </p>
                            <p className="text-[11px] text-slate-500">{s.ownersCount} owner(s)</p>
                          </td>
                          <td className="py-3 text-right">
                            {onSwitchSchool && (
                              <button
                                type="button"
                                disabled={isCurrent}
                                onClick={() => onSwitchSchool(s.schoolId)}
                                className={`inline-flex min-h-[30px] items-center rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                                  isCurrent
                                    ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 cursor-default'
                                    : 'border border-slate-300 bg-white text-[#0F2942] hover:bg-slate-50'
                                }`}
                              >
                                {isCurrent ? 'Active Tenant' : 'Switch Active School'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Create School Form */}
          <form
            onSubmit={(e) => void handleCreateSchool(e)}
            className="rounded-lg border border-slate-200 bg-white p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Plus className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[#0F2942]">Create New School Tenant</h2>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <div>
                <label htmlFor={`${idPrefix}-school-id`} className="block font-medium text-slate-700">
                  School Slug ID *
                </label>
                <input
                  id={`${idPrefix}-school-id`}
                  type="text"
                  required
                  value={newSchoolId}
                  onChange={(e) => setNewSchoolId(e.target.value)}
                  placeholder="green-valley-academy"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label htmlFor={`${idPrefix}-school-name`} className="block font-medium text-slate-700">
                  School Display Name *
                </label>
                <input
                  id={`${idPrefix}-school-name`}
                  type="text"
                  required
                  value={newSchoolName}
                  onChange={(e) => setNewSchoolName(e.target.value)}
                  placeholder="Green Valley Academy"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor={`${idPrefix}-school-session`} className="block font-medium text-slate-700">
                  Academic Session
                </label>
                <input
                  id={`${idPrefix}-school-session`}
                  type="text"
                  value={newSchoolSession}
                  onChange={(e) => setNewSchoolSession(e.target.value)}
                  placeholder="2026–27"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor={`${idPrefix}-school-prefix`} className="block font-medium text-slate-700">
                  Student ID Prefix
                </label>
                <input
                  id={`${idPrefix}-school-prefix`}
                  type="text"
                  value={newSchoolPrefix}
                  onChange={(e) => setNewSchoolPrefix(e.target.value)}
                  placeholder="GVA-2026-"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label htmlFor={`${idPrefix}-school-cutoff`} className="block font-medium text-slate-700">
                  Attendance Cut-Off
                </label>
                <input
                  id={`${idPrefix}-school-cutoff`}
                  type="time"
                  value={newSchoolCutoff}
                  onChange={(e) => setNewSchoolCutoff(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label htmlFor={`${idPrefix}-school-email`} className="block font-medium text-slate-700">
                  Contact Email
                </label>
                <input
                  id={`${idPrefix}-school-email`}
                  type="email"
                  value={newSchoolEmail}
                  onChange={(e) => setNewSchoolEmail(e.target.value)}
                  placeholder="admin@greenvalley.edu.in"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor={`${idPrefix}-school-phone`} className="block font-medium text-slate-700">
                  Contact Phone
                </label>
                <PhoneInput
                  id={`${idPrefix}-school-phone`}
                  aria-label="School phone number"
                  value={newSchoolPhone}
                  onChange={(e) => setNewSchoolPhone(e.target.value)}
                  placeholder="98765 43210"
                  className="mt-1 w-full"
                />
              </div>
              <div>
                <label htmlFor={`${idPrefix}-school-address`} className="block font-medium text-slate-700">
                  Address
                </label>
                <input
                  id={`${idPrefix}-school-address`}
                  type="text"
                  value={newSchoolAddress}
                  onChange={(e) => setNewSchoolAddress(e.target.value)}
                  placeholder="Campus address"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creatingSchool}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
              >
                {creatingSchool ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {creatingSchool ? 'Creating School...' : 'Create School Tenant'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 3: USERS & IMPERSONATION */}
      {activeTab === 'users' && (
        <div className="space-y-5">
          <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'All'],
                    ['admins', 'Admins'],
                    ['teacher', 'Teachers'],
                    ['student', 'Students'],
                    ['staff', 'Staff'],
                    ['pending', 'Pending'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setRoleFilter(key)}
                    className={`min-h-[30px] rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      roleFilter === key
                        ? 'border-[#0F2942] bg-[#0F2942] text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div>
                  <label htmlFor={`${idPrefix}-school-filter`} className="sr-only">
                    Filter by school
                  </label>
                  <select
                    id={`${idPrefix}-school-filter`}
                    value={schoolFilter}
                    onChange={(e) => setSchoolFilter(e.target.value)}
                    className="min-h-[32px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="">All Schools</option>
                    {schools.map((s) => (
                      <option key={s.schoolId} value={s.schoolId}>
                        {s.schoolName} ({s.schoolId})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor={`${idPrefix}-status-filter`} className="sr-only">
                    Filter by approval status
                  </label>
                  <select
                    id={`${idPrefix}-status-filter`}
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as 'all' | ApprovalStatus)}
                    className="min-h-[32px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="all">All Statuses</option>
                    <option value="approved">Approved</option>
                    <option value="pending_review">Pending Review</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>

                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <label htmlFor={`${idPrefix}-user-search`} className="sr-only">
                    Search users or students
                  </label>
                  <input
                    id={`${idPrefix}-user-search`}
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search name, email, userId, loginId..."
                    className="min-h-[32px] w-60 rounded-md border border-slate-300 pl-8 pr-3 py-1.5"
                  />
                </div>
              </div>
            </div>

            {usersLoading && (
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <Loader2 className="h-4 w-4 animate-spin text-[#0F2942]" aria-hidden="true" />
                Loading matching accounts...
              </div>
            )}

            {/* Staff / Admin / Parent User Profiles */}
            {roleFilter !== 'student' && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Staff, Teachers &amp; Admin Accounts ({filteredUsers.length})
                </h3>
                {filteredUsers.length === 0 ? (
                  <p className="rounded-md border border-slate-100 bg-slate-50 p-4 text-xs text-slate-500">
                    No matching staff/user profiles found for the selected filters.
                  </p>
                ) : (
                  <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                          <th scope="col" className="py-2 pr-3">Account</th>
                          <th scope="col" className="py-2 pr-3">School</th>
                          <th scope="col" className="py-2 pr-3">Role</th>
                          <th scope="col" className="py-2 pr-3">Status</th>
                          <th scope="col" className="py-2 pr-3">Last Login</th>
                          <th scope="col" className="py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredUsers.map((u) => (
                          <tr key={`${u.schoolId}-${u.id}`}>
                            <td className="py-2.5 pr-3">
                              <p className="font-medium text-slate-900">{u.displayName}</p>
                              <p className="font-mono text-[11px] text-slate-500">
                                {u.email || u.id}
                              </p>
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-700">
                              {u.schoolId}
                            </td>
                            <td className="py-2.5 pr-3">
                              <span
                                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                                  u.isSuperAdmin
                                    ? 'border-indigo-200 bg-indigo-50 text-indigo-900'
                                    : 'border-slate-200 bg-slate-50 text-slate-700'
                                }`}
                              >
                                {u.isSuperAdmin && <ShieldCheck className="h-3 w-3" aria-hidden="true" />}
                                {getRoleDisplayLabel(u.role)}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3">
                              <span
                                className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(
                                  u.approvalStatus
                                )}`}
                              >
                                {u.approvalStatus}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-500">
                              {formatDateTimeShort(u.lastLoginAt)} ({u.loginCount}×)
                            </td>
                            <td className="py-2.5 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openInspectUser(u)}
                                  className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  <UserCog className="h-3.5 w-3.5" aria-hidden="true" />
                                  {u.isSuperAdmin ? 'Inspect' : 'Manage'}
                                </button>
                                {!u.isSuperAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setImpersonateTarget({
                                        targetUserId: u.id,
                                        targetUserType: 'staff',
                                        schoolId: u.schoolId,
                                        targetName: u.displayName,
                                        targetRole: u.role,
                                        secondaryLabel: u.email || u.id,
                                      });
                                      setImpersonateReason('');
                                    }}
                                    className="inline-flex min-h-[30px] items-center gap-1 rounded-md bg-[#0F2942] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
                                  >
                                    <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                    Impersonate
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Students */}
            {(roleFilter === 'all' || roleFilter === 'student') && (
              <div className="space-y-2 border-t border-slate-100 pt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Student Portal Accounts ({students.length})
                </h3>
                {students.length === 0 ? (
                  <p className="rounded-md border border-slate-100 bg-slate-50 p-4 text-xs text-slate-500">
                    No matching student accounts found.
                  </p>
                ) : (
                  <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                          <th scope="col" className="py-2 pr-3">Student</th>
                          <th scope="col" className="py-2 pr-3">School</th>
                          <th scope="col" className="py-2 pr-3">Class</th>
                          <th scope="col" className="py-2 pr-3">Guardian</th>
                          <th scope="col" className="py-2 pr-3">Status</th>
                          <th scope="col" className="py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {students.map((s) => (
                          <tr key={`${s.schoolId}-${s.id}`}>
                            <td className="py-2.5 pr-3">
                              <p className="font-medium text-slate-900">{s.name}</p>
                              <p className="font-mono text-[11px] text-slate-500">
                                {s.loginId} · Roll #{s.rollNo || '—'}
                              </p>
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-700">
                              {s.schoolId}
                            </td>
                            <td className="py-2.5 pr-3 text-slate-700">
                              {s.className}
                              {s.section ? `-${s.section}` : ''}
                            </td>
                            <td className="py-2.5 pr-3 text-slate-600">
                              {s.guardianName || '—'}
                              {s.guardianPhone ? ` (${s.guardianPhone})` : ''}
                            </td>
                            <td className="py-2.5 pr-3">
                              <span
                                className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(
                                  s.status
                                )}`}
                              >
                                {s.status}
                              </span>
                            </td>
                            <td className="py-2.5 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setInspectedUser(null);
                                    setInspectedStudent(s);
                                  }}
                                  className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                  Inspect
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setImpersonateTarget({
                                      targetUserId: s.id,
                                      targetUserType: 'student',
                                      schoolId: s.schoolId,
                                      targetName: s.name,
                                      targetRole: 'student',
                                      secondaryLabel: s.loginId,
                                    });
                                    setImpersonateReason('');
                                  }}
                                  className="inline-flex min-h-[30px] items-center gap-1 rounded-md bg-[#0F2942] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
                                >
                                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                  Impersonate
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: LOGS & PLATFORM */}
      {activeTab === 'logs' && (
        <div className="space-y-6">
          {/* Active & Historical Impersonation Sessions */}
          <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#0F2942]">
                Active &amp; Historical Impersonation Sessions
              </h2>
              {logsLoading && (
                <Loader2 className="h-4 w-4 animate-spin text-[#0F2942]" aria-hidden="true" />
              )}
            </div>
            {(impersonationData?.sessions ?? overview?.recentImpersonationSessions ?? []).length === 0 ? (
              <p className="text-xs text-slate-500">No impersonation sessions recorded yet.</p>
            ) : (
              <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                      <th scope="col" className="py-2 pr-3">Target</th>
                      <th scope="col" className="py-2 pr-3">School</th>
                      <th scope="col" className="py-2 pr-3">Reason</th>
                      <th scope="col" className="py-2 pr-3">Status</th>
                      <th scope="col" className="py-2 pr-3">Timing</th>
                      <th scope="col" className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(impersonationData?.sessions ?? overview?.recentImpersonationSessions ?? []).map(
                      (sess) => (
                        <tr key={sess.id}>
                          <td className="py-2.5 pr-3">
                            <p className="font-medium text-slate-900">
                              {sess.targetUserName}{' '}
                              <span className="font-mono text-[11px] text-slate-500">
                                ({sess.targetUserRole})
                              </span>
                            </p>
                            <p className="font-mono text-[11px] text-slate-500">
                              By {sess.superAdminEmail || sess.superAdminUid}
                            </p>
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-700">
                            {sess.schoolId}
                          </td>
                          <td className="py-2.5 pr-3 text-slate-700 max-w-[260px]">
                            {sess.reason}
                          </td>
                          <td className="py-2.5 pr-3">
                            <span
                              className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(
                                sess.status
                              )}`}
                            >
                              {sess.status}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-500">
                            <p>Start: {formatDateTimeShort(sess.startedAt)}</p>
                            <p>
                              {sess.endedAt
                                ? `Ended: ${formatDateTimeShort(sess.endedAt)} (${sess.durationSeconds ?? 0}s)`
                                : `Expires: ${formatDateTimeShort(sess.expiresAt)}`}
                            </p>
                          </td>
                          <td className="py-2.5 text-right">
                            {sess.status === 'active' && (
                              <button
                                type="button"
                                disabled={revokingSessionId === sess.id}
                                onClick={() => void handleRevokeSession(sess.id)}
                                className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-800 hover:bg-rose-100 disabled:opacity-60 cursor-pointer"
                              >
                                {revokingSessionId === sess.id ? 'Revoking...' : 'Revoke'}
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Impersonation Audit Trail */}
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="p-5 pb-3">
              <h2 className="text-sm font-semibold text-[#0F2942]">Impersonation Audit Trail</h2>
            </div>
            {impersonationAuditItems.length === 0 ? (
              <p className="px-5 pb-5 text-xs text-slate-500">No impersonation audit events recorded yet.</p>
            ) : (
              <>
                <div className="divide-y divide-slate-100 px-5 text-xs">
                  {impersonationAuditPagination.pageItems.map((log) => (
                    <div key={log.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-medium text-slate-900">
                          {log.action} ·{' '}
                          <span className="font-mono text-[11px] text-[#0F2942]">{log.targetUserId}</span> ({log.targetUserRole})
                        </p>
                        <p className="text-[11px] text-slate-600">
                          School: <span className="font-mono">{log.schoolId}</span> · Admin: {log.superAdminEmail}
                          {log.ipAddress ? ` · IP: ${log.ipAddress}` : ''}
                        </p>
                        {log.details && Object.keys(log.details).length > 0 && (
                          <p className="font-mono text-[11px] text-slate-500 break-all">
                            {JSON.stringify(log.details)}
                          </p>
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 shrink-0">
                        {formatDateTimeShort(log.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
                <ClientPaginationBar
                  page={impersonationAuditPagination.page}
                  pageSize={impersonationAuditPagination.pageSize}
                  totalItems={impersonationAuditPagination.totalItems}
                  totalPages={impersonationAuditPagination.totalPages}
                  startIndex={impersonationAuditPagination.startIndex}
                  endIndex={impersonationAuditPagination.endIndex}
                  label="impersonation logs"
                  onPageSizeChange={impersonationAuditPagination.setPageSize}
                  onPrev={impersonationAuditPagination.prevPage}
                  onNext={impersonationAuditPagination.nextPage}
                />
              </>
            )}
          </div>

          {/* Account & System Audit Logs + Outbox/Error Logs */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="p-5 pb-3">
                <h2 className="text-sm font-semibold text-[#0F2942]">Account &amp; Role Audit Logs</h2>
              </div>
              {accountAuditItems.length === 0 ? (
                <p className="px-5 pb-5 text-xs text-slate-500">No account audit entries found.</p>
              ) : (
                <>
                  <div className="divide-y divide-slate-100 px-5 text-xs">
                    {accountAuditPagination.pageItems.map((a) => (
                      <div key={a.id} className="py-2.5 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900">
                            {a.action} ({a.schoolId})
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">
                            {formatDateTimeShort(a.createdAt)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600">
                          Actor: {a.actorEmail || a.actorUid} → Target: {a.targetEmail || a.targetUid}
                        </p>
                      </div>
                    ))}
                  </div>
                  <ClientPaginationBar
                    page={accountAuditPagination.page}
                    pageSize={accountAuditPagination.pageSize}
                    totalItems={accountAuditPagination.totalItems}
                    totalPages={accountAuditPagination.totalPages}
                    startIndex={accountAuditPagination.startIndex}
                    endIndex={accountAuditPagination.endIndex}
                    label="account audit logs"
                    onPageSizeChange={accountAuditPagination.setPageSize}
                    onPrev={accountAuditPagination.prevPage}
                    onNext={accountAuditPagination.nextPage}
                  />
                </>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[#0F2942]">
                Platform Infrastructure Status (Read-Only)
              </h2>
              {overview?.health ? (
                <div className="divide-y divide-slate-100 text-xs">
                  <div className="flex justify-between py-2">
                    <span className="text-slate-600">Environment</span>
                    <span className="font-mono text-slate-900">{overview.health.appEnv}</span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-slate-600">Backend &amp; DB Ping</span>
                    <span className="font-mono text-slate-900">
                      {overview.health.backendProvider} · {overview.health.dbOk ? 'OK' : 'Error'} ({overview.health.dbPingMs} ms)
                    </span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-slate-600">Storage Provider</span>
                    <span className="font-mono text-slate-900">
                      {overview.health.storageProvider} ({overview.health.storageConfigured ? 'Configured' : 'Unconfigured'})
                    </span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-slate-600">FCM Push / Resend Email</span>
                    <span className="font-mono text-slate-900">
                      FCM: {overview.health.fcmConfigured ? 'Ready' : 'No'} · Resend:{' '}
                      {overview.health.resendConfigured ? 'Ready' : 'No'}
                    </span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-slate-600">Payments (Razorpay / Cashfree)</span>
                    <span className="font-mono text-slate-900">
                      Razorpay: {overview.health.razorpayConfigured ? 'Ready' : 'No'} · Cashfree:{' '}
                      {overview.health.cashfreeConfigured ? 'Ready' : 'No'}
                    </span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-slate-600">WhatsApp / Gemini</span>
                    <span className="font-mono text-slate-900">
                      WhatsApp: {overview.health.whatsappConfigured ? 'Ready' : 'No'} · Gemini:{' '}
                      {overview.health.geminiConfigured ? 'Ready' : 'No'}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Infrastructure summary unavailable.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* User Inspection & Role Management Modal */}
      <ModalDialog
        open={Boolean(inspectedUser)}
        onClose={() => setInspectedUser(null)}
        title={inspectedUser ? `Account Profile — ${inspectedUser.displayName}` : undefined}
        showCloseButton
        maxWidthClass="max-w-lg"
      >
        {inspectedUser && (
          <form onSubmit={(e) => void handleSaveUserChanges(e)} className="space-y-4 text-xs">
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">User ID</span>
                <span className="font-mono text-slate-900 break-all">{inspectedUser.id}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Email</span>
                <span className="font-mono text-slate-900">
                  {inspectedUser.email || '—'} {inspectedUser.emailVerified ? '(Verified)' : '(Unverified)'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">School</span>
                <span className="font-mono text-slate-900">{inspectedUser.schoolId}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Auth Provider</span>
                <span className="font-mono text-slate-900">
                  {inspectedUser.authMethods.join(', ') || inspectedUser.authProvider}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">First / Last Login</span>
                <span className="font-mono text-slate-900">
                  {formatDateTimeShort(inspectedUser.firstLoginAt)} / {formatDateTimeShort(inspectedUser.lastLoginAt)}
                </span>
              </div>
            </div>

            {inspectedUser.isSuperAdmin || isSuperAdminRole(inspectedUser.role) ? (
              <div className="rounded-md border border-indigo-200 bg-indigo-50 p-3 text-indigo-950">
                Platform Super Admin accounts are protected and cannot be demoted, suspended, or impersonated.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor={`${idPrefix}-edit-role`} className="block font-medium text-slate-700">
                      Assigned School Role
                    </label>
                    <select
                      id={`${idPrefix}-edit-role`}
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value as AssignableRole)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2"
                    >
                      {ASSIGNABLE_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`${idPrefix}-edit-status`} className="block font-medium text-slate-700">
                      Access Status
                    </label>
                    <select
                      id={`${idPrefix}-edit-status`}
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as ApprovalStatus)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2"
                    >
                      <option value="approved">Approved</option>
                      <option value="pending_review">Pending Review</option>
                      <option value="suspended">Suspended</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label htmlFor={`${idPrefix}-edit-reason`} className="block font-medium text-slate-700">
                    Audit Note / Reason (Optional)
                  </label>
                  <input
                    id={`${idPrefix}-edit-reason`}
                    type="text"
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder="Reason for role or status change..."
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setInspectedUser(null)}
                    className="min-h-[34px] rounded-md border border-slate-300 bg-white px-3.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={savingUserEdit}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-1.5 font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
                  >
                    {savingUserEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                    Save Changes
                  </button>
                </div>
              </>
            )}
          </form>
        )}
      </ModalDialog>

      {/* Student Inspection Modal */}
      <ModalDialog
        open={Boolean(inspectedStudent)}
        onClose={() => setInspectedStudent(null)}
        title={inspectedStudent ? `Student Profile — ${inspectedStudent.name}` : undefined}
        showCloseButton
        maxWidthClass="max-w-md"
      >
        {inspectedStudent && (
          <div className="space-y-4 text-xs">
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Student ID</span>
                <span className="font-mono text-slate-900">{inspectedStudent.id}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Login ID</span>
                <span className="font-mono text-slate-900">{inspectedStudent.loginId}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">School</span>
                <span className="font-mono text-slate-900">{inspectedStudent.schoolId}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Class / Roll</span>
                <span className="text-slate-900">
                  {inspectedStudent.className}
                  {inspectedStudent.section ? `-${inspectedStudent.section}` : ''} · Roll #
                  {inspectedStudent.rollNo || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Guardian</span>
                <span className="text-slate-900">
                  {inspectedStudent.guardianName || '—'} ({inspectedStudent.guardianPhone || '—'})
                </span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setInspectedStudent(null)}
                className="min-h-[34px] rounded-md border border-slate-300 bg-white px-3.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const s = inspectedStudent;
                  setInspectedStudent(null);
                  setImpersonateTarget({
                    targetUserId: s.id,
                    targetUserType: 'student',
                    schoolId: s.schoolId,
                    targetName: s.name,
                    targetRole: 'student',
                    secondaryLabel: s.loginId,
                  });
                  setImpersonateReason('');
                  setImpersonateError(null);
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-1.5 font-medium text-white hover:bg-[#1A3D5C] cursor-pointer"
              >
                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Impersonate Student
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Start Impersonation Modal */}
      <ModalDialog
        open={Boolean(impersonateTarget)}
        onClose={() => {
          if (!impersonating) {
            setImpersonateTarget(null);
            setImpersonateError(null);
          }
        }}
        title="Start Audited Impersonation Session"
        showCloseButton={!impersonating}
        maxWidthClass="max-w-md"
      >
        {impersonateTarget && (
          <form onSubmit={(e) => void handleConfirmImpersonation(e)} className="space-y-4 text-xs">
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-1">
              <p className="font-semibold text-[#0F2942]">{impersonateTarget.targetName}</p>
              <p className="text-slate-600">
                Role: <strong className="font-mono">{impersonateTarget.targetRole}</strong> · Type:{' '}
                <strong className="font-mono">{impersonateTarget.targetUserType}</strong> · School:{' '}
                <strong className="font-mono">{impersonateTarget.schoolId}</strong>
              </p>
              {impersonateTarget.secondaryLabel && (
                <p className="font-mono text-[11px] text-slate-500">{impersonateTarget.secondaryLabel}</p>
              )}
            </div>

            <div
              role="note"
              className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-950"
            >
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                <strong>Security Notice:</strong> Password is never viewed or modified. All actions are audited.
              </span>
            </div>

            <div>
              <label htmlFor={`${idPrefix}-impersonate-reason`} className="block font-medium text-slate-700">
                Impersonation Reason (Required, min 5 characters) *
              </label>
              <textarea
                id={`${idPrefix}-impersonate-reason`}
                rows={3}
                required
                minLength={5}
                value={impersonateReason}
                onChange={(e) => {
                  setImpersonateReason(e.target.value);
                  if (impersonateError && e.target.value.trim().length >= 5) {
                    setImpersonateError(null);
                  }
                }}
                placeholder="e.g., Investigating fee receipt or timetable visibility issue reported by school admin"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
              />
            </div>

            {impersonateError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
                <span>{impersonateError}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={impersonating}
                onClick={() => {
                  setImpersonateTarget(null);
                  setImpersonateError(null);
                }}
                className="min-h-[36px] rounded-md border border-slate-300 bg-white px-3.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={impersonating || impersonateReason.trim().length < 5}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-1.5 font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-60 cursor-pointer"
              >
                {impersonating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {impersonating ? 'Starting Session...' : 'Start Impersonation'}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </div>
  );
};
