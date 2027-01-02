'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Calendar,
  CheckCircle2,
  CreditCard,
  Edit3,
  Eye,
  FileText,
  Globe,
  History,
  Loader2,
  Lock,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { isOwnerRole, isSuperAdminRole } from '../../lib/auth/permissions';
import {
  formatPaiseInr,
  paiseToRupees,
  rupeesToPaise,
} from '../../lib/fees/engine';
import { formatClassLabel } from '../../lib/erpHelpers';
import {
  normalizeUnknownFeePeriods,
  smsDiagnosticsLabel,
  smsReminderLabel,
  unknownFeeBannerText,
  type SmsStatusDiagnostics,
} from '../../lib/fees/reminderDiagnostics';
import { getPresignedDownloadUrl } from '../../lib/storage/r2';
import { SafeImage } from '../SafeImage';
import { ModalDialog } from '../ui/ModalDialog';
import { SlidingTabPill } from '../ui/motion';
import { UnifiedFileUploader, type UploadedAsset, type UploadFolder } from '../ui/UnifiedFileUploader';
import type {
  BillingAuditLog,
  BillingSettings,
  FeeInvoice,
  FeeLedgerEntry,
  FeeOffer,
  FeeOfferScope,
  FeeOfferType,
  FeePaymentSubmission,
  FeePaymentSubmissionStatus,
  FeeReceipt,
  SchoolClass,
  StudentFeeEnrollment,
  FeeReconciliationIssue,
  MonthlyFeeLedger,
  StudentFinancialSummary,
  StudentRecord,
} from '../../types/erp';
import { friendlyMonthLabel, parseOptionalNumber, PhoneInput, PremiumDateInput, PremiumNumberInput, validateNumericDraft } from '@/components/ui/FormControls';
import { useVersionSyncRefresh } from '../../lib/sync/useVersionSync';
import { FeeLedgerPanel, allocationsFromEditor, rupeesTextToPaise } from './FeeLedgerPanel';
import type { FeeLedgerDto } from '../../lib/fees/dto';
import {
  mergeAuthoritativeRecord,
  reconcileEditingDraft,
  resolveSelectionId,
  snapshotJsonEqual,
} from '../../lib/snapshotMerge';

export type FeeSubTabKey =
  | 'counter'
  | 'student_overview'
  | 'verifications'
  | 'offers'
  | 'settings';

interface FeeSubTabBarProps {
  activeTab: FeeSubTabKey;
  onTabChange: (tab: FeeSubTabKey) => void;
  pendingCount?: number;
}

const FEE_SUB_TABS: { key: FeeSubTabKey; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'counter', label: 'Counter & Receipts', shortLabel: 'Counter', icon: FileText },
  { key: 'student_overview', label: 'Student Billing Overview', shortLabel: 'Students', icon: Users },
  { key: 'verifications', label: 'Pending Verifications', shortLabel: 'Verifications', icon: ShieldAlert },
  { key: 'offers', label: 'Offers & Bundles', shortLabel: 'Offers', icon: Tag },
  { key: 'settings', label: 'QR & Billing Settings', shortLabel: 'QR & Settings', icon: QrCode },
];

export const FeeSubTabBar: React.FC<FeeSubTabBarProps> = ({
  activeTab,
  onTabChange,
  pendingCount = 0,
}) => {
  const items = FEE_SUB_TABS.map((tab) => {
    const Icon = tab.icon;
    const active = activeTab === tab.key;
    return {
      value: tab.key,
      icon: <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      label: (
        <>
          <span className="hidden sm:inline">{tab.label}</span>
          <span className="sm:hidden">{tab.shortLabel}</span>
        </>
      ),
      badge:
        tab.key === 'verifications' && pendingCount > 0 ? (
          <span
            className={`ml-0.5 inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
              active ? 'bg-amber-400 text-[#0F2942]' : 'bg-amber-100 text-amber-800 border border-amber-300'
            }`}
          >
            {pendingCount}
          </span>
        ) : undefined,
    };
  });

  return (
    <div className="overflow-x-auto no-print">
      <SlidingTabPill
        items={items}
        value={activeTab}
        onChange={onTabChange}
        ariaLabel="Fee management sections"
        size="sm"
        className="border border-slate-200/90 bg-slate-100/90"
        activeTabClassName="text-white"
        inactiveTabClassName="text-slate-600 hover:text-[#0F2942]"
        pillClassName="bg-[#0F2942] shadow-sm"
      />
    </div>
  );
};

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = await auth.currentUser?.getIdToken?.();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Proceed gracefully if token isn't available in current session mode
  }
  return headers;
}

async function feeApiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: {
      ...headers,
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Request failed (HTTP ${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

// Defensive normalizers for both erp.ts and API contract shapes
function normalizeSubmission(raw: Record<string, unknown>): FeePaymentSubmission {
  const submittedAmount = Number(raw.submittedAmountPaise ?? raw.claimedAmountPaise ?? 0);
  const selectedPeriods = Array.isArray(raw.selectedPeriods)
    ? (raw.selectedPeriods as string[])
    : Array.isArray(raw.billingPeriods)
      ? (raw.billingPeriods as string[])
      : [];
  const selectedInvoiceIds = Array.isArray(raw.selectedInvoiceIds)
    ? (raw.selectedInvoiceIds as string[])
    : [];
  return {
    id: String(raw.id ?? ''),
    schoolId: String(raw.schoolId ?? ''),
    studentId: String(raw.studentId ?? ''),
    studentName: raw.studentName ? String(raw.studentName) : undefined,
    className: raw.className ? String(raw.className) : undefined,
    idempotencyKey: String(raw.idempotencyKey ?? ''),
    selectedInvoiceIds,
    selectedPeriods,
    requestedAllocations: Array.isArray(raw.requestedAllocations) ? raw.requestedAllocations as FeePaymentSubmission['requestedAllocations'] : [],
    unallocatedPaise: Number(raw.unallocatedPaise ?? 0),
    offerId: raw.offerId ? String(raw.offerId) : null,
    quotedBasePaise: Number(raw.quotedBasePaise ?? submittedAmount),
    quotedDiscountPaise: Number(raw.quotedDiscountPaise ?? 0),
    submittedAmountPaise: submittedAmount,
    verifiedAmountPaise:
      raw.verifiedAmountPaise !== null && raw.verifiedAmountPaise !== undefined
        ? Number(raw.verifiedAmountPaise)
        : null,
    paymentMode: (raw.paymentMode as FeePaymentSubmission['paymentMode']) || 'upi',
    referenceUtr: raw.referenceUtr
      ? String(raw.referenceUtr)
      : raw.utrRef
        ? String(raw.utrRef)
        : undefined,
    proofUrl: raw.proofUrl ? String(raw.proofUrl) : undefined,
    proofR2Key: raw.proofR2Key
      ? String(raw.proofR2Key)
      : raw.proofStorageKey
        ? String(raw.proofStorageKey)
        : undefined,
    notes: raw.notes
      ? String(raw.notes)
      : raw.remarks
        ? String(raw.remarks)
        : undefined,
    status: (raw.status as FeePaymentSubmissionStatus) || 'pending_verification',
    rejectionReason: raw.rejectionReason ? String(raw.rejectionReason) : null,
    verifiedById: raw.verifiedById ? String(raw.verifiedById) : null,
    verifiedByName: raw.verifiedByName ? String(raw.verifiedByName) : null,
    verifiedAt: raw.verifiedAt ? String(raw.verifiedAt) : null,
    submittedById: raw.submittedById ? String(raw.submittedById) : null,
    submittedByName: raw.submittedByName ? String(raw.submittedByName) : null,
    submittedAt: String(raw.submittedAt ?? raw.paymentDate ?? raw.createdAt ?? new Date().toISOString()),
    updatedAt: String(raw.updatedAt ?? raw.submittedAt ?? new Date().toISOString()),
  };
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateOnly(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function currentYearMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    paid: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    verified: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    active: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    pending_verification: 'bg-amber-50 text-amber-800 border-amber-200',
    partial: 'bg-sky-50 text-sky-800 border-sky-200',
    unpaid: 'bg-rose-50 text-rose-800 border-rose-200',
    rejected: 'bg-rose-50 text-rose-800 border-rose-200',
    void: 'bg-slate-100 text-slate-600 border-slate-200',
    advance: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    advance_credit: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    advance_applied: 'bg-slate-100 text-slate-700 border-slate-200',
    paused: 'bg-amber-50 text-amber-800 border-amber-200',
    withdrawn: 'bg-slate-100 text-slate-600 border-slate-200',
  };
  const labels: Record<string, string> = {
    pending_verification: 'Pending Verification',
    advance_credit: 'Advance Credit',
    advance_applied: 'Advance Applied',
    payment_verified: 'Payment Verified',
    invoice_charge: 'Invoice Charge',
    discount_applied: 'Discount',
    late_fee: 'Late Fee',
  };
  const label = labels[status] || status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const cls = styles[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${cls}`}>
      {label}
    </span>
  );
}

interface FeedbackBanner {
  tone: 'ok' | 'err' | 'info';
  text: string;
}

const FeedbackAlert: React.FC<{ feedback: FeedbackBanner | null; onDismiss?: () => void }> = ({
  feedback,
  onDismiss,
}) => {
  if (!feedback) return null;
  const cls =
    feedback.tone === 'err'
      ? 'border-rose-200 bg-rose-50 text-rose-900'
      : feedback.tone === 'ok'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
        : 'border-sky-200 bg-sky-50 text-sky-900';
  return (
    <div
      role={feedback.tone === 'err' ? 'alert' : 'status'}
      aria-live="polite"
      className={`flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${cls}`}
    >
      <div className="flex items-start gap-2">
        {feedback.tone === 'err' ? (
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{feedback.text}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="text-current opacity-60 hover:opacity-100 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};

// =============================================================================
// 1. Student Billing Overview Tab
// =============================================================================

interface StudentOverviewResponse {
  student?: Partial<StudentRecord> & { openingBalancePaise?: number };
  enrollment?: StudentFeeEnrollment | null;
  summary?: StudentFinancialSummary & { openingBalancePaise?: number };
  invoices?: FeeInvoice[];
  submissions?: Record<string, unknown>[];
  ledgerEntries?: FeeLedgerEntry[];
  ledger?: FeeLedgerEntry[];
  receipts?: FeeReceipt[];
  activeOffers?: FeeOffer[];
  offers?: FeeOffer[];
  auditLogs?: BillingAuditLog[];
  monthlyLedger?: MonthlyFeeLedger | null;
  feeDto?: FeeLedgerDto | null;
  reconciliation?: FeeReconciliationIssue[];
}

const REMIND_PHONE_CHAR_RE = /^[+]?[\d\s()-]{7,20}$/;
const REMIND_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeRemindPhoneKey(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  return hasPlus ? `+${digits}` : digits;
}

function isValidRemindPhone(raw: string): boolean {
  const trimmed = raw.trim();
  if (!REMIND_PHONE_CHAR_RE.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

function dedupeRemindPhones(phones: (string | undefined | null)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of phones) {
    const trimmed = (p || '').trim();
    if (!trimmed) continue;
    const key = normalizeRemindPhoneKey(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

type ReminderDeliverySummary = {
  portalSent?: boolean;
  portalLabel: string;
  emailQueued?: boolean;
  emailLabel: string;
  smsStatus?: string;
  smsLabel: string;
  smsMissing?: string[];
  smsError?: string;
  unknownFeePeriods?: string[];
  outstandingPaise?: number;
  periods?: string[];
  recipientPhones: string[];
  recipientEmail?: string;
};

type HistoryFilter = 'all' | 'paid' | 'unpaid' | 'pending_verification' | 'rejected' | 'partial' | 'advance';

const StudentBillingOverviewTab: React.FC<{
  schoolId: string;
  schoolName?: string;
  students: StudentRecord[];
  sectionsEnabled: boolean;
  currentUserRole?: string;
  onAddAudit?: (action: string, entityType: string, entityId: string, reason: string) => void;
}> = ({ schoolId, schoolName, students, sectionsEnabled, currentUserRole, onAddAudit }) => {
  const canEditJoining = isOwnerRole(currentUserRole) || isSuperAdminRole(currentUserRole);
  const [search, setSearch] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState(students[0]?.id || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<StudentOverviewResponse | null>(null);
  const [statusFilter, setStatusFilter] = useState<HistoryFilter>('all');
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  // Receipt viewer modal
  const [activeReceipt, setActiveReceipt] = useState<FeeReceipt | null>(null);
  const [loadingReceipt, setLoadingReceipt] = useState(false);

  // Edit Joining Details & Fee Adjustment modal (owner/super_admin only)
  const [editJoinOpen, setEditJoinOpen] = useState(false);
  const [ejAdmissionType, setEjAdmissionType] = useState<'new' | 'old'>('new');
  const [ejJoiningDate, setEjJoiningDate] = useState('');
  const [ejPendingFromMonth, setEjPendingFromMonth] = useState('');
  const [ejMonthlyFeeRupees, setEjMonthlyFeeRupees] = useState('0');
  const [ejAdjustMode, setEjAdjustMode] = useState<'none' | 'charge' | 'credit'>('none');
  const [ejAdjustRupees, setEjAdjustRupees] = useState('');
  const [ejReason, setEjReason] = useState('');
  const [ejError, setEjError] = useState<string | null>(null);
  const [ejSaving, setEjSaving] = useState(false);

  // Custom SMS + Email + Portal Reminder modal
  const [remindOpen, setRemindOpen] = useState(false);
  const [remindMessage, setRemindMessage] = useState('');
  const [remindAvailablePhones, setRemindAvailablePhones] = useState<string[]>([]);
  const [remindSelectedPhones, setRemindSelectedPhones] = useState<string[]>([]);
  const [remindExtraPhone, setRemindExtraPhone] = useState('');
  const [remindPhoneErr, setRemindPhoneErr] = useState<string | null>(null);
  const [remindUseEmail, setRemindUseEmail] = useState(false);
  const [remindChannelSms, setRemindChannelSms] = useState(true);
  const [remindChannelEmail, setRemindChannelEmail] = useState(true);
  const [remindChannelPortal, setRemindChannelPortal] = useState(true);
  const [sendingReminder, setSendingReminder] = useState(false);
  const [overviewDialogStaleNotice, setOverviewDialogStaleNotice] = useState<string | null>(null);
  const editJoinBaseRef = useRef<string | null>(null);
  const remindBaseRef = useRef<string | null>(null);
  const [remindError, setRemindError] = useState<string | null>(null);
  const [remindResult, setRemindResult] = useState<ReminderDeliverySummary | null>(null);
  const [smsDiagnostics, setSmsDiagnostics] = useState<SmsStatusDiagnostics | null>(null);
  const [smsDiagnosticsError, setSmsDiagnosticsError] = useState<string | null>(null);
  const smsDiagnosticsRequestRef = useRef(0);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.loginId.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q) ||
        s.guardianName.toLowerCase().includes(q)
    );
  }, [students, search]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  const overviewRequestRef = useRef(0);
  const loadOverview = useCallback(
    async (studentId: string, opts?: { silent?: boolean }) => {
      if (!studentId) return;
      const requestSeq = ++overviewRequestRef.current;
      // Background (version-sync) refreshes must not blank the overview
      // to a spinner or drop the last good data on a transient failure.
      if (!opts?.silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await feeApiFetch<StudentOverviewResponse>(
          `/api/fees/admin/students/${encodeURIComponent(studentId)}?schoolId=${encodeURIComponent(schoolId)}`
        );
        if (overviewRequestRef.current !== requestSeq) return;
        setData(res);
        setError(null);
      } catch (err) {
        if (overviewRequestRef.current !== requestSeq) return;
        if (!opts?.silent) {
          setError(err instanceof Error ? err.message : 'Unable to load student billing overview.');
          setData(null);
        }
      } finally {
        if (overviewRequestRef.current === requestSeq && !opts?.silent) {
          setLoading(false);
        }
      }
    },
    [schoolId]
  );

  // Selection hydrate/deleted guard: the initial state is captured before
  // the student list hydrates, and a selected student can be removed in
  // another session. Fall back to the first student (or clear) and close
  // dialogs that were acting on the vanished student.
  useEffect(() => {
    const resolved = resolveSelectionId(
      selectedStudentId,
      students.map((student) => student.id)
    );
    if (resolved === selectedStudentId) return;
    const wasDeleted = Boolean(selectedStudentId) && students.length > 0;
    setSelectedStudentId(resolved);
    setData(null);
    setError(null);
    setActiveReceipt(null);
    setEditJoinOpen(false);
    setRemindOpen(false);
    if (wasDeleted) {
      setFeedback({
        tone: 'err',
        text: 'The selected student was removed in another session, so the overview moved to another student.',
      });
    }
  }, [students, selectedStudentId]);

  useEffect(() => {
    if (selectedStudentId) {
      void loadOverview(selectedStudentId);
    }
  }, [selectedStudentId, loadOverview]);
  useVersionSyncRefresh(schoolId, () => {
    if (selectedStudentId) void loadOverview(selectedStudentId, { silent: true });
  });

  const submissions = useMemo(
    () => (data?.submissions || []).map((s) => normalizeSubmission(s)),
    [data?.submissions]
  );
  const invoices = data?.invoices || [];
  const ledger = data?.ledgerEntries || data?.ledger || [];
  const receipts = data?.receipts || [];
  const offers = data?.activeOffers || data?.offers || [];
  const summary: StudentFinancialSummary = data?.summary || {
    totalGeneratedPaise: 0,
    totalVerifiedPaise: 0,
    outstandingPaise: 0,
    pendingVerificationPaise: 0,
    advanceBalancePaise: 0,
  };

  const unknownFeePeriods = useMemo(
    () =>
      normalizeUnknownFeePeriods(
        data?.monthlyLedger?.unknownFeePeriods ?? summary.unknownFeePeriods ?? []
      ),
    [data?.monthlyLedger?.unknownFeePeriods, summary.unknownFeePeriods]
  );
  const reconciliationNotes = useMemo(() => {
    const issues = data?.reconciliation ?? data?.monthlyLedger?.reconciliation ?? [];
    return issues
      .filter(
        (issue) =>
          issue.code === 'start_period_differs_from_joining_month' ||
          issue.code === 'unknown_historical_fee'
      )
      .map((issue) => issue.detail)
      .filter(Boolean);
  }, [data?.reconciliation, data?.monthlyLedger?.reconciliation]);

  const unpaidInvoices = useMemo(
    () => invoices.filter((inv) => inv.status === 'unpaid' || inv.status === 'partial'),
    [invoices]
  );

  // Unified chronological history rows for filtering
  const historyRows = useMemo(() => {
    type Row = {
      id: string;
      date: string;
      kind: 'Invoice' | 'Submission' | 'Ledger' | 'Receipt';
      title: string;
      subtitle: string;
      amountPaise: number;
      status: string;
      receipt?: FeeReceipt;
    };
    const rows: Row[] = [];
    for (const inv of invoices) {
      rows.push({
        id: `inv-${inv.id}`,
        date: inv.dueDate || inv.createdAt,
        kind: 'Invoice',
        title: `Invoice · ${inv.billingPeriod}`,
        subtitle: `Due ${formatDateOnly(inv.dueDate)} · Paid ${formatPaiseInr(inv.amountPaidPaise)}`,
        amountPaise: inv.amountDuePaise,
        status: inv.status,
      });
    }
    for (const sub of submissions) {
      rows.push({
        id: `sub-${sub.id}`,
        date: sub.submittedAt,
        kind: 'Submission',
        title: `Payment Submission (${sub.paymentMode.toUpperCase()})`,
        subtitle: [
          sub.selectedPeriods.length ? `Months: ${sub.selectedPeriods.map(friendlyMonthLabel).join(', ')}` : '',
          sub.referenceUtr ? `Ref: ${sub.referenceUtr}` : '',
          sub.rejectionReason ? `Reason: ${sub.rejectionReason}` : '',
        ]
          .filter(Boolean)
          .join(' · ') || 'Submitted for verification',
        amountPaise: sub.verifiedAmountPaise ?? sub.submittedAmountPaise,
        status: sub.status,
      });
    }
    for (const entry of ledger) {
      rows.push({
        id: `led-${entry.id}`,
        date: entry.createdAt,
        kind: 'Ledger',
        title: entry.description || entry.entryType.replace(/_/g, ' '),
        subtitle: `${entry.direction.toUpperCase()} · ${entry.entryType.replace(/_/g, ' ')}`,
        amountPaise: entry.amountPaise,
        status:
          entry.entryType === 'advance_credit' || entry.entryType === 'advance_applied'
            ? 'advance'
            : entry.entryType === 'payment_verified'
              ? 'paid'
              : entry.entryType,
      });
    }
    for (const rcp of receipts) {
      rows.push({
        id: `rcp-${rcp.id}`,
        date: rcp.issuedAt,
        kind: 'Receipt',
        title: `Receipt ${rcp.receiptNumber}`,
        subtitle: `${rcp.paymentMode.toUpperCase()}${rcp.referenceUtr ? ` · Ref: ${rcp.referenceUtr}` : ''}`,
        amountPaise: rcp.amountPaise,
        status: rcp.advanceCreditPaise > 0 ? 'advance' : 'paid',
        receipt: rcp,
      });
    }
    const filtered =
      statusFilter === 'all'
        ? rows
        : rows.filter((r) => {
            if (statusFilter === 'advance') {
              return r.status === 'advance' || r.status === 'advance_credit' || r.status === 'advance_applied';
            }
            return r.status === statusFilter;
          });
    return filtered.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [invoices, submissions, ledger, receipts, statusFilter]);

  const handleOpenReceipt = async (receipt: FeeReceipt) => {
    setActiveReceipt(receipt);
    setLoadingReceipt(true);
    try {
      const res = await feeApiFetch<{ receipt?: FeeReceipt }>(
        `/api/fees/receipts/${encodeURIComponent(receipt.id)}?schoolId=${encodeURIComponent(schoolId)}`
      );
      if (res.receipt) setActiveReceipt(res.receipt);
    } catch {
      // Keep the overview receipt copy visible if refresh fails
    } finally {
      setLoadingReceipt(false);
    }
  };

  // The receipt dialog is a read-only copy: refresh it from the
  // authoritative list after a sync, and close it if the receipt is gone
  // (voided/removed elsewhere) instead of printing a stale copy.
  useEffect(() => {
    if (!activeReceipt || loadingReceipt || !data) return;
    const authoritative = receipts.find((r) => r.id === activeReceipt.id);
    if (!authoritative) {
      setActiveReceipt(null);
      setFeedback({
        tone: 'err',
        text: 'That receipt is no longer available, so the receipt dialog was closed.',
      });
    } else if (!snapshotJsonEqual(authoritative, activeReceipt)) {
      setActiveReceipt(authoritative);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receipts, activeReceipt, loadingReceipt, data]);

  const studentAdmissionType: 'new' | 'old' =
    data?.student?.admissionType || selectedStudent?.admissionType || 'new';
  const studentJoiningDate =
    data?.student?.joiningDate || selectedStudent?.joiningDate || data?.enrollment?.enrollmentDate || '';
  const studentPendingFromMonth =
    data?.student?.pendingFromMonth ||
    selectedStudent?.pendingFromMonth ||
    data?.enrollment?.startPeriod ||
    '';
  const studentOpeningBalancePaise = useMemo(() => {
    if (typeof data?.summary?.openingBalancePaise === 'number') {
      return data.summary.openingBalancePaise;
    }
    if (typeof data?.student?.openingBalancePaise === 'number') {
      return data.student.openingBalancePaise;
    }
    if (typeof selectedStudent?.openingBalancePaise === 'number') {
      return selectedStudent.openingBalancePaise;
    }
    let fromLedger = 0;
    for (const entry of ledger) {
      if (entry.entryType === 'adjustment') {
        fromLedger += entry.direction === 'debit' ? entry.amountPaise : -entry.amountPaise;
      }
    }
    return Math.max(0, fromLedger);
  }, [data?.summary?.openingBalancePaise, data?.student?.openingBalancePaise, selectedStudent?.openingBalancePaise, ledger]);

  const studentPhones = useMemo(
    () =>
      dedupeRemindPhones([
        ...(data?.student?.guardianPhones || []),
        ...(selectedStudent?.guardianPhones || []),
        data?.student?.guardianPhone,
        selectedStudent?.guardianPhone,
      ]),
    [
      data?.student?.guardianPhones,
      data?.student?.guardianPhone,
      selectedStudent?.guardianPhones,
      selectedStudent?.guardianPhone,
    ]
  );

  const studentGuardianEmail = useMemo(() => {
    const candidate = (data?.student?.guardianEmail || selectedStudent?.guardianEmail || '').trim();
    return candidate;
  }, [data?.student?.guardianEmail, selectedStudent?.guardianEmail]);
  const hasValidGuardianEmail = REMIND_EMAIL_RE.test(studentGuardianEmail);

  const openEditJoiningModal = () => {
    editJoinBaseRef.current = JSON.stringify({
      studentId: selectedStudentId,
      admissionType: studentAdmissionType,
      joiningDate: studentJoiningDate,
      pendingFromMonth: studentPendingFromMonth,
      monthlyFeePaise: data?.enrollment?.monthlyFeePaise ?? 0,
    });
    setOverviewDialogStaleNotice(null);
    setEjAdmissionType(studentAdmissionType);
    setEjJoiningDate(studentJoiningDate || todayIsoDate());
    setEjPendingFromMonth(studentPendingFromMonth || currentYearMonth());
    setEjMonthlyFeeRupees(String(paiseToRupees(data?.enrollment?.monthlyFeePaise ?? 0)));
    setEjAdjustMode('none');
    setEjAdjustRupees('');
    setEjReason('');
    setEjError(null);
    setEditJoinOpen(true);
  };

  const handleSaveJoiningDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentId || ejSaving) return;
    if (!students.some((student) => student.id === selectedStudentId)) {
      setEditJoinOpen(false);
      setFeedback({
        tone: 'err',
        text: 'This student was removed in another session, so the changes were not saved.',
      });
      return;
    }
    setEjError(null);

    const parsedMonthly = Number(ejMonthlyFeeRupees);
    if (!Number.isFinite(parsedMonthly) || parsedMonthly < 0) {
      setEjError('Monthly fee must be a non-negative amount.');
      return;
    }

    let adjustmentPaise = 0;
    if (ejAdjustMode !== 'none') {
      const parsedAdj = Number(ejAdjustRupees);
      if (!Number.isFinite(parsedAdj) || parsedAdj <= 0) {
        setEjError('Enter a positive rupee amount for the balance adjustment.');
        return;
      }
      if (!ejReason.trim()) {
        setEjError('A reason is required whenever adjusting student fee balance.');
        return;
      }
      adjustmentPaise =
        ejAdjustMode === 'charge' ? rupeesToPaise(parsedAdj) : -rupeesToPaise(parsedAdj);
    }

    setEjSaving(true);
    setFeedback(null);
    try {
      await feeApiFetch(`/api/fees/admin/students/${encodeURIComponent(selectedStudentId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          schoolId,
          admissionType: ejAdmissionType,
          joiningDate: ejJoiningDate || undefined,
          pendingFromMonth: ejPendingFromMonth || undefined,
          monthlyFeePaise: rupeesToPaise(parsedMonthly),
          adjustmentPaise: adjustmentPaise !== 0 ? adjustmentPaise : undefined,
          reason: ejReason.trim() || undefined,
        }),
      });
      onAddAudit?.(
        'UPDATE_JOINING_FEE_DETAILS',
        'student',
        selectedStudent?.loginId || selectedStudentId,
        ejReason.trim() ||
          `Updated joining (${ejAdmissionType}), monthly ₹${parsedMonthly}, pending from ${ejPendingFromMonth}`
      );
      setEditJoinOpen(false);
      setFeedback({
        tone: 'ok',
        text:
          adjustmentPaise !== 0
            ? `Updated joining details and recorded ${formatPaiseInr(adjustmentPaise)} ledger adjustment.`
            : 'Joining & fee details updated successfully.',
      });
      await loadOverview(selectedStudentId);
    } catch (err) {
      setEjError(err instanceof Error ? err.message : 'Unable to update joining details.');
    } finally {
      setEjSaving(false);
    }
  };

  const buildPrefilledReminderMessage = () => {
    const resolvedSchool = schoolName?.trim() || 'Success Sarthi';
    const breakdown = (data?.monthlyLedger?.rows || [])
      .filter((r) => (r.outstandingPaise ?? 0) > 0)
      .map((r) => `${r.period}: ${formatPaiseInr(r.outstandingPaise || 0)}`)
      .join(', ');
    const breakdownText = breakdown ? ` Month-wise pending: ${breakdown}.` : '';
    return `Dear Parent, this is a fee payment reminder from ${resolvedSchool} for ${studentDisplayName}. Total outstanding amount: ${formatPaiseInr(summary.outstandingPaise)}.${breakdownText} Kindly clear the dues at your earliest convenience via the Student Portal or school office. Thank you.`;
  };

  const openReminderModal = () => {
    remindBaseRef.current = JSON.stringify({
      studentId: selectedStudentId,
      phones: studentPhones,
      email: studentGuardianEmail,
      outstandingPaise: summary.outstandingPaise,
    });
    setOverviewDialogStaleNotice(null);
    setRemindAvailablePhones(studentPhones);
    setRemindSelectedPhones(studentPhones);
    setRemindExtraPhone('');
    setRemindPhoneErr(null);
    setRemindUseEmail(hasValidGuardianEmail);
    setRemindChannelEmail(hasValidGuardianEmail);
    setRemindChannelPortal(true);
    setRemindChannelSms(studentPhones.length > 0);
    setRemindError(null);
    setRemindResult(null);
    setRemindMessage(buildPrefilledReminderMessage());
    setRemindOpen(true);
    // Pre-send SMS diagnosis: booleans + missing setting names only.
    const requestSeq = ++smsDiagnosticsRequestRef.current;
    setSmsDiagnostics(null);
    setSmsDiagnosticsError(null);
    void feeApiFetch<SmsStatusDiagnostics & { ok?: boolean }>(
      `/api/sms/status?schoolId=${encodeURIComponent(schoolId)}`
    )
      .then((res) => {
        if (smsDiagnosticsRequestRef.current !== requestSeq) return;
        setSmsDiagnostics(res);
      })
      .catch((err) => {
        if (smsDiagnosticsRequestRef.current !== requestSeq) return;
        setSmsDiagnosticsError(
          err instanceof Error ? err.message : 'Unable to check SMS configuration.'
        );
      });
  };

  const handleAddRemindExtraPhone = () => {
    const candidate = remindExtraPhone.trim();
    if (!candidate) return;
    if (!isValidRemindPhone(candidate)) {
      setRemindPhoneErr('Enter a valid phone number (7–15 digits).');
      return;
    }
    const existingKeys = new Set(remindAvailablePhones.map(normalizeRemindPhoneKey));
    if (existingKeys.has(normalizeRemindPhoneKey(candidate))) {
      setRemindPhoneErr('This phone number is already in the list.');
      return;
    }
    setRemindPhoneErr(null);
    setRemindAvailablePhones((prev) => [...prev, candidate]);
    setRemindSelectedPhones((prev) => [...prev, candidate]);
    setRemindExtraPhone('');
  };

  // If the underlying student/billing data changes while a dialog is open,
  // keep the user's edits but say so; never silently re-seed the form.
  useEffect(() => {
    if (editJoinOpen && editJoinBaseRef.current) {
      const current = JSON.stringify({
        studentId: selectedStudentId,
        admissionType: studentAdmissionType,
        joiningDate: studentJoiningDate,
        pendingFromMonth: studentPendingFromMonth,
        monthlyFeePaise: data?.enrollment?.monthlyFeePaise ?? 0,
      });
      if (current !== editJoinBaseRef.current) {
        setOverviewDialogStaleNotice(
          'This student\'s billing details were updated in another session. Your edits here are kept; saving will overwrite that update.'
        );
      }
    }
    if (remindOpen && remindBaseRef.current && !remindResult) {
      const current = JSON.stringify({
        studentId: selectedStudentId,
        phones: studentPhones,
        email: studentGuardianEmail,
        outstandingPaise: summary.outstandingPaise,
      });
      if (current !== remindBaseRef.current) {
        setOverviewDialogStaleNotice(
          'This student\'s contact or balance details were updated in another session. Review the recipients and message before sending.'
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, students, editJoinOpen, remindOpen]);

  const handleSendReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentId || sendingReminder) return;
    if (!students.some((student) => student.id === selectedStudentId)) {
      setRemindOpen(false);
      setFeedback({
        tone: 'err',
        text: 'This student was removed in another session, so no reminder was sent.',
      });
      return;
    }
    setRemindError(null);

    const effectivePhones = dedupeRemindPhones(remindSelectedPhones);
    const willSendEmail = remindChannelEmail && remindUseEmail && hasValidGuardianEmail;
    const willSendSms = remindChannelSms && effectivePhones.length > 0;
    const willSendPortal = remindChannelPortal;

    if (!willSendPortal && !willSendEmail && !willSendSms) {
      setRemindError('Select at least one active delivery channel and recipient.');
      return;
    }

    setSendingReminder(true);
    setFeedback(null);
    try {
      const apiRes = await feeApiFetch<Record<string, unknown>>('/api/fees/admin/remind', {
        method: 'POST',
        body: JSON.stringify({
          schoolId,
          studentId: selectedStudentId,
          message: remindMessage.trim() || undefined,
          customMessage: remindMessage.trim() || undefined,
          selectedPhones: effectivePhones,
          selectedEmail: willSendEmail ? studentGuardianEmail : undefined,
          channels: {
            sms: willSendSms,
            email: willSendEmail,
            portal: willSendPortal,
          },
        }),
      });

      const emailQueued = Boolean(apiRes.emailQueued);
      const portalStatus = typeof apiRes.portalStatus === 'string' ? apiRes.portalStatus : willSendPortal ? 'sent' : 'skipped';
      const smsObj = (apiRes.sms && typeof apiRes.sms === 'object' ? apiRes.sms : {}) as Record<string, unknown>;
      const smsStatusRaw =
        typeof smsObj.status === 'string'
          ? smsObj.status
          : typeof apiRes.smsStatus === 'string'
            ? apiRes.smsStatus
            : willSendSms
              ? 'skipped_unconfigured'
              : 'not_selected';
      const smsMissing = Array.isArray(smsObj.missing)
        ? (smsObj.missing as unknown[]).filter(
            (name): name is string => typeof name === 'string' && Boolean(name)
          )
        : [];
      const smsError = typeof smsObj.error === 'string' ? smsObj.error : undefined;
      const smsLabel = smsReminderLabel({
        status: smsStatusRaw,
        missing: smsMissing,
        error: smsError,
        recipientCount: effectivePhones.length,
        selected: willSendSms,
      });
      const resultUnknownFeePeriods = normalizeUnknownFeePeriods(
        Array.isArray(apiRes.unknownFeePeriods)
          ? (apiRes.unknownFeePeriods as string[])
          : unknownFeePeriods
      );

      const summaryObj: ReminderDeliverySummary = {
        portalSent: willSendPortal && portalStatus !== 'failed',
        portalLabel: willSendPortal ? (portalStatus === 'sent' ? 'Sent to Student/Parent Portal' : portalStatus) : 'Not selected',
        emailQueued,
        emailLabel: willSendEmail
          ? emailQueued
            ? `Queued / sent to ${studentGuardianEmail}`
            : 'Skipped (email provider unavailable)'
          : 'Not selected',
        smsStatus: willSendSms ? smsStatusRaw : 'not_selected',
        smsLabel,
        smsMissing,
        smsError,
        unknownFeePeriods: resultUnknownFeePeriods,
        outstandingPaise: typeof apiRes.outstandingPaise === 'number' ? apiRes.outstandingPaise : undefined,
        periods: Array.isArray(apiRes.periods) ? (apiRes.periods as string[]) : [],
        recipientPhones: effectivePhones,
        recipientEmail: willSendEmail ? studentGuardianEmail : undefined,
      };
      setRemindResult(summaryObj);

      onAddAudit?.(
        'SEND_FEE_REMINDER',
        'student',
        selectedStudent?.loginId || selectedStudentId,
        `Sent fee reminder for automatically derived pending periods (portal=${portalStatus}, email=${emailQueued ? 'queued' : 'no'}, sms=${smsStatusRaw})`
      );
      setFeedback({
        tone: 'ok',
        text: `Payment reminder processed for ${studentDisplayName} · Portal: ${summaryObj.portalLabel} · Email: ${summaryObj.emailLabel} · SMS: ${smsStatusRaw}.`,
      });
    } catch (err) {
      setRemindError(err instanceof Error ? err.message : 'Unable to send payment reminder.');
    } finally {
      setSendingReminder(false);
    }
  };

  const monthlyFeePaise = data?.enrollment?.monthlyFeePaise ?? 0;
  const studentDisplayName = selectedStudent?.name || data?.student?.name || 'Student';
  const studentClassLabel = selectedStudent
    ? formatClassLabel(selectedStudent.className, selectedStudent.section, sectionsEnabled)
    : data?.enrollment?.className || '—';

  return (
    <div className="space-y-5">
      {/* Selector & Quick Actions */}
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[200px]">
            <label htmlFor="fee-overview-search" className="block text-xs font-medium text-slate-700">
              Filter Students
            </label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <input
                id="fee-overview-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, ID, class, or parent..."
                className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
          </div>
          <div className="flex-[1.3] min-w-[220px]">
            <label htmlFor="fee-overview-student" className="block text-xs font-medium text-slate-700">
              Select Student
            </label>
            <select
              id="fee-overview-student"
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
            >
              {filteredStudents.length === 0 && <option value="">No matching students</option>}
              {filteredStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.loginId}) · {formatClassLabel(s.className, s.section, sectionsEnabled)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadOverview(selectedStudentId)}
              disabled={!selectedStudentId || loading}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </button>
            {canEditJoining && (
              <button
                type="button"
                onClick={openEditJoiningModal}
                disabled={!selectedStudentId || loading}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#0F2942]/30 bg-white px-3 py-1.5 text-xs font-medium text-[#0F2942] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                Edit Joining &amp; Adjustment
              </button>
            )}
            <button
              type="button"
              onClick={openReminderModal}
              disabled={!selectedStudentId || loading}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1A3D5C] disabled:opacity-50 cursor-pointer"
            >
              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              Send Payment Reminder
            </button>
          </div>
        </div>
      </div>

      <FeedbackAlert feedback={feedback} onDismiss={() => setFeedback(null)} />

      {!selectedStudentId ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          Select a student to view their billing overview, invoices, offers, and receipts.
        </div>
      ) : loading ? (
        <div className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white p-12 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-[#0F2942]" aria-hidden="true" />
          Loading student billing summary...
        </div>
      ) : error ? (
        <FeedbackAlert feedback={{ tone: 'err', text: error }} />
      ) : (
        <>
          {/* Student Details Card */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-lg font-semibold text-[#0F2942]">{studentDisplayName}</h3>
                  {selectedStudent?.loginId && (
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                      {selectedStudent.loginId}
                    </span>
                  )}
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                      studentAdmissionType === 'old'
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
                        : 'border-sky-200 bg-sky-50 text-sky-800'
                    }`}
                  >
                    {studentAdmissionType === 'old' ? 'Old Student' : 'New Student'}
                  </span>
                  {data?.enrollment && <StatusBadge status={data.enrollment.status} />}
                </div>
                <p className="text-xs text-slate-600">
                  Class: <strong className="text-slate-900">{studentClassLabel}</strong>
                  {' · '}
                  Parent: <strong className="text-slate-900">{selectedStudent?.guardianName || data?.student?.guardianName || '—'}</strong>
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs text-slate-600">
                <div className="rounded-md bg-slate-50 px-3 py-1.5 border border-slate-200">
                  <span className="text-slate-500">Joining Date:</span>{' '}
                  <span className="font-mono font-medium text-slate-900">{studentJoiningDate || '—'}</span>
                </div>
                <div className="rounded-md bg-slate-50 px-3 py-1.5 border border-slate-200">
                  <span className="text-slate-500">Pending From:</span>{' '}
                  <span className="font-mono font-medium text-slate-900">{studentPendingFromMonth || '—'}</span>
                </div>
                {!data?.enrollment && (
                  <span className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800">
                    No fee enrollment configured yet
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500">Contacts:</span>
                {studentPhones.length > 0 ? (
                  studentPhones.map((ph, idx) => (
                    <span
                      key={ph}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-800"
                    >
                      {idx === 0 && (
                        <span className="rounded bg-[#0F2942] px-1 text-[9px] font-sans font-semibold text-white">
                          Primary
                        </span>
                      )}
                      {ph}
                    </span>
                  ))
                ) : (
                  <span className="text-slate-400">No phone registered</span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">Email:</span>
                {hasValidGuardianEmail ? (
                  <span className="font-mono text-[11px] text-slate-800">{studentGuardianEmail}</span>
                ) : (
                  <span className="text-slate-400">No email registered</span>
                )}
              </div>
            </div>
          </div>

          {unknownFeeBannerText(unknownFeePeriods, summary.outstandingPaise, 'billing') && (
            <div
              role="alert"
              className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"
            >
              <p className="font-semibold">
                {unknownFeeBannerText(unknownFeePeriods, summary.outstandingPaise, 'billing')}
              </p>
              {reconciliationNotes.map((note) => (
                <p key={note} className="mt-1 text-[11px] opacity-90">
                  {note}
                </p>
              ))}
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] text-slate-500">Monthly Fee</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-[#0F2942]">
                {formatPaiseInr(monthlyFeePaise)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] text-slate-500">Opening / Lump-Sum</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-violet-700">
                {formatPaiseInr(studentOpeningBalancePaise)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] text-slate-500">Total Generated</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900">
                {formatPaiseInr(summary.totalGeneratedPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] text-slate-500">Total Verified</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-emerald-700">
                {formatPaiseInr(summary.totalVerifiedPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] text-slate-500">Outstanding</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-rose-700">
                {formatPaiseInr(summary.outstandingPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] text-slate-500">Advance Balance</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-indigo-700">
                {formatPaiseInr(summary.advanceBalancePaise)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] text-slate-500">Pending Review</p>
              <p className="mt-1 font-mono text-base font-semibold tabular-nums text-amber-700">
                {formatPaiseInr(summary.pendingVerificationPaise)}
              </p>
            </div>
          </div>

          <FeeLedgerPanel dto={data?.feeDto || null} ledger={data?.monthlyLedger || null} canCorrect={canEditJoining}
            onCorrect={async (input) => {
              await feeApiFetch(`/api/fees/admin/students/${encodeURIComponent(selectedStudentId)}`, {
                method: 'PATCH', body: JSON.stringify({ schoolId, reason: input.reason, feeChange: { ...input, idempotencyKey: `fee-change-${selectedStudentId}-${Date.now()}` } }),
              });
              setFeedback({ tone: 'ok', text: 'Fee correction applied; dues recalculated from month ledger.' });
              await loadOverview(selectedStudentId);
            }}
            onApplyAdvance={async (sourceSubmissionId, allocations, reason) => {
              await feeApiFetch('/api/fees/admin/advance/apply', { method: 'POST', body: JSON.stringify({ schoolId, studentId: selectedStudentId, sourceSubmissionId, allocations, reason, idempotencyKey: `advance-${sourceSubmissionId}-${Date.now()}` }) });
              await loadOverview(selectedStudentId);
            }}
            onReverse={async (submissionId, kind, amountPaise, allocations, unallocatedPaise, reason) => {
              await feeApiFetch(`/api/fees/admin/submissions/${encodeURIComponent(submissionId)}/reverse`, { method: 'POST', body: JSON.stringify({ schoolId, kind, amountPaise, allocations, unallocatedPaise, reason, idempotencyKey: `${kind}-${submissionId}-${Date.now()}` }) });
              await loadOverview(selectedStudentId);
            }} />

          {/* Active Eligible Offers */}
          {offers.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-amber-600" aria-hidden="true" />
                <h4 className="text-xs font-semibold uppercase tracking-wide text-[#0F2942]">
                  Active Eligible Offers ({offers.length})
                </h4>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {offers.map((offer) => (
                  <div
                    key={offer.id}
                    className="rounded-md border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0F2942]">{offer.title}</span>
                      <span className="font-mono text-[10px] rounded bg-white border border-slate-200 px-1.5 py-0.5">
                        {offer.code}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600">
                      {offer.offerType === 'fixed' && `Flat ${formatPaiseInr(offer.discountPaise)} off`}
                      {offer.offerType === 'percentage' && `${(offer.discountBps / 100).toFixed(offer.discountBps % 100 === 0 ? 0 : 2)}% off`}
                      {offer.offerType === 'bundle' && `${offer.bundleMonths}-month bundle @ ${formatPaiseInr(offer.bundleTotalPaise)}`}
                      {offer.offerType === 'advance' &&
                        (offer.discountBps > 0
                          ? `Advance ${(offer.discountBps / 100).toFixed(offer.discountBps % 100 === 0 ? 0 : 2)}% off`
                          : `Advance ${formatPaiseInr(offer.discountPaise)} off`)}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5 text-[10px] capitalize text-slate-700">
                        {offer.scope}
                      </span>
                      {!offer.isPublic && (
                        <span className="inline-flex items-center gap-1 rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10px] font-medium text-rose-800">
                          <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                          Private
                        </span>
                      )}
                      {offer.expiryDate && (
                        <span className="text-[10px] text-slate-500">Valid till {offer.expiryDate}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Chronological Ledger / Payment History */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
              <h4 className="text-sm font-semibold text-[#0F2942]">
                Billing Ledger &amp; History ({historyRows.length})
              </h4>
              <div className="flex flex-wrap gap-1">
                {(['all', 'paid', 'unpaid', 'pending_verification', 'rejected', 'partial', 'advance'] as const).map(
                  (f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setStatusFilter(f)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        statusFilter === f
                          ? 'border-[#0F2942] bg-[#0F2942] text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {f === 'pending_verification'
                        ? 'Pending Review'
                        : f.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                    </button>
                  )
                )}
              </div>
            </div>
            <div className="portal-table-wrap" tabIndex={0} aria-label="Scrollable data table">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">Date</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Type</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Details</th>
                    <th scope="col" className="px-4 py-2.5 font-medium text-right">Amount</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                    <th scope="col" className="px-4 py-2.5 font-medium text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historyRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {formatDateOnly(row.date)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 font-medium">{row.kind}</td>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-900">{row.title}</p>
                        <p className="text-[11px] text-slate-500">{row.subtitle}</p>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {formatPaiseInr(row.amountPaise)}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={row.status} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {row.receipt ? (
                          <button
                            type="button"
                            onClick={() => void handleOpenReceipt(row.receipt!)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-[#0F2942] hover:bg-slate-50 cursor-pointer"
                          >
                            <Printer className="h-3 w-3" aria-hidden="true" />
                            View
                          </button>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {historyRows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                        No billing records match the selected status filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </>
      )}

      {/* Printable Receipt Modal */}
      <ModalDialog
        open={Boolean(activeReceipt)}
        onClose={() => setActiveReceipt(null)}
        title="Official Fee Receipt"
        showCloseButton
        maxWidthClass="max-w-md"
        headerActions={
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-[#0F2942] hover:bg-slate-50 cursor-pointer no-print"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print
          </button>
        }
      >
        {activeReceipt && (
          <div className="print-only-area space-y-4 text-xs">
            {loadingReceipt && (
              <p className="flex items-center gap-1.5 text-[11px] text-slate-500 no-print">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Refreshing receipt...
              </p>
            )}
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <p className="font-display text-lg font-semibold text-[#0F2942]">Success Sarthi</p>
                <p className="text-slate-500">Verified Fee Payment Receipt</p>
              </div>
              <div className="text-right font-mono">
                <p className="font-semibold text-[#0F2942]">{activeReceipt.receiptNumber}</p>
                <p className="text-slate-500">{formatDateOnly(activeReceipt.issuedAt)}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 rounded-md bg-slate-50 p-3 border border-slate-200">
              <div>
                <p className="text-[10px] uppercase text-slate-500">Student</p>
                <p className="font-semibold text-slate-900">{activeReceipt.studentName || studentDisplayName}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-slate-500">Class</p>
                <p className="font-semibold text-slate-900">{activeReceipt.className || studentClassLabel}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-slate-500">Payment Mode</p>
                <p className="font-mono uppercase text-slate-800">{activeReceipt.paymentMode}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-slate-500">UTR / Reference</p>
                <p className="font-mono text-slate-800">{activeReceipt.referenceUtr || '—'}</p>
              </div>
            </div>
            <div className="space-y-1.5 border-t border-slate-200 pt-3 font-mono tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>Discount Applied</span>
                <span>−{formatPaiseInr(activeReceipt.discountPaise || 0)}</span>
              </div>
              {activeReceipt.advanceCreditPaise > 0 && (
                <div className="flex justify-between text-indigo-700">
                  <span>Advance Credit</span>
                  <span>{formatPaiseInr(activeReceipt.advanceCreditPaise)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-semibold text-[#0F2942]">
                <span>Total Received</span>
                <span>{formatPaiseInr(activeReceipt.amountPaise)}</span>
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              Verified by {activeReceipt.issuedByName || 'Administration'} · {formatDateTime(activeReceipt.issuedAt)}
            </p>
          </div>
        )}
      </ModalDialog>

      {/* Edit Joining Details & Fee Adjustment Modal (owner/super_admin only) */}
      <ModalDialog
        open={editJoinOpen}
        onClose={() => setEditJoinOpen(false)}
        title="Edit Joining Details & Fee Adjustment"
        showCloseButton
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleSaveJoiningDetails(e)} className="space-y-4 text-xs">
          {overviewDialogStaleNotice && (
            <FeedbackAlert feedback={{ tone: 'info', text: overviewDialogStaleNotice }} />
          )}
          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            Student: <strong className="text-[#0F2942]">{studentDisplayName}</strong> ({studentClassLabel}).
            Paid invoices are never modified. Balance adjustments are appended as immutable ledger entries.
          </div>

          <div className="space-y-1.5">
            <span className="block font-medium text-slate-700">Admission Type</span>
            <div className="inline-flex rounded-md border border-slate-300 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setEjAdmissionType('new')}
                aria-pressed={ejAdmissionType === 'new'}
                className={`rounded px-3 py-1 font-medium cursor-pointer ${
                  ejAdmissionType === 'new' ? 'bg-[#0F2942] text-white' : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                New Student
              </button>
              <button
                type="button"
                onClick={() => setEjAdmissionType('old')}
                aria-pressed={ejAdmissionType === 'old'}
                className={`rounded px-3 py-1 font-medium cursor-pointer ${
                  ejAdmissionType === 'old' ? 'bg-[#0F2942] text-white' : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                Old Student
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="ej-joining-date" className="block font-medium text-slate-700">
                Joining Date
              </label>
              <PremiumDateInput
                id="ej-joining-date"
                value={ejJoiningDate}
                onChange={(e) => setEjJoiningDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor="ej-pending-month" className="block font-medium text-slate-700">
                Pending From Month
              </label>
              <PremiumDateInput mode="month"
                id="ej-pending-month"
                value={ejPendingFromMonth}
                onChange={(e) => setEjPendingFromMonth(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
              />
            </div>
            <div>
              <label htmlFor="ej-monthly-fee" className="block font-medium text-slate-700">
                Monthly Fee (₹)
              </label>
              <PremiumNumberInput
                id="ej-monthly-fee"
                min={0}
                step="1"
                value={ejMonthlyFeeRupees}
                onChange={(e) => setEjMonthlyFeeRupees(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
            <span className="block font-semibold text-[#0F2942]">
              Optional Balance / Lump-Sum Adjustment
            </span>
            <div className="flex flex-wrap gap-2">
              {([
                ['none', 'No adjustment'],
                ['charge', 'Add Charge (+₹)'],
                ['credit', 'Credit / Waiver (−₹)'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setEjAdjustMode(key)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                    ejAdjustMode === key
                      ? 'border-[#0F2942] bg-[#0F2942] text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {ejAdjustMode !== 'none' && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div>
                  <label htmlFor="ej-adj-amount" className="block text-[11px] font-medium text-slate-700">
                    Amount (₹) *
                  </label>
                  <PremiumNumberInput
                    id="ej-adj-amount"
                    min={1}
                    step="0.01"
                    required
                    value={ejAdjustRupees}
                    onChange={(e) => setEjAdjustRupees(e.target.value)}
                    placeholder="e.g. 500"
                    className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="ej-adj-reason" className="block text-[11px] font-medium text-slate-700">
                    Adjustment Reason (Required) *
                  </label>
                  <input
                    id="ej-adj-reason"
                    type="text"
                    required
                    value={ejReason}
                    onChange={(e) => setEjReason(e.target.value)}
                    placeholder="e.g. Previous session opening balance correction"
                    className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          {ejError && <FeedbackAlert feedback={{ tone: 'err', text: ejError }} />}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditJoinOpen(false)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={ejSaving}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-50 cursor-pointer"
            >
              {ejSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              Save Changes
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Custom SMS + Email + Portal Reminder Modal */}
      <ModalDialog
        open={remindOpen}
        onClose={() => setRemindOpen(false)}
        title="Send Custom Payment Reminder"
        showCloseButton
        maxWidthClass="max-w-xl"
      >
        {remindResult ? (
          <div className="space-y-4 text-xs">
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Reminder Processed for {studentDisplayName}</p>
                <p className="mt-0.5 text-[11px] opacity-90">
                  Periods: {remindResult.periods?.join(', ') || '—'}
                  {typeof remindResult.outstandingPaise === 'number'
                    ? ` · Outstanding: ${formatPaiseInr(remindResult.outstandingPaise)}`
                    : ''}
                </p>
              </div>
            </div>
            <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <span className="font-medium text-slate-700">Portal / Push</span>
                <span className="text-right font-mono text-[11px] text-slate-900">
                  {remindResult.portalLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <span className="font-medium text-slate-700">Email (Resend)</span>
                <span className="text-right font-mono text-[11px] text-slate-900">
                  {remindResult.emailLabel}
                </span>
              </div>
              <div className="flex items-start justify-between gap-2">
                <span className="font-medium text-slate-700">SMS Gateway</span>
                <span
                  className={`text-right font-mono text-[11px] ${
                    remindResult.smsStatus === 'skipped_unconfigured' ||
                    remindResult.smsStatus === 'disabled' ||
                    remindResult.smsStatus === 'failed'
                      ? 'text-amber-800'
                      : 'text-slate-900'
                  }`}
                >
                  {remindResult.smsLabel}
                </span>
              </div>
            </div>
            {unknownFeeBannerText(
              remindResult.unknownFeePeriods,
              remindResult.outstandingPaise,
              'result'
            ) && (
              <p
                role="alert"
                className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-900"
              >
                {unknownFeeBannerText(
                  remindResult.unknownFeePeriods,
                  remindResult.outstandingPaise,
                  'result'
                )}
              </p>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setRemindOpen(false)}
                className="rounded-md bg-[#0F2942] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSendReminder(e)} className="space-y-4 text-xs">
            {overviewDialogStaleNotice && (
              <FeedbackAlert feedback={{ tone: 'info', text: overviewDialogStaleNotice }} />
            )}
            <p className="text-slate-600">
              Send a custom SMS, Email, and/or Portal payment reminder for <strong>{studentDisplayName}</strong>.
            </p>
            {unknownFeeBannerText(unknownFeePeriods, summary.outstandingPaise, 'reminder') && (
              <p
                role="alert"
                className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-900"
              >
                {unknownFeeBannerText(unknownFeePeriods, summary.outstandingPaise, 'reminder')}
              </p>
            )}

            {/* Pending periods and amount are derived automatically from the fee ledger. */}
            {/* Channel toggles */}
            <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50/70 p-3">
              <p className="font-semibold text-[#0F2942]">Delivery Channels</p>
              <div className="flex flex-wrap gap-4">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={remindChannelPortal}
                    onChange={(e) => setRemindChannelPortal(e.target.checked)}
                  />
                  <span className="font-medium text-slate-800">Portal / Push</span>
                </label>
                <label className={`inline-flex items-center gap-1.5 ${hasValidGuardianEmail ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'}`}>
                  <input
                    type="checkbox"
                    checked={remindChannelEmail && hasValidGuardianEmail}
                    disabled={!hasValidGuardianEmail}
                    onChange={(e) => {
                      setRemindChannelEmail(e.target.checked);
                      setRemindUseEmail(e.target.checked);
                    }}
                  />
                  <span className="font-medium text-slate-800">Email</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={remindChannelSms}
                    onChange={(e) => setRemindChannelSms(e.target.checked)}
                  />
                  <span className="font-medium text-slate-800">SMS</span>
                </label>
              </div>
              {remindChannelSms && (
                <p
                  role="status"
                  className={`rounded border px-2.5 py-1.5 text-[11px] ${
                    smsDiagnostics?.configured
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`}
                >
                  {smsDiagnosticsError
                    ? `Could not check SMS configuration: ${smsDiagnosticsError}`
                    : smsDiagnosticsLabel(smsDiagnostics)}
                </p>
              )}
            </div>

            {/* Phone recipient selection */}
            <div className="space-y-2">
              <p className="font-medium text-slate-700">SMS / Contact Phone Recipients</p>
              {remindAvailablePhones.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {remindAvailablePhones.map((ph, idx) => {
                    const checked = remindSelectedPhones.includes(ph);
                    return (
                      <label
                        key={ph}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] cursor-pointer ${
                          checked ? 'border-[#0F2942] bg-[#0F2942]/5 text-[#0F2942]' : 'border-slate-200 text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setRemindSelectedPhones((prev) =>
                              e.target.checked ? [...prev, ph] : prev.filter((item) => item !== ph)
                            );
                          }}
                        />
                        {ph}
                        {idx === 0 && (
                          <span className="font-sans text-[9px] text-slate-500">(Primary)</span>
                        )}
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">No phone numbers on file. Add one below.</p>
              )}
              <div className="flex gap-1.5">
                <PhoneInput
                  aria-label="Add extra phone number for reminder"
                  value={remindExtraPhone}
                  onChange={(e) => {
                    setRemindExtraPhone(e.target.value);
                    if (remindPhoneErr) setRemindPhoneErr(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddRemindExtraPhone();
                    }
                  }}
                  placeholder="98765 43210"
                  className="flex-1 rounded-md border border-slate-300 px-2.5 py-1 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddRemindExtraPhone}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F2942] hover:bg-slate-50 cursor-pointer"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  Add
                </button>
              </div>
              {remindPhoneErr && (
                <p role="alert" className="text-[10px] font-medium text-rose-700">{remindPhoneErr}</p>
              )}
            </div>

            {/* Email recipient checkbox */}
            <div className="space-y-1">
              <p className="font-medium text-slate-700">Guardian Email Recipient</p>
              <label
                className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-[11px] ${
                  hasValidGuardianEmail
                    ? remindUseEmail && remindChannelEmail
                      ? 'border-[#0F2942] bg-[#0F2942]/5 text-[#0F2942] cursor-pointer'
                      : 'border-slate-200 text-slate-700 cursor-pointer'
                    : 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  checked={hasValidGuardianEmail && remindUseEmail && remindChannelEmail}
                  disabled={!hasValidGuardianEmail || !remindChannelEmail}
                  onChange={(e) => setRemindUseEmail(e.target.checked)}
                />
                {hasValidGuardianEmail ? (
                  <span className="font-mono">{studentGuardianEmail}</span>
                ) : (
                  <span>No valid guardian email registered (add email in People &amp; Admissions)</span>
                )}
              </label>
            </div>

            {/* Editable pre-filled message */}
            <div>
              <label htmlFor="remind-message" className="block font-medium text-slate-700">
                Custom Message (Editable)
              </label>
              <textarea
                id="remind-message"
                rows={4}
                value={remindMessage}
                onChange={(e) => setRemindMessage(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs leading-relaxed"
              />
            </div>

            {remindError && <FeedbackAlert feedback={{ tone: 'err', text: remindError }} />}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRemindOpen(false)}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sendingReminder}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-50 cursor-pointer"
              >
                {sendingReminder ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Send className="h-3.5 w-3.5" aria-hidden="true" />}
                Send Reminder
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </div>
  );
};

// =============================================================================
// 2. Pending Verifications Tab
// =============================================================================

const PendingVerificationsTab: React.FC<{
  schoolId: string;
  students: StudentRecord[];
  onPendingCountChange?: (count: number) => void;
  onAddAudit?: (action: string, entityType: string, entityId: string, reason: string) => void;
}> = ({ schoolId, students, onPendingCountChange, onAddAudit }) => {
  const [statusFilter, setStatusFilter] = useState<FeePaymentSubmissionStatus>('pending_verification');
  const [submissions, setSubmissions] = useState<FeePaymentSubmission[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  // Proof screenshot preview modal
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState('');
  const [loadingProofId, setLoadingProofId] = useState<string | null>(null);

  // Verify modal
  const [verifyTarget, setVerifyTarget] = useState<FeePaymentSubmission | null>(null);
  const [verifyAmountRupees, setVerifyAmountRupees] = useState('');
  const [verifyAllocText, setVerifyAllocText] = useState<Record<string,string>>({});
  const [verifyAllowAdvance, setVerifyAllowAdvance] = useState(false);
  const [verifying, setVerifying] = useState(false);

  // Reject modal
  const [rejectTarget, setRejectTarget] = useState<FeePaymentSubmission | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejecting, setRejecting] = useState(false);

  const studentById = useMemo(() => {
    const map = new Map<string, StudentRecord>();
    for (const s of students) map.set(s.id, s);
    return map;
  }, [students]);

  const submissionsRequestRef = useRef(0);
  const [submissionDialogStaleNotice, setSubmissionDialogStaleNotice] = useState<string | null>(null);
  const [previewSubmissionId, setPreviewSubmissionId] = useState<string | null>(null);
  const loadSubmissions = useCallback(
    async (status: FeePaymentSubmissionStatus, opts?: { silent?: boolean }) => {
      const requestSeq = ++submissionsRequestRef.current;
      if (!opts?.silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await feeApiFetch<{ submissions?: Record<string, unknown>[] }>(
          `/api/fees/admin/submissions?schoolId=${encodeURIComponent(schoolId)}&status=${encodeURIComponent(status)}`
        );
        if (submissionsRequestRef.current !== requestSeq) return;
        const list = (res.submissions || []).map((r) => normalizeSubmission(r));
        setSubmissions(list);
        setError(null);
        if (status === 'pending_verification') {
          onPendingCountChange?.(list.length);
        }
      } catch (err) {
        if (submissionsRequestRef.current !== requestSeq) return;
        // A failed background refresh keeps the last good list (and any
        // open dialog) instead of looking like everything was deleted.
        if (!opts?.silent) {
          setError(err instanceof Error ? err.message : 'Unable to load payment submissions.');
          setSubmissions([]);
        }
      } finally {
        if (submissionsRequestRef.current === requestSeq && !opts?.silent) {
          setLoading(false);
        }
      }
    },
    [schoolId, onPendingCountChange]
  );

  useEffect(() => {
    void loadSubmissions(statusFilter);
  }, [statusFilter, loadSubmissions]);
  // Student payment-proof submissions appear without manual refresh.
  useVersionSyncRefresh(
    schoolId,
    () => void loadSubmissions(statusFilter, { silent: true })
  );

  // Dialog guards: a submission another session already verified/rejected
  // leaves the pending list, so its verify/reject/proof dialog must close
  // instead of acting on a stale copy. A changed-but-still-pending record
  // refreshes the dialog copy and flags it; typed amounts/reasons stay.
  useEffect(() => {
    if (loading) return;
    const reconcileTarget = (
      target: FeePaymentSubmission | null,
      setTarget: (next: FeePaymentSubmission | null) => void,
      label: string,
      onRefresh?: (authoritative: FeePaymentSubmission, previous: FeePaymentSubmission) => void
    ) => {
      if (!target) return;
      const authoritative = submissions.find((sub) => sub.id === target.id);
      if (!authoritative || authoritative.status !== 'pending_verification') {
        setTarget(null);
        setSubmissionDialogStaleNotice(null);
        setFeedback({
          tone: 'err',
          text: `This submission was already handled in another session, so the ${label} dialog was closed.`,
        });
      } else if (!snapshotJsonEqual(authoritative, target)) {
        onRefresh?.(authoritative, target);
        setTarget(authoritative);
        setSubmissionDialogStaleNotice(
          'This submission was updated in another session. The details above are current; check them before confirming.'
        );
      }
    };
    reconcileTarget(verifyTarget, setVerifyTarget, 'verify', (authoritative, previous) => {
      // Re-seed the amount only if the user has not typed over it.
      setVerifyAmountRupees((current) =>
        current === String(paiseToRupees(previous.submittedAmountPaise))
          ? String(paiseToRupees(authoritative.submittedAmountPaise))
          : current
      );
    });
    reconcileTarget(rejectTarget, setRejectTarget, 'reject');
    if (previewSubmissionId && !submissions.some((sub) => sub.id === previewSubmissionId)) {
      setPreviewSubmissionId(null);
      setPreviewUrl(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submissions, loading]);

  const handlePreviewProof = async (sub: FeePaymentSubmission) => {
    setLoadingProofId(sub.id);
    setFeedback(null);
    try {
      let url = sub.proofUrl || '';
      if (!url && sub.proofR2Key) {
        const res = await getPresignedDownloadUrl(sub.proofR2Key);
        url = res.downloadUrl;
      }
      if (!url) {
        throw new Error('No proof screenshot attached to this submission.');
      }
      const stu = studentById.get(sub.studentId);
      setPreviewTitle(`Payment Proof · ${sub.studentName || stu?.name || sub.studentId}`);
      setPreviewSubmissionId(sub.id);
      setPreviewUrl(url);
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to load payment proof screenshot.',
      });
    } finally {
      setLoadingProofId(null);
    }
  };

  const openVerifyModal = (sub: FeePaymentSubmission) => {
    setSubmissionDialogStaleNotice(null);
    setVerifyTarget(sub);
    setVerifyAmountRupees(String(paiseToRupees(sub.submittedAmountPaise)));
    setVerifyAllocText(Object.fromEntries((sub.requestedAllocations || []).map((a) => [a.period, String(paiseToRupees(a.amountPaise))])));
    setVerifyAllowAdvance(false);
  };

  const handleVerifyConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyTarget || verifying) return;
    if (
      !submissions.some(
        (sub) => sub.id === verifyTarget.id && sub.status === 'pending_verification'
      )
    ) {
      setVerifyTarget(null);
      setFeedback({
        tone: 'err',
        text: 'This submission was already handled in another session, so it was not verified again.',
      });
      return;
    }
    const rupeesNum = Number(verifyAmountRupees);
    if (!Number.isFinite(rupeesNum) || rupeesNum < 0) {
      setFeedback({ tone: 'err', text: 'Enter a valid non-negative rupee amount.' });
      return;
    }
    setVerifying(true);
    setFeedback(null);
    try {
      const verifiedAmountPaise = rupeesToPaise(rupeesNum);
      const res = await feeApiFetch<{ receiptNumber?: string; receipt?: { receiptNumber?: string } }>(
        `/api/fees/admin/submissions/${encodeURIComponent(verifyTarget.id)}/verify`,
        {
          method: 'POST',
          body: JSON.stringify({ schoolId, verifiedAmountPaise, allocations: allocationsFromEditor(verifyAllocText) || [], allowUnallocatedOnly: verifyAllowAdvance, idempotencyKey: `verify-${verifyTarget.id}` }),
        }
      );
      const receiptNo = res.receiptNumber || res.receipt?.receiptNumber;
      onAddAudit?.(
        'VERIFY_FEE_PAYMENT',
        'fee_submission',
        verifyTarget.id,
        `Verified ${formatPaiseInr(verifiedAmountPaise)}${receiptNo ? ` · Receipt ${receiptNo}` : ''}`
      );
      setFeedback({
        tone: 'ok',
        text: `Payment verified (${formatPaiseInr(verifiedAmountPaise)})${receiptNo ? ` · Receipt ${receiptNo}` : ''}.`,
      });
      setVerifyTarget(null);
      await loadSubmissions(statusFilter);
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to verify payment submission.',
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleRejectConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || rejecting) return;
    if (
      !submissions.some(
        (sub) => sub.id === rejectTarget.id && sub.status === 'pending_verification'
      )
    ) {
      setRejectTarget(null);
      setFeedback({
        tone: 'err',
        text: 'This submission was already handled in another session, so it was not rejected again.',
      });
      return;
    }
    setRejecting(true);
    setFeedback(null);
    try {
      await feeApiFetch(
        `/api/fees/admin/submissions/${encodeURIComponent(rejectTarget.id)}/reject`,
        {
          method: 'POST',
          body: JSON.stringify({
            schoolId,
            reason: rejectReason.trim() || 'Rejected by school administration',
          }),
        }
      );
      onAddAudit?.(
        'REJECT_FEE_PAYMENT',
        'fee_submission',
        rejectTarget.id,
        rejectReason.trim() || 'Rejected by school administration'
      );
      setFeedback({
        tone: 'info',
        text: `Submission marked rejected. Student dues remain unchanged.`,
      });
      setRejectTarget(null);
      setRejectReason('');
      await loadSubmissions(statusFilter);
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to reject payment submission.',
      });
    } finally {
      setRejecting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap gap-1.5">
          {([
            ['pending_verification', 'Pending Verification'],
            ['verified', 'Verified'],
            ['rejected', 'Rejected'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                statusFilter === key
                  ? 'border-[#0F2942] bg-[#0F2942] text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void loadSubmissions(statusFilter)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh
        </button>
      </div>

      <FeedbackAlert feedback={feedback} onDismiss={() => setFeedback(null)} />

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white p-12 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-[#0F2942]" aria-hidden="true" />
          Loading submissions...
        </div>
      ) : error ? (
        <FeedbackAlert feedback={{ tone: 'err', text: error }} />
      ) : submissions.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          No {statusFilter.replace(/_/g, ' ')} payment submissions found.
        </div>
      ) : (
        <div className="space-y-3">
          {submissions.map((sub) => {
            const stu = studentById.get(sub.studentId);
            const hasProof = Boolean(sub.proofUrl || sub.proofR2Key);
            return (
              <div
                key={sub.id}
                className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-base font-semibold text-[#0F2942]">
                        {sub.studentName || stu?.name || sub.studentId}
                      </span>
                      <StatusBadge status={sub.status} />
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] uppercase text-slate-700">
                        {sub.paymentMode}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      Class: <strong>{sub.className || stu?.className || '—'}</strong>
                      {' · '}
                      Parent: <strong>{sub.submittedByName || stu?.guardianName || '—'}</strong>
                      {stu?.guardianPhone ? ` (${stu.guardianPhone})` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-slate-500">Claimed Amount</p>
                    <p className="font-mono text-lg font-semibold tabular-nums text-[#0F2942]">
                      {formatPaiseInr(sub.submittedAmountPaise)}
                    </p>
                    {sub.status === 'verified' &&
                      sub.verifiedAmountPaise !== null &&
                      sub.verifiedAmountPaise !== undefined && (
                        <p className="font-mono text-[11px] font-medium text-emerald-700">
                          Verified: {formatPaiseInr(sub.verifiedAmountPaise)}
                        </p>
                      )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 rounded-md border border-slate-100 bg-slate-50 p-3 text-xs sm:grid-cols-4">
                  <div>
                    <p className="text-[10px] uppercase text-slate-500">Billing Months</p>
                    <p className="font-mono font-medium text-slate-800">
                      {sub.selectedPeriods.length > 0 ? sub.selectedPeriods.map(friendlyMonthLabel).join(', ') : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-slate-500">UTR / Reference</p>
                    <p className="font-mono font-medium text-slate-800">{sub.referenceUtr || '—'}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-slate-500">Submitted At</p>
                    <p className="text-slate-800">{formatDateTime(sub.submittedAt)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-slate-500">Proof Screenshot</p>
                    {hasProof ? (
                      <button
                        type="button"
                        onClick={() => void handlePreviewProof(sub)}
                        disabled={loadingProofId === sub.id}
                        className="inline-flex items-center gap-1 font-medium text-[#0F2942] hover:underline cursor-pointer"
                      >
                        {loadingProofId === sub.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <Eye className="h-3 w-3" aria-hidden="true" />
                        )}
                        View Proof
                      </button>
                    ) : (
                      <span className="text-slate-400">Not attached</span>
                    )}
                  </div>
                </div>

                {sub.notes && (
                  <p className="text-xs text-slate-600">
                    <span className="font-medium text-slate-700">Remarks:</span> {sub.notes}
                  </p>
                )}

                {sub.status === 'rejected' && sub.rejectionReason && (
                  <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    <strong>Rejection reason:</strong> {sub.rejectionReason}
                  </p>
                )}

                {sub.status === 'pending_verification' && (
                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSubmissionDialogStaleNotice(null);
                        setRejectTarget(sub);
                        setRejectReason('');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Reject Payment
                    </button>
                    <button
                      type="button"
                      onClick={() => openVerifyModal(sub)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Verify &amp; Receive Payment
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Proof Preview Modal */}
      <ModalDialog
        open={Boolean(previewUrl)}
        onClose={() => {
          setPreviewUrl(null);
          setPreviewSubmissionId(null);
        }}
        title={previewTitle || 'Payment Proof'}
        showCloseButton
        maxWidthClass="max-w-2xl"
      >
        {previewUrl && (
          <div className="space-y-3">
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center max-h-[65vh]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt="Payment proof screenshot"
                className="max-h-[65vh] w-auto object-contain"
              />
            </div>
            <div className="flex justify-end">
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-[#0F2942] hover:underline"
              >
                Open original in new tab →
              </a>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Verify Modal */}
      <ModalDialog
        open={Boolean(verifyTarget)}
        onClose={() => setVerifyTarget(null)}
        title="Verify & Receive Payment"
        showCloseButton
        maxWidthClass="max-w-md"
      >
        {verifyTarget && (
          <form onSubmit={(e) => void handleVerifyConfirm(e)} className="space-y-4 text-xs">
            {submissionDialogStaleNotice && (
              <FeedbackAlert feedback={{ tone: 'info', text: submissionDialogStaleNotice }} />
            )}
            <p className="text-slate-600">
              Confirm the amount actually received in the school bank/UPI account. This action is atomic and will generate an official receipt and allocate exactly the per-month amounts below; any excess stays identifiable unallocated advance.
            </p>
            <div className="rounded-md bg-slate-50 border border-slate-200 p-3 space-y-1">
              <p>
                <span className="text-slate-500">Claimed Amount:</span>{' '}
                <strong className="font-mono text-[#0F2942]">
                  {formatPaiseInr(verifyTarget.submittedAmountPaise)}
                </strong>
              </p>
              <p>
                <span className="text-slate-500">UTR / Ref:</span>{' '}
                <span className="font-mono">{verifyTarget.referenceUtr || '—'}</span>
              </p>
              <p>
                <span className="text-slate-500">Billing Months:</span>{' '}
                <span>{verifyTarget.selectedPeriods.map(friendlyMonthLabel).join(', ') || '—'}</span>
              </p>
            </div>
            <div>
              <label htmlFor="verify-amount-rupees" className="block font-medium text-slate-700">
                Verified Amount Received (₹)
              </label>
              <PremiumNumberInput
                id="verify-amount-rupees"
                step="0.01"
                min={0}
                required
                value={verifyAmountRupees}
                onChange={(e) => setVerifyAmountRupees(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
              />
            </div>
            <div className="space-y-2">
              <p className="font-medium text-slate-700">Exact allocation per month (₹)</p>
              {verifyTarget.selectedPeriods.map((period) => (
                <label key={period} className="grid grid-cols-[minmax(0,1fr)_9rem] items-center gap-2">
                  <span className="min-w-0 font-medium">{friendlyMonthLabel(period)}</span>
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span aria-hidden="true" className="shrink-0 text-slate-500">₹</span>
                    <input aria-label={`Verify allocation ${friendlyMonthLabel(period)}`} inputMode="decimal" className="min-h-11 w-full min-w-0 rounded-md border border-slate-300 px-2.5 py-2 tabular-nums"
                      value={verifyAllocText[period] ?? ''} onChange={(e) => setVerifyAllocText({ ...verifyAllocText, [period]: e.target.value })} />
                  </span>
                </label>
              ))}
              <label className="flex items-center gap-2"><input type="checkbox" checked={verifyAllowAdvance} onChange={(e) => setVerifyAllowAdvance(e.target.checked)} /> Advance-only / excess stays unallocated</label>
              <p className="text-slate-500">Allocated {formatPaiseInr((allocationsFromEditor(verifyAllocText) || []).reduce((a,b)=>a+b.amountPaise,0))} of verified {verifyAmountRupees ? formatPaiseInr(rupeesTextToPaise(verifyAmountRupees) || 0) : '—'}; remainder is unallocated advance.</p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVerifyTarget(null)}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={verifying}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                {verifying ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                Confirm &amp; Issue Receipt
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Reject Modal */}
      <ModalDialog
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Payment Submission"
        showCloseButton
        maxWidthClass="max-w-md"
      >
        {rejectTarget && (
          <form onSubmit={(e) => void handleRejectConfirm(e)} className="space-y-4 text-xs">
            {submissionDialogStaleNotice && (
              <FeedbackAlert feedback={{ tone: 'info', text: submissionDialogStaleNotice }} />
            )}
            <p className="text-slate-600">
              Rejecting this submission keeps the student&apos;s dues outstanding and notifies the parent with the reason below.
            </p>
            <div>
              <label htmlFor="reject-reason" className="block font-medium text-slate-700">
                Rejection Reason
              </label>
              <textarea
                id="reject-reason"
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g. UTR not found in bank statement, or screenshot amount mismatch"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={rejecting}
                className="inline-flex items-center gap-1.5 rounded-md bg-rose-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50 cursor-pointer"
              >
                {rejecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
                Confirm Reject
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </div>
  );
};

// =============================================================================
// 3. Offers & Bundles Tab
// =============================================================================

interface OfferFormState {
  id?: string;
  code: string;
  title: string;
  description: string;
  offerType: FeeOfferType;
  scope: FeeOfferScope;
  isPublic: boolean;
  targetClassNames: string[];
  targetStudentIds: string[];
  discountRupees: string;
  discountPercent: string;
  bundleMonths: string;
  bundleTotalRupees: string;
  minMonths: string;
  applicablePeriodsText: string;
  startDate: string;
  expiryDate: string;
  maxRedemptions: string;
  isActive: boolean;
}

function emptyOfferForm(): OfferFormState {
  const start = todayIsoDate();
  const endDate = new Date();
  endDate.setMonth(endDate.getMonth() + 3);
  return {
    code: '',
    title: '',
    description: '',
    offerType: 'fixed',
    scope: 'global',
    isPublic: true,
    targetClassNames: [],
    targetStudentIds: [],
    discountRupees: '500',
    discountPercent: '10',
    bundleMonths: '3',
    bundleTotalRupees: '5500',
    minMonths: '1',
    applicablePeriodsText: '',
    startDate: start,
    expiryDate: endDate.toISOString().slice(0, 10),
    maxRedemptions: '',
    isActive: true,
  };
}

function offerToForm(o: FeeOffer): OfferFormState {
  return {
    id: o.id,
    code: o.code,
    title: o.title,
    description: o.description || '',
    offerType: o.offerType,
    scope: o.scope,
    isPublic: o.scope === 'student' ? false : o.isPublic,
    targetClassNames: o.targetClassNames || [],
    targetStudentIds: o.targetStudentIds || [],
    discountRupees: String(paiseToRupees(o.discountPaise || 0)),
    discountPercent: String((o.discountBps || 0) / 100),
    bundleMonths: String(o.bundleMonths || 3),
    bundleTotalRupees: String(paiseToRupees(o.bundleTotalPaise || 0)),
    minMonths: String(o.minMonths || 1),
    applicablePeriodsText: (o.applicablePeriods || []).join(', '),
    startDate: o.startDate || todayIsoDate(),
    expiryDate: o.expiryDate || todayIsoDate(),
    maxRedemptions: o.maxRedemptions !== null && o.maxRedemptions !== undefined ? String(o.maxRedemptions) : '',
    isActive: o.isActive,
  };
}

const OffersAndBundlesTab: React.FC<{
  schoolId: string;
  students: StudentRecord[];
  classes: SchoolClass[];
  currentUserRole?: string;
  onAddAudit?: (action: string, entityType: string, entityId: string, reason: string) => void;
}> = ({ schoolId, students, classes, currentUserRole, onAddAudit }) => {
  const canManageOffers = isSuperAdminRole(currentUserRole) || isOwnerRole(currentUserRole);
  const [offers, setOffers] = useState<FeeOffer[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);
  const [modalFeedback, setModalFeedback] = useState<FeedbackBanner | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<OfferFormState>(emptyOfferForm());
  const [studentSearch, setStudentSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteOfferId, setConfirmDeleteOfferId] = useState<string | null>(null);
  const [deletingOfferId, setDeletingOfferId] = useState<string | null>(null);

  const classOptions = useMemo(() => {
    const names = new Set<string>();
    for (const c of classes) {
      if (c.name?.trim()) names.add(c.name.trim());
    }
    for (const s of students) {
      if (s.className?.trim()) names.add(s.className.trim());
    }
    return Array.from(names).sort();
  }, [classes, students]);

  const filteredModalStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.loginId.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q)
    );
  }, [students, studentSearch]);

  const offersRequestRef = useRef(0);
  const offerFormBaseRef = useRef<{
    id: string;
    baseAuthoritativeJson: string;
    baseDraftJson: string;
    warnedJson?: string;
  } | null>(null);
  const loadOffers = useCallback(
    async (opts?: { silent?: boolean }) => {
      const requestSeq = ++offersRequestRef.current;
      if (!opts?.silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await feeApiFetch<{ offers?: FeeOffer[] }>(
          `/api/fees/offers?schoolId=${encodeURIComponent(schoolId)}`
        );
        if (offersRequestRef.current !== requestSeq) return;
        setOffers(res.offers || []);
        setError(null);
      } catch (err) {
        if (offersRequestRef.current !== requestSeq) return;
        if (!opts?.silent) {
          setError(err instanceof Error ? err.message : 'Unable to load offers.');
          setOffers([]);
        }
      } finally {
        if (offersRequestRef.current === requestSeq && !opts?.silent) {
          setLoading(false);
        }
      }
    },
    [schoolId]
  );

  useEffect(() => {
    void loadOffers();
  }, [loadOffers]);
  // Background refresh only replaces the list; an open create/edit form is
  // reconciled below and its unsaved edits are never overwritten.
  useVersionSyncRefresh(schoolId, () => void loadOffers({ silent: true }));

  useEffect(() => {
    if (confirmDeleteOfferId && !offers.some((offer) => offer.id === confirmDeleteOfferId)) {
      setConfirmDeleteOfferId(null);
    }
    const base = offerFormBaseRef.current;
    if (!modalOpen || !form.id || !base || base.id !== form.id || loading) return;
    const authoritative = offers.find((offer) => offer.id === form.id) ?? null;
    const action = reconcileEditingDraft({
      authoritative,
      draft: form,
      baseAuthoritativeJson: base.baseAuthoritativeJson,
      baseDraftJson: base.baseDraftJson,
    });
    if (action === 'close-deleted') {
      offerFormBaseRef.current = null;
      setModalOpen(false);
      setFeedback({
        tone: 'err',
        text: 'This offer was deleted in another session, so the edit dialog was closed.',
      });
    } else if (action === 'refresh' && authoritative) {
      const nextForm = offerToForm(authoritative);
      offerFormBaseRef.current = {
        id: authoritative.id,
        baseAuthoritativeJson: JSON.stringify(authoritative),
        baseDraftJson: JSON.stringify(nextForm),
      };
      setForm(nextForm);
    } else if (action === 'keep-dirty-changed' && authoritative) {
      if (base.warnedJson !== JSON.stringify(authoritative)) {
        base.warnedJson = JSON.stringify(authoritative);
        setModalFeedback({
          tone: 'info',
          text: 'This offer was updated in another session. Your unsaved edits are kept here; saving will overwrite that update.',
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offers, modalOpen, form, loading, confirmDeleteOfferId]);

  const openCreate = () => {
    if (!canManageOffers) return;
    offerFormBaseRef.current = null;
    setForm(emptyOfferForm());
    setStudentSearch('');
    setModalFeedback(null);
    setModalOpen(true);
  };

  const openEdit = (offer: FeeOffer) => {
    if (!canManageOffers) return;
    const nextForm = offerToForm(offer);
    offerFormBaseRef.current = {
      id: offer.id,
      baseAuthoritativeJson: JSON.stringify(offer),
      baseDraftJson: JSON.stringify(nextForm),
    };
    setForm(nextForm);
    setStudentSearch('');
    setModalFeedback(null);
    setModalOpen(true);
  };

  const handleSaveOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageOffers || !form.code.trim() || !form.title.trim() || saving) return;
    if (form.id && !offers.some((offer) => offer.id === form.id)) {
      offerFormBaseRef.current = null;
      setModalOpen(false);
      setFeedback({
        tone: 'err',
        text: 'This offer was deleted in another session, so it was not saved again.',
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    setModalFeedback(null);
    try {
      const discountPaise =
        form.offerType === 'fixed' || form.offerType === 'advance'
          ? rupeesToPaise(Math.max(0, Number(form.discountRupees) || 0))
          : 0;
      const discountBps =
        form.offerType === 'percentage' || form.offerType === 'advance'
          ? Math.min(10000, Math.max(0, Math.round((Number(form.discountPercent) || 0) * 100)))
          : 0;
      const bundleMonths =
        form.offerType === 'bundle' ? Math.max(1, Math.trunc(Number(form.bundleMonths) || 3)) : 0;
      const bundleTotalPaise =
        form.offerType === 'bundle'
          ? rupeesToPaise(Math.max(0, Number(form.bundleTotalRupees) || 0))
          : 0;
      const minMonths = Math.max(1, Math.trunc(Number(form.minMonths) || 1));
      const applicablePeriods = form.applicablePeriodsText
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      const maxRedemptions = form.maxRedemptions.trim()
        ? Math.max(1, Math.trunc(Number(form.maxRedemptions)))
        : null;

      const payload = {
        ...(form.id ? { id: form.id } : {}),
        schoolId,
        code: form.code.trim().toUpperCase(),
        title: form.title.trim(),
        description: form.description.trim(),
        offerType: form.offerType,
        scope: form.scope,
        isPublic: form.scope === 'student' ? false : form.isPublic,
        targetClassNames: form.scope === 'class' ? form.targetClassNames : [],
        targetStudentIds: form.scope === 'student' ? form.targetStudentIds : [],
        discountPaise,
        discountBps,
        bundleMonths,
        bundleTotalPaise,
        applicablePeriods,
        minMonths,
        startDate: form.startDate,
        expiryDate: form.expiryDate,
        maxRedemptions,
        isActive: form.isActive,
      };

      await feeApiFetch('/api/fees/offers', {
        method: form.id ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });

      onAddAudit?.(
        form.id ? 'UPDATE_FEE_OFFER' : 'CREATE_FEE_OFFER',
        'fee_offer',
        payload.code,
        `${form.id ? 'Updated' : 'Created'} ${payload.offerType} offer (${payload.scope})`
      );
      setFeedback({
        tone: 'ok',
        text: `Offer ${payload.code} ${form.id ? 'updated' : 'created'}.`,
      });
      setModalFeedback(null);
      offerFormBaseRef.current = null;
      setModalOpen(false);
      await loadOffers();
    } catch (err) {
      setModalFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to save offer.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (offer: FeeOffer) => {
    if (!canManageOffers) return;
    setFeedback(null);
    try {
      await feeApiFetch('/api/fees/offers', {
        method: 'PATCH',
        body: JSON.stringify({
          id: offer.id,
          schoolId,
          isActive: !offer.isActive,
        }),
      });
      setOffers((prev) =>
        prev.map((o) => (o.id === offer.id ? { ...o, isActive: !o.isActive } : o))
      );
      onAddAudit?.(
        'TOGGLE_FEE_OFFER',
        'fee_offer',
        offer.code,
        `Set offer ${offer.isActive ? 'inactive' : 'active'}`
      );
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to toggle offer status.',
      });
    }
  };

  const handleDeleteOffer = async (offer: FeeOffer) => {
    if (!canManageOffers || deletingOfferId) return;
    setDeletingOfferId(offer.id);
    setFeedback(null);
    try {
      await feeApiFetch(
        `/api/fees/offers?id=${encodeURIComponent(offer.id)}&schoolId=${encodeURIComponent(schoolId)}`,
        {
          method: 'DELETE',
          body: JSON.stringify({ id: offer.id, schoolId }),
        }
      );
      setOffers((prev) => prev.filter((o) => o.id !== offer.id));
      setConfirmDeleteOfferId(null);
      onAddAudit?.(
        'DELETE_FEE_OFFER',
        'fee_offer',
        offer.code,
        `Deleted ${offer.offerType} offer (${offer.scope})`
      );
      setFeedback({
        tone: 'ok',
        text: `Offer ${offer.code} deleted.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete offer.',
      });
    } finally {
      setDeletingOfferId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-[#0F2942]">Offers, Discounts &amp; Bundle Packages</h3>
          <p className="text-xs text-slate-500">
            Configure global, class-specific, or private student-specific fee offers and multi-month bundles.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOffers()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
          {canManageOffers && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Create Offer
            </button>
          )}
        </div>
      </div>

      {!canManageOffers && (
        <div
          role="note"
          className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
        >
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
          <span>
            Read-only view: only a <strong>School Owner</strong> or <strong>Super Admin</strong> can create, edit, toggle, or delete offers.
          </span>
        </div>
      )}

      <FeedbackAlert feedback={feedback} onDismiss={() => setFeedback(null)} />

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white p-12 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-[#0F2942]" aria-hidden="true" />
          Loading offers...
        </div>
      ) : error ? (
        <FeedbackAlert feedback={{ tone: 'err', text: error }} />
      ) : offers.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          No offers or bundle packages created yet. Click <strong>Create Offer</strong> to add one.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {offers.map((offer) => (
            <div
              key={offer.id}
              className={`rounded-lg border bg-white p-4 space-y-2.5 ${
                offer.isActive ? 'border-slate-200' : 'border-slate-200 opacity-70'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-sm font-semibold text-[#0F2942]">{offer.title}</span>
                    <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                      {offer.code}
                    </span>
                  </div>
                  {offer.description && <p className="text-xs text-slate-600">{offer.description}</p>}
                </div>
                {canManageOffers ? (
                  <button
                    type="button"
                    onClick={() => void handleToggleActive(offer)}
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold cursor-pointer ${
                      offer.isActive
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-slate-300 bg-slate-100 text-slate-600'
                    }`}
                  >
                    {offer.isActive ? 'Active' : 'Inactive'}
                  </button>
                ) : (
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                      offer.isActive
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-slate-300 bg-slate-100 text-slate-600'
                    }`}
                  >
                    {offer.isActive ? 'Active' : 'Inactive'}
                  </span>
                )}
              </div>

              <div className="rounded-md bg-slate-50 border border-slate-100 px-3 py-2 text-xs font-medium text-[#0F2942]">
                {offer.offerType === 'fixed' && `Fixed Discount: ${formatPaiseInr(offer.discountPaise)}`}
                {offer.offerType === 'percentage' &&
                  `Percentage Discount: ${(offer.discountBps / 100).toFixed(offer.discountBps % 100 === 0 ? 0 : 2)}%`}
                {offer.offerType === 'bundle' &&
                  `Bundle Package: ${offer.bundleMonths} months for ${formatPaiseInr(offer.bundleTotalPaise)}`}
                {offer.offerType === 'advance' &&
                  `Advance Incentive: ${
                    offer.discountBps > 0
                      ? `${(offer.discountBps / 100).toFixed(offer.discountBps % 100 === 0 ? 0 : 2)}%`
                      : formatPaiseInr(offer.discountPaise)
                  }`}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="rounded border border-slate-200 bg-white px-2 py-0.5 font-medium capitalize text-slate-700">
                  Scope: {offer.scope}
                </span>
                {offer.scope === 'student' || !offer.isPublic ? (
                  <span className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-0.5 font-medium text-rose-800">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    Private, hidden from public website
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">
                    <Globe className="h-3 w-3" aria-hidden="true" />
                    Publicly visible
                  </span>
                )}
              </div>

              {offer.scope === 'class' && offer.targetClassNames.length > 0 && (
                <p className="text-[11px] text-slate-600">
                  <strong>Classes:</strong> {offer.targetClassNames.join(', ')}
                </p>
              )}
              {offer.scope === 'student' && offer.targetStudentIds.length > 0 && (
                <p className="text-[11px] text-slate-600">
                  <strong>Targeted Students:</strong> {offer.targetStudentIds.length} student(s)
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                <span>
                  <Calendar className="mr-1 inline h-3 w-3" aria-hidden="true" />
                  {offer.startDate} → {offer.expiryDate}
                  {' · '}
                  Used: <strong className="font-mono text-slate-700">{offer.redemptionsCount}</strong>
                  {offer.maxRedemptions !== null && ` / ${offer.maxRedemptions}`}
                </span>
                {canManageOffers && (
                  <div className="inline-flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => openEdit(offer)}
                      className="inline-flex items-center gap-1 font-medium text-[#0F2942] hover:underline cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3" aria-hidden="true" />
                      Edit
                    </button>
                    {confirmDeleteOfferId === offer.id ? (
                      <span className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingOfferId === offer.id}
                          onClick={() => void handleDeleteOffer(offer)}
                          className="rounded bg-rose-700 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-800 disabled:opacity-50 cursor-pointer"
                        >
                          {deletingOfferId === offer.id ? 'Deleting…' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteOfferId(null)}
                          className="text-[10px] text-slate-500 hover:underline cursor-pointer"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteOfferId(offer.id)}
                        className="inline-flex items-center gap-1 font-medium text-rose-700 hover:underline cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        Delete
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Offer Modal */}
      <ModalDialog
        open={modalOpen}
        onClose={() => {
          setModalFeedback(null);
          setModalOpen(false);
        }}
        title={form.id ? 'Edit Offer / Bundle' : 'Create Offer / Bundle'}
        showCloseButton
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleSaveOffer(e)} className="space-y-4 text-xs">
          <FeedbackAlert feedback={modalFeedback} onDismiss={() => setModalFeedback(null)} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="offer-code" className="block font-medium text-slate-700">Offer Code *</label>
              <input
                id="offer-code"
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                placeholder="e.g. ANNUAL10 or BUNDLE3"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs uppercase"
              />
            </div>
            <div>
              <label htmlFor="offer-title" className="block font-medium text-slate-700">Title *</label>
              <input
                id="offer-title"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. 3-Month Advance Saver"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
          </div>

          <div>
            <label htmlFor="offer-desc" className="block font-medium text-slate-700">Description</label>
            <input
              id="offer-desc"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Optional short note shown to parents"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="offer-type" className="block font-medium text-slate-700">Offer Type</label>
              <select
                id="offer-type"
                value={form.offerType}
                onChange={(e) => setForm({ ...form, offerType: e.target.value as FeeOfferType })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="fixed">Fixed Discount (₹)</option>
                <option value="percentage">Percentage Discount (%)</option>
                <option value="bundle">Bundle Package (multi-month flat ₹)</option>
                <option value="advance">Advance Payment Incentive</option>
              </select>
            </div>
            <div>
              <label htmlFor="offer-scope" className="block font-medium text-slate-700">Scope</label>
              <select
                id="offer-scope"
                value={form.scope}
                onChange={(e) => {
                  const nextScope = e.target.value as FeeOfferScope;
                  setForm({
                    ...form,
                    scope: nextScope,
                    isPublic: nextScope === 'student' ? false : form.isPublic,
                  });
                }}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="global">Global (All Students)</option>
                <option value="class">Class-Specific (Multi-Class)</option>
                <option value="student">Student-Specific (Private)</option>
              </select>
            </div>
          </div>

          {/* Type-specific value fields */}
          <div className="grid grid-cols-1 gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
            {(form.offerType === 'fixed' || form.offerType === 'advance') && (
              <div>
                <label htmlFor="offer-disc-rs" className="block font-medium text-slate-700">
                  Discount (₹)
                </label>
                <PremiumNumberInput
                  id="offer-disc-rs"
                  min={0}
                  step="0.01"
                  value={form.discountRupees}
                  onChange={(e) => setForm({ ...form, discountRupees: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
            )}
            {(form.offerType === 'percentage' || form.offerType === 'advance') && (
              <div>
                <label htmlFor="offer-disc-pct" className="block font-medium text-slate-700">
                  Discount (%)
                </label>
                <PremiumNumberInput
                  id="offer-disc-pct"
                  min={0}
                  max={100}
                  step="0.01"
                  value={form.discountPercent}
                  onChange={(e) => setForm({ ...form, discountPercent: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
            )}
            {form.offerType === 'bundle' && (
              <>
                <div>
                  <label htmlFor="offer-bundle-months" className="block font-medium text-slate-700">
                    Bundle Months
                  </label>
                  <PremiumNumberInput
                    id="offer-bundle-months"
                    min={2}
                    value={form.bundleMonths}
                    onChange={(e) => setForm({ ...form, bundleMonths: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="offer-bundle-total" className="block font-medium text-slate-700">
                    Flat Bundle Total (₹)
                  </label>
                  <PremiumNumberInput
                    id="offer-bundle-total"
                    min={0}
                    step="0.01"
                    value={form.bundleTotalRupees}
                    onChange={(e) => setForm({ ...form, bundleTotalRupees: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
              </>
            )}
            <div>
              <label htmlFor="offer-min-months" className="block font-medium text-slate-700">
                Min Months
              </label>
              <PremiumNumberInput
                id="offer-min-months"
                min={1}
                value={form.minMonths}
                onChange={(e) => setForm({ ...form, minMonths: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
              />
            </div>
          </div>

          {/* Scope-specific selectors */}
          {form.scope === 'class' && (
            <div className="space-y-1.5">
              <p className="font-medium text-slate-700">Select Target Classes</p>
              <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto rounded-md border border-slate-200 p-2">
                {classOptions.map((cls) => {
                  const checked = form.targetClassNames.includes(cls);
                  return (
                    <label
                      key={cls}
                      className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 cursor-pointer ${
                        checked ? 'border-[#0F2942] bg-[#0F2942]/5 text-[#0F2942]' : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            targetClassNames: e.target.checked
                              ? [...form.targetClassNames, cls]
                              : form.targetClassNames.filter((c) => c !== cls),
                          })
                        }
                      />
                      {cls}
                    </label>
                  );
                })}
                {classOptions.length === 0 && (
                  <span className="text-slate-400">No classes found.</span>
                )}
              </div>
            </div>
          )}

          {form.scope === 'student' && (
            <div className="space-y-2 rounded-md border border-rose-200 bg-rose-50/50 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-800">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Private, hidden from public website — visible only to selected student(s) &amp; admin.
              </div>
              <input
                type="text"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Search students to target..."
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <div className="max-h-36 overflow-y-auto space-y-1 rounded-md border border-slate-200 bg-white p-2">
                {filteredModalStudents.map((s) => {
                  const checked = form.targetStudentIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className="flex items-center gap-2 rounded px-2 py-1 hover:bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            targetStudentIds: e.target.checked
                              ? [...form.targetStudentIds, s.id]
                              : form.targetStudentIds.filter((id) => id !== s.id),
                          })
                        }
                      />
                      <span className="font-medium text-slate-900">{s.name}</span>
                      <span className="font-mono text-[10px] text-slate-500">{s.loginId}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="offer-start" className="block font-medium text-slate-700">Start Date</label>
              <PremiumDateInput
                id="offer-start"
                required
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor="offer-expiry" className="block font-medium text-slate-700">Expiry Date</label>
              <PremiumDateInput
                id="offer-expiry"
                required
                value={form.expiryDate}
                onChange={(e) => setForm({ ...form, expiryDate: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor="offer-max" className="block font-medium text-slate-700">Max Redemptions</label>
              <PremiumNumberInput
                id="offer-max"
                min={1}
                value={form.maxRedemptions}
                onChange={(e) => setForm({ ...form, maxRedemptions: e.target.value })}
                placeholder="Unlimited"
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <label htmlFor="offer-applicable-periods" className="block font-medium text-slate-700">
              Applicable Billing Periods (Optional)
            </label>
            <input
              id="offer-applicable-periods"
              value={form.applicablePeriodsText}
              onChange={(e) => setForm({ ...form, applicablePeriodsText: e.target.value })}
              placeholder="e.g. 2026-04, 2026-05, 2026-06 (leave blank for all months)"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              />
              <span className="font-medium text-slate-800">Offer Active</span>
            </label>
            <label
              className={`inline-flex items-center gap-2 ${
                form.scope === 'student' ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <input
                type="checkbox"
                disabled={form.scope === 'student'}
                checked={form.scope === 'student' ? false : form.isPublic}
                onChange={(e) => setForm({ ...form, isPublic: e.target.checked })}
              />
              <span className="font-medium text-slate-800">Show on Public Website</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-50 cursor-pointer"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              {form.id ? 'Save Changes' : 'Create Offer'}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};

// =============================================================================
// 4. QR & Billing Settings Tab
// =============================================================================

const QrAndBillingSettingsTab: React.FC<{
  schoolId: string;
  onAddAudit?: (action: string, entityType: string, entityId: string, reason: string) => void;
}> = ({ schoolId, onAddAudit }) => {
  const [settings, setSettings] = useState<BillingSettings | null>(null);
  const [lateFeeRupees, setLateFeeRupees] = useState('0');
  const [dueDayDraft, setDueDayDraft] = useState<string | null>(null);
  const [qrPreviewUrl, setQrPreviewUrl] = useState<string | null>(null);
  const [resolvedQrUrl, setResolvedQrUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  // Monthly Billing Generator state
  const [genPeriod, setGenPeriod] = useState(currentYearMonth());
  const [runningGen, setRunningGen] = useState<'dry' | 'exec' | null>(null);
  const [genResult, setGenResult] = useState<Record<string, unknown> | null>(null);

  // Last authoritative settings + mirrors of the editable drafts, so a
  // background refresh can three-way merge instead of destroying edits
  // (this form was previously never auto-refreshed for that reason).
  const lastAuthoritativeSettingsRef = useRef<BillingSettings | null>(null);
  const settingsRef = useRef<BillingSettings | null>(null);
  settingsRef.current = settings;
  const lateFeeRupeesRef = useRef(lateFeeRupees);
  lateFeeRupeesRef.current = lateFeeRupees;
  const dueDayDraftRef = useRef(dueDayDraft);
  dueDayDraftRef.current = dueDayDraft;
  const settingsRequestRef = useRef(0);

  const loadSettings = useCallback(
    async (opts?: { silent?: boolean }) => {
      const requestSeq = ++settingsRequestRef.current;
      if (!opts?.silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await feeApiFetch<{ settings?: BillingSettings }>(
          `/api/fees/settings?schoolId=${encodeURIComponent(schoolId)}`
        );
        if (settingsRequestRef.current !== requestSeq) return;
        if (!res.settings) {
          // No saved settings yet: seed defaults once, never reset a form
          // the user is already editing on a background refresh.
          if (!settingsRef.current) {
            const defaults: BillingSettings = {
              schoolId,
              currency: 'INR',
              receiptPrefix: 'RCP',
              receiptNextSeq: 1,
              receiptPadding: 6,
              dueDayOfMonth: 10,
              lateFeePaise: 0,
              autoGenerateMonthly: true,
              publicOfferBannerEnabled: true,
              updatedAt: new Date().toISOString(),
            };
            lastAuthoritativeSettingsRef.current = defaults;
            setSettings(defaults);
            setLateFeeRupees('0');
          }
          return;
        }
        const incoming = res.settings;
        const lastAuthoritative = lastAuthoritativeSettingsRef.current;
        const local = settingsRef.current;
        if (lastAuthoritative && snapshotJsonEqual(incoming, lastAuthoritative)) {
          return;
        }
        const dirty =
          Boolean(local && lastAuthoritative && !snapshotJsonEqual(local, lastAuthoritative)) ||
          (lastAuthoritative !== null &&
            lateFeeRupeesRef.current !==
              String(paiseToRupees(lastAuthoritative.lateFeePaise || 0))) ||
          dueDayDraftRef.current !== null;
        lastAuthoritativeSettingsRef.current = incoming;
        if (!local || !lastAuthoritative || !dirty) {
          setSettings(incoming);
          setLateFeeRupees(String(paiseToRupees(incoming.lateFeePaise || 0)));
          setDueDayDraft(null);
          setQrPreviewUrl(null);
        } else {
          // Keep every field the user touched (UPI id, QR, due day, late
          // fee text, toggles); untouched fields take the new values.
          setSettings(
            mergeAuthoritativeRecord(
              lastAuthoritative as unknown as Record<string, unknown>,
              local as unknown as Record<string, unknown>,
              incoming as unknown as Record<string, unknown>
            ) as unknown as BillingSettings
          );
          setFeedback({
            tone: 'info',
            text: 'Billing settings were updated in another session. Your unsaved edits are kept here; saving will overwrite that update.',
          });
        }
        setError(null);
      } catch (err) {
        if (settingsRequestRef.current !== requestSeq) return;
        if (!opts?.silent) {
          setError(err instanceof Error ? err.message : 'Unable to load billing settings.');
        }
      } finally {
        if (settingsRequestRef.current === requestSeq && !opts?.silent) {
          setLoading(false);
        }
      }
    },
    [schoolId]
  );

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);
  useVersionSyncRefresh(schoolId, () => void loadSettings({ silent: true }));

  // Resolve persisted QR R2 key to presigned download URL (never pass blob: URLs)
  useEffect(() => {
    let active = true;
    const raw = (settings?.qrCodeUrl || '').trim();
    if (!raw || raw.startsWith('blob:')) {
      setResolvedQrUrl(null);
      return;
    }
    if (
      raw.startsWith('http://') ||
      raw.startsWith('https://') ||
      raw.startsWith('data:') ||
      raw.startsWith('/')
    ) {
      setResolvedQrUrl(raw);
      return;
    }
    void getPresignedDownloadUrl(raw)
      .then((res) => {
        if (active) setResolvedQrUrl(res.downloadUrl);
      })
      .catch(() => {
        if (active) setResolvedQrUrl(null);
      });
    return () => {
      active = false;
    };
  }, [settings?.qrCodeUrl]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings || saving) return;
    const dueDayError = dueDayDraft === null ? null : validateNumericDraft(dueDayDraft, { required: true, min: 1, max: 28, allowDecimal: false });
    const lateFeeError = validateNumericDraft(lateFeeRupees, { required: true, min: 0 });
    if (dueDayError || lateFeeError) {
      setFeedback({ tone: 'err', text: dueDayError ? 'Due day is required and must be a whole number between 1 and 28.' : 'Late fee is required. Enter 0 if there is no late fee.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const sanitizedQrCodeUrl =
        settings.qrCodeUrl && !settings.qrCodeUrl.startsWith('blob:')
          ? settings.qrCodeUrl.trim()
          : '';
      const payload: BillingSettings = {
        ...settings,
        schoolId,
        qrCodeUrl: sanitizedQrCodeUrl,
        dueDayOfMonth: settings.dueDayOfMonth,
        lateFeePaise: rupeesToPaise(parseOptionalNumber(lateFeeRupees) ?? 0),
        updatedAt: new Date().toISOString(),
      };
      const res = await feeApiFetch<{ settings?: BillingSettings }>('/api/fees/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      if (res.settings) {
        lastAuthoritativeSettingsRef.current = res.settings;
        setSettings(res.settings);
        setLateFeeRupees(String(paiseToRupees(res.settings.lateFeePaise || 0)));
        setDueDayDraft(null);
      }
      onAddAudit?.(
        'UPDATE_BILLING_SETTINGS',
        'billing_settings',
        schoolId,
        `Updated UPI/QR & billing rules (due day ${payload.dueDayOfMonth})`
      );
      setFeedback({ tone: 'ok', text: 'QR & billing settings saved successfully.' });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to save billing settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRunMonthlyGenerator = async (dryRun: boolean) => {
    if (!genPeriod.trim() || runningGen) return;
    setRunningGen(dryRun ? 'dry' : 'exec');
    setGenResult(null);
    setFeedback(null);
    try {
      const res = await feeApiFetch<Record<string, unknown>>(
        '/api/fees/admin/generate-monthly',
        {
          method: 'POST',
          body: JSON.stringify({
            schoolId,
            period: genPeriod.trim(),
            dryRun,
          }),
        }
      );
      setGenResult(res);
      if (!dryRun) {
        onAddAudit?.(
          'GENERATE_MONTHLY_BILLING',
          'billing',
          genPeriod.trim(),
          `Executed monthly billing run for ${genPeriod.trim()}`
        );
      }
      setFeedback({
        tone: 'ok',
        text: dryRun
          ? `Dry-run preview completed for ${genPeriod.trim()}.`
          : `Monthly billing executed for ${genPeriod.trim()}.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Monthly billing run failed.',
      });
    } finally {
      setRunningGen(null);
    }
  };

  const qrSafeDisplayUrl =
    qrPreviewUrl && !qrPreviewUrl.startsWith('blob:')
      ? qrPreviewUrl
      : resolvedQrUrl || '';
  const qrAssetValue: UploadedAsset | null =
    qrPreviewUrl || resolvedQrUrl || (settings?.qrCodeUrl && !settings.qrCodeUrl.startsWith('blob:'))
      ? {
          key:
            settings?.qrCodeUrl &&
            !settings.qrCodeUrl.startsWith('http://') &&
            !settings.qrCodeUrl.startsWith('https://') &&
            !settings.qrCodeUrl.startsWith('data:') &&
            !settings.qrCodeUrl.startsWith('/') &&
            !settings.qrCodeUrl.startsWith('blob:')
              ? settings.qrCodeUrl
              : 'payment-qr-current',
          url: qrSafeDisplayUrl || qrPreviewUrl || settings?.qrCodeUrl || '',
          name: 'School Payment QR',
          contentType: 'image/png',
          size: 1,
        }
      : null;

  return (
    <div className="space-y-5">
      <FeedbackAlert feedback={feedback} onDismiss={() => setFeedback(null)} />

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white p-12 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-[#0F2942]" aria-hidden="true" />
          Loading billing settings...
        </div>
      ) : error && !settings ? (
        <FeedbackAlert feedback={{ tone: 'err', text: error }} />
      ) : settings ? (
        <form onSubmit={(e) => void handleSaveSettings(e)} className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-5 space-y-4 text-xs">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <CreditCard className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#0F2942]">UPI, Payee &amp; Billing Rules</h3>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="bs-upi-id" className="block font-medium text-slate-700">UPI ID</label>
                <input
                  id="bs-upi-id"
                  value={settings.upiId || ''}
                  onChange={(e) => setSettings({ ...settings, upiId: e.target.value })}
                  placeholder="school@upi"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="bs-payee" className="block font-medium text-slate-700">Payee Display Name</label>
                <input
                  id="bs-payee"
                  value={settings.upiPayeeName || ''}
                  onChange={(e) => setSettings({ ...settings, upiPayeeName: e.target.value })}
                  placeholder="Success Sarthi School Trust"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label htmlFor="bs-due-day" className="block font-medium text-slate-700">Due Day of Month (1–28)</label>
                <PremiumNumberInput
                  id="bs-due-day"
                  min={1}
                  max={28}
                  required
                  allowDecimal={false}
                  value={dueDayDraft ?? settings.dueDayOfMonth}
                  onChange={(e) => {
                    const draft = e.target.value;
                    setDueDayDraft(draft);
                    const parsed = parseOptionalNumber(draft);
                    if (parsed !== null && Number.isInteger(parsed) && parsed >= 1 && parsed <= 28) {
                      setSettings({ ...settings, dueDayOfMonth: parsed });
                    }
                  }}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="bs-late-fee" className="block font-medium text-slate-700">Default Late Fee (₹)</label>
                <PremiumNumberInput
                  id="bs-late-fee"
                  min={0}
                  step="0.01"
                  required
                  value={lateFeeRupees}
                  onChange={(e) => setLateFeeRupees(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="bs-prefix" className="block font-medium text-slate-700">Receipt Prefix</label>
                <input
                  id="bs-prefix"
                  value={settings.receiptPrefix || 'RCP'}
                  onChange={(e) => setSettings({ ...settings, receiptPrefix: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label htmlFor="bs-instructions" className="block font-medium text-slate-700">
                Payment Instructions (shown to parents)
              </label>
              <textarea
                id="bs-instructions"
                rows={3}
                value={settings.paymentInstructions || ''}
                onChange={(e) => setSettings({ ...settings, paymentInstructions: e.target.value })}
                placeholder="Scan QR or pay via UPI, then upload the payment screenshot and enter the 12-digit UTR number."
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.autoGenerateMonthly}
                  onChange={(e) =>
                    setSettings({ ...settings, autoGenerateMonthly: e.target.checked })
                  }
                />
                <span className="font-medium text-slate-800">Auto-generate monthly invoices on the 1st</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.publicOfferBannerEnabled}
                  onChange={(e) =>
                    setSettings({ ...settings, publicOfferBannerEnabled: e.target.checked })
                  }
                />
                <span className="font-medium text-slate-800">Show public offer banner on website</span>
              </label>
            </div>

            <div className="flex justify-end border-t border-slate-100 pt-3">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-50 cursor-pointer"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                Save QR &amp; Billing Settings
              </button>
            </div>
          </div>

          {/* QR Code Uploader Panel */}
          <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <QrCode className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#0F2942]">School Payment QR Code</h3>
            </div>
            <UnifiedFileUploader
              folder={'payment-qr' as UploadFolder}
              schoolId={schoolId}
              accept="image/jpeg,image/png,image/webp"
              enableCrop={false}
              label="Upload or Replace UPI QR Code"
              hint="PNG, JPG, or WebP. Avoid cropping so QR modules remain scannable."
              value={qrAssetValue}
              onUploaded={(asset) => {
                const single = Array.isArray(asset) ? asset[0] : asset;
                if (!single) return;
                const hasRealUrl = Boolean(single.url && !single.url.startsWith('blob:'));
                const hasRealKey = Boolean(single.key && !single.key.startsWith('local-'));
                const persistedValue = hasRealUrl ? single.url : hasRealKey ? single.key : '';
                setQrPreviewUrl(single.url || null);
                setSettings((prev) => (prev ? { ...prev, qrCodeUrl: persistedValue } : prev));
                if (persistedValue) {
                  setFeedback({
                    tone: 'info',
                    text: 'QR image uploaded. Click "Save QR & Billing Settings" to publish it.',
                  });
                } else {
                  setFeedback({
                    tone: 'err',
                    text: 'QR image could not be stored in R2. Please verify cloud storage configuration and retry.',
                  });
                }
              }}
              onRemove={() => {
                setQrPreviewUrl(null);
                setResolvedQrUrl(null);
                setSettings((prev) => (prev ? { ...prev, qrCodeUrl: '' } : prev));
              }}
            />
            {qrSafeDisplayUrl && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-center">
                <SafeImage
                  src={qrSafeDisplayUrl}
                  alt="Configured school payment QR code"
                  className="mx-auto max-h-48 w-auto rounded border border-white bg-white p-1 object-contain"
                />
                <p className="mt-2 text-[11px] text-slate-500">
                  {settings.upiPayeeName || 'School Payee'} · {settings.upiId || 'No UPI ID set'}
                </p>
              </div>
            )}
          </div>
        </form>
      ) : null}

      {/* Monthly Billing Generator */}
      <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0F2942]">Monthly Billing Generator</h3>
            <p className="text-xs text-slate-500">
              Preview (dry run) or generate monthly full-month invoices idempotently for all active enrollments.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="gen-period" className="block text-xs font-medium text-slate-700">
              Billing Period (YYYY-MM)
            </label>
            <PremiumDateInput mode="month"
              id="gen-period"
              value={genPeriod}
              onChange={(e) => setGenPeriod(e.target.value)}
              className="mt-1 rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs"
            />
          </div>
          <button
            type="button"
            onClick={() => void handleRunMonthlyGenerator(true)}
            disabled={Boolean(runningGen) || !genPeriod}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-[#0F2942] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            {runningGen === 'dry' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            Dry-Run Preview
          </button>
          <button
            type="button"
            onClick={() => void handleRunMonthlyGenerator(false)}
            disabled={Boolean(runningGen) || !genPeriod}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0F2942] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3D5C] disabled:opacity-50 cursor-pointer"
          >
            {runningGen === 'exec' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            Execute Monthly Billing
          </button>
        </div>

        {genResult && (
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs font-mono text-slate-800 space-y-1">
            <pre className="whitespace-pre-wrap break-words text-[11px]">
              {JSON.stringify(genResult, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};

// =============================================================================
// Main Exported Container
// =============================================================================

export interface FeeManagementSubTabsProps {
  schoolId: string;
  schoolName?: string;
  students: StudentRecord[];
  classes: SchoolClass[];
  sectionsEnabled?: boolean;
  currentUserRole?: string;
  activeTab: FeeSubTabKey;
  onPendingCountChange?: (count: number) => void;
  onAddAudit?: (action: string, entityType: string, entityId: string, reason: string) => void;
}

export const FeeManagementSubTabs: React.FC<FeeManagementSubTabsProps> = ({
  schoolId,
  schoolName,
  students,
  classes,
  sectionsEnabled = true,
  currentUserRole,
  activeTab,
  onPendingCountChange,
  onAddAudit,
}) => {
  if (activeTab === 'student_overview') {
    return (
      <StudentBillingOverviewTab
        schoolId={schoolId}
        schoolName={schoolName}
        students={students}
        sectionsEnabled={sectionsEnabled}
        currentUserRole={currentUserRole}
        onAddAudit={onAddAudit}
      />
    );
  }
  if (activeTab === 'verifications') {
    return (
      <PendingVerificationsTab
        schoolId={schoolId}
        students={students}
        onPendingCountChange={onPendingCountChange}
        onAddAudit={onAddAudit}
      />
    );
  }
  if (activeTab === 'offers') {
    return (
      <OffersAndBundlesTab
        schoolId={schoolId}
        students={students}
        classes={classes}
        currentUserRole={currentUserRole}
        onAddAudit={onAddAudit}
      />
    );
  }
  if (activeTab === 'settings') {
    return <QrAndBillingSettingsTab schoolId={schoolId} onAddAudit={onAddAudit} />;
  }
  return null;
};
