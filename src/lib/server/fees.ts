import 'server-only';
import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isOwnerRole, isSuperAdminRole, normalizeRole } from '@/lib/auth/permissions';
import {
  computeMonthlyFeeLedger,
  computeStudentFinancialSummary,
  paiseToRupees,
  resolveApplicableFeePaise,
  rupeesToPaise,
} from '@/lib/fees/engine';
import { notifyStudentFeeChanged } from '@/lib/server/notificationTriggers';
import { requireAdmin, requireStaffOrAdmin, type AuthorizedUserContext } from '@/lib/server/auth';
import type {
  BillingAuditLog,
  BillingSettings,
  ClassFeeHistoryEntry,
  FeeReconciliationIssue,
  MonthlyFeeLedger,
  SchoolClass,
  StudentMonthFeeOverride,
  StudentSpecialFeeHistoryEntry,
  FeeInvoice,
  FeeInvoiceStatus,
  FeeLedgerEntry,
  FeeLedgerEntryType,
  FeeOffer,
  FeeOfferScope,
  FeeOfferType,
  FeePaymentAllocation,
  FeePaymentSubmission,
  FeePaymentSubmissionStatus,
  FeeReceipt,
  StudentFeeEnrollment,
  StudentFinancialSummary,
  StudentRecord,
} from '@/types/erp';

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ISO_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function isValidBillingPeriod(period: unknown): period is string {
  return typeof period === 'string' && PERIOD_RE.test(period.trim());
}

export function isValidIsoDate(dateStr: unknown): dateStr is string {
  return typeof dateStr === 'string' && ISO_DATE_RE.test(dateStr.trim());
}

export function todayDateIso(nowMs = Date.now()): string {
  // IST (UTC+5:30)
  const ist = new Date(nowMs + 5.5 * 60 * 60 * 1000);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentBillingPeriodIso(nowMs = Date.now()): string {
  return todayDateIso(nowMs).slice(0, 7);
}

/**
 * Strictly parses a non-negative integer paise value.
 * Rejects floats, negatives, strings, NaN, Infinity.
 */
export function parseNonNegativeIntPaise(value: unknown): number | null {
  if (typeof value !== 'number') return null;
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) return null;
  if (value > Number.MAX_SAFE_INTEGER) return null;
  return value;
}

/**
 * Strictly parses a positive integer paise value (> 0).
 */
export function parsePositiveIntPaise(value: unknown): number | null {
  const parsed = parseNonNegativeIntPaise(value);
  if (parsed === null || parsed <= 0) return null;
  return parsed;
}

export function isFinanceStaffRole(role: string | null | undefined): boolean {
  if (isSuperAdminRole(role) || isOwnerRole(role)) return true;
  const norm = normalizeRole(role);
  return norm === 'owner' || norm === 'executive' || norm === 'staff';
}

export async function requireFeeStaff(
  supabase: SupabaseClient,
  request: Request,
  schoolId: string
): Promise<{ user?: AuthorizedUserContext; errorResponse?: NextResponse }> {
  const authCheck = await requireStaffOrAdmin(supabase, request, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck;
  if (!isFinanceStaffRole(authCheck.user.role)) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Fee administration access requires Owner, Executive, or Staff role.' },
        { status: 403 }
      ),
    };
  }
  return authCheck;
}

export async function requireFeeAdmin(
  supabase: SupabaseClient,
  request: Request,
  schoolId: string
): Promise<{ user?: AuthorizedUserContext; errorResponse?: NextResponse }> {
  return requireAdmin(supabase, request, schoolId);
}

function asInt(val: unknown, fallback = 0): number {
  const n = typeof val === 'number' ? val : typeof val === 'string' ? Number(val) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.trunc(n);
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.map((v) => String(v || '').trim()).filter(Boolean);
}

export function defaultBillingSettings(schoolId: string): BillingSettings {
  return {
    schoolId,
    currency: 'INR',
    receiptPrefix: 'RCP-',
    receiptNextSeq: 1,
    receiptPadding: 6,
    dueDayOfMonth: 1,
    lateFeePaise: 0,
    autoGenerateMonthly: true,
    upiId: '',
    upiPayeeName: '',
    bankAccountName: '',
    bankAccountNumber: '',
    bankIfsc: '',
    bankName: '',
    qrCodeUrl: '',
    paymentInstructions: '',
    publicOfferBannerEnabled: true,
    updatedAt: new Date().toISOString(),
  };
}

export function mapBillingSettings(row: Record<string, unknown>, schoolId: string): BillingSettings {
  return {
    schoolId: String(row.school_id || schoolId),
    currency: String(row.currency || 'INR'),
    receiptPrefix: String(row.receipt_prefix || 'RCP-'),
    receiptNextSeq: Math.max(1, asInt(row.receipt_next_seq, 1)),
    receiptPadding: Math.min(12, Math.max(1, asInt(row.receipt_padding, 6))),
    dueDayOfMonth: Math.min(28, Math.max(1, asInt(row.due_day_of_month, 10))),
    lateFeePaise: Math.max(0, asInt(row.late_fee_paise, 0)),
    autoGenerateMonthly: row.auto_generate_monthly !== false,
    upiId: String(row.upi_id || ''),
    upiPayeeName: String(row.upi_payee_name || ''),
    bankAccountName: String(row.bank_account_name || ''),
    bankAccountNumber: String(row.bank_account_number || ''),
    bankIfsc: String(row.bank_ifsc || ''),
    bankName: String(row.bank_name || ''),
    qrCodeUrl: String(row.qr_code_url || ''),
    paymentInstructions: String(row.payment_instructions || ''),
    publicOfferBannerEnabled: row.public_offer_banner_enabled !== false,
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

export function mapStudentFeeEnrollment(row: Record<string, unknown>): StudentFeeEnrollment {
  const statusRaw = String(row.status || 'active');
  const status =
    statusRaw === 'paused' || statusRaw === 'withdrawn' ? statusRaw : 'active';
  return {
    id: String(row.id || ''),
    schoolId: String(row.school_id || ''),
    studentId: String(row.student_id || ''),
    studentName: String(row.student_name || ''),
    className: String(row.class_name || ''),
    section: String(row.section || ''),
    monthlyFeePaise: Math.max(0, asInt(row.monthly_fee_paise, 0)),
    enrollmentDate: String(row.enrollment_date || '').slice(0, 10),
    startPeriod: String(row.start_period || ''),
    endPeriod: row.end_period ? String(row.end_period) : null,
    status,
    isActive: row.is_active !== false,
    notes: String(row.notes || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export function mapFeeOffer(row: Record<string, unknown>): FeeOffer {
  const offerTypeRaw = String(row.offer_type || 'fixed');
  const offerType: FeeOfferType =
    offerTypeRaw === 'percentage' || offerTypeRaw === 'bundle' || offerTypeRaw === 'advance'
      ? offerTypeRaw
      : 'fixed';
  const scopeRaw = String(row.scope || 'global');
  const scope: FeeOfferScope =
    scopeRaw === 'class' || scopeRaw === 'student' ? scopeRaw : 'global';

  return {
    id: String(row.id || ''),
    schoolId: String(row.school_id || ''),
    code: String(row.code || ''),
    title: String(row.title || ''),
    description: String(row.description || ''),
    offerType,
    scope,
    isPublic: Boolean(row.is_public),
    targetClassNames: asStringArray(row.target_class_names),
    targetStudentIds: asStringArray(row.target_student_ids),
    discountPaise: Math.max(0, asInt(row.discount_paise, 0)),
    discountBps: Math.min(10000, Math.max(0, asInt(row.discount_bps, 0))),
    bundleMonths: Math.max(0, asInt(row.bundle_months, 0)),
    bundleTotalPaise: Math.max(0, asInt(row.bundle_total_paise, 0)),
    applicablePeriods: asStringArray(row.applicable_periods),
    minMonths: Math.max(0, asInt(row.min_months, 1)),
    startDate: String(row.start_date || '').slice(0, 10),
    expiryDate: String(row.expiry_date || '').slice(0, 10),
    maxRedemptions:
      row.max_redemptions === null || row.max_redemptions === undefined
        ? null
        : Math.max(1, asInt(row.max_redemptions, 1)),
    redemptionsCount: Math.max(0, asInt(row.redemptions_count, 0)),
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

/**
 * Strips private targeting fields before returning offers to public/student callers.
 */
export function sanitizeOfferForStudentOrPublic(offer: FeeOffer): Omit<FeeOffer, 'targetStudentIds'> & { targetStudentIds: never[] } {
  return {
    ...offer,
    targetStudentIds: [],
  };
}

export function mapFeeInvoice(row: Record<string, unknown>): FeeInvoice {
  const statusRaw = String(row.status || 'unpaid');
  const status: FeeInvoiceStatus =
    statusRaw === 'partial' || statusRaw === 'paid' || statusRaw === 'void'
      ? statusRaw
      : 'unpaid';
  return {
    id: String(row.id || ''),
    schoolId: String(row.school_id || ''),
    studentId: String(row.student_id || ''),
    studentName: String(row.student_name || ''),
    className: String(row.class_name || ''),
    billingPeriod: String(row.billing_period || ''),
    dueDate: String(row.due_date || '').slice(0, 10),
    baseAmountPaise: Math.max(0, asInt(row.base_amount_paise, 0)),
    discountPaise: Math.max(0, asInt(row.discount_paise, 0)),
    lateFeePaise: Math.max(0, asInt(row.late_fee_paise, 0)),
    amountDuePaise: Math.max(0, asInt(row.amount_due_paise, 0)),
    amountPaidPaise: Math.max(0, asInt(row.amount_paid_paise, 0)),
    status,
    notes: String(row.notes || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

const VALID_PAYMENT_MODES = new Set(['upi', 'bank_transfer', 'cash', 'cheque', 'card', 'online']);

export function mapFeePaymentSubmission(row: Record<string, unknown>): FeePaymentSubmission {
  const statusRaw = String(row.status || 'pending_verification');
  const status: FeePaymentSubmissionStatus =
    statusRaw === 'verified' || statusRaw === 'rejected'
      ? statusRaw
      : 'pending_verification';
  const modeRaw = String(row.payment_mode || 'upi');
  const paymentMode = (VALID_PAYMENT_MODES.has(modeRaw) ? modeRaw : 'upi') as FeePaymentSubmission['paymentMode'];
  return {
    id: String(row.id || ''),
    schoolId: String(row.school_id || ''),
    studentId: String(row.student_id || ''),
    studentName: String(row.student_name || ''),
    className: String(row.class_name || ''),
    idempotencyKey: String(row.idempotency_key || ''),
    selectedInvoiceIds: asStringArray(row.selected_invoice_ids),
    selectedPeriods: asStringArray(row.selected_periods),
    offerId: row.offer_id ? String(row.offer_id) : null,
    quotedBasePaise: Math.max(0, asInt(row.quoted_base_paise, 0)),
    quotedDiscountPaise: Math.max(0, asInt(row.quoted_discount_paise, 0)),
    submittedAmountPaise: Math.max(0, asInt(row.submitted_amount_paise, 0)),
    verifiedAmountPaise:
      row.verified_amount_paise === null || row.verified_amount_paise === undefined
        ? null
        : Math.max(0, asInt(row.verified_amount_paise, 0)),
    paymentMode,
    referenceUtr: String(row.reference_utr || ''),
    proofUrl: String(row.proof_url || ''),
    proofR2Key: String(row.proof_r2_key || ''),
    notes: String(row.notes || ''),
    status,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
    verifiedById: row.verified_by_id ? String(row.verified_by_id) : null,
    verifiedByName: row.verified_by_name ? String(row.verified_by_name) : null,
    verifiedAt: row.verified_at ? String(row.verified_at) : null,
    submittedById: row.submitted_by_id ? String(row.submitted_by_id) : null,
    submittedByName: row.submitted_by_name ? String(row.submitted_by_name) : null,
    submittedAt: String(row.submitted_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export function mapFeePaymentAllocation(row: Record<string, unknown>): FeePaymentAllocation {
  return {
    id: String(row.id || ''),
    schoolId: String(row.school_id || ''),
    submissionId: String(row.submission_id || ''),
    invoiceId: String(row.invoice_id || ''),
    billingPeriod: String(row.billing_period || ''),
    allocatedPaise: Math.max(0, asInt(row.allocated_paise, 0)),
    createdAt: String(row.created_at || ''),
  };
}

const VALID_LEDGER_TYPES = new Set<FeeLedgerEntryType>([
  'invoice_charge',
  'payment_verified',
  'discount_applied',
  'advance_credit',
  'advance_applied',
  'late_fee',
  'adjustment',
]);

export function mapFeeLedgerEntry(row: Record<string, unknown>): FeeLedgerEntry {
  const typeRaw = String(row.entry_type || 'adjustment') as FeeLedgerEntryType;
  const entryType = VALID_LEDGER_TYPES.has(typeRaw) ? typeRaw : 'adjustment';
  return {
    id: String(row.id || ''),
    schoolId: String(row.school_id || ''),
    studentId: String(row.student_id || ''),
    invoiceId: row.invoice_id ? String(row.invoice_id) : null,
    submissionId: row.submission_id ? String(row.submission_id) : null,
    receiptId: row.receipt_id ? String(row.receipt_id) : null,
    entryType,
    amountPaise: Math.max(0, asInt(row.amount_paise, 0)),
    direction: row.direction === 'credit' ? 'credit' : 'debit',
    description: String(row.description || ''),
    createdBy: row.created_by ? String(row.created_by) : null,
    createdAt: String(row.created_at || ''),
  };
}

export function mapFeeReceipt(row: Record<string, unknown>): FeeReceipt {
  return {
    id: String(row.id || ''),
    schoolId: String(row.school_id || ''),
    receiptNumber: String(row.receipt_number || ''),
    submissionId: String(row.submission_id || ''),
    studentId: String(row.student_id || ''),
    studentName: String(row.student_name || ''),
    className: String(row.class_name || ''),
    amountPaise: Math.max(0, asInt(row.amount_paise, 0)),
    discountPaise: Math.max(0, asInt(row.discount_paise, 0)),
    advanceCreditPaise: Math.max(0, asInt(row.advance_credit_paise, 0)),
    paymentMode: String(row.payment_mode || 'upi'),
    referenceUtr: String(row.reference_utr || ''),
    issuedById: row.issued_by_id ? String(row.issued_by_id) : null,
    issuedByName: row.issued_by_name ? String(row.issued_by_name) : null,
    issuedAt: String(row.issued_at || ''),
  };
}

export function mapBillingAuditLog(row: Record<string, unknown>): BillingAuditLog {
  return {
    id: String(row.id || ''),
    schoolId: String(row.school_id || ''),
    actorId: String(row.actor_id || ''),
    actorName: String(row.actor_name || ''),
    actorRole: String(row.actor_role || ''),
    action: String(row.action || ''),
    entityType: String(row.entity_type || ''),
    entityId: String(row.entity_id || ''),
    reason: row.reason ? String(row.reason) : null,
    metadata:
      row.metadata && typeof row.metadata === 'object'
        ? (row.metadata as Record<string, unknown>)
        : {},
    createdAt: String(row.created_at || ''),
  };
}

export function mapClassFeeHistory(row: Record<string, unknown>): ClassFeeHistoryEntry {
  return {
    id: String(row.id || ''),
    schoolId: String(row.school_id || ''),
    className: String(row.class_name || ''),
    section: String(row.section || ''),
    monthlyFeePaise: Math.max(0, asInt(row.monthly_fee_paise, 0)),
    effectiveFromPeriod: String(row.effective_from_period || ''),
    effectiveToPeriod: row.effective_to_period ? String(row.effective_to_period) : null,
    createdBy: String(row.created_by || ''),
    createdByName: row.created_by_name ? String(row.created_by_name) : null,
    reason: row.reason ? String(row.reason) : null,
    source: row.source ? String(row.source) : undefined,
    createdAt: String(row.created_at || ''),
  };
}

export function mapStudentSpecialFeeHistory(
  row: Record<string, unknown>
): StudentSpecialFeeHistoryEntry {
  return {
    id: String(row.id || ''),
    schoolId: String(row.school_id || ''),
    studentId: String(row.student_id || ''),
    monthlyFeePaise: Math.max(0, asInt(row.monthly_fee_paise, 0)),
    effectiveFromPeriod: String(row.effective_from_period || ''),
    effectiveToPeriod: row.effective_to_period ? String(row.effective_to_period) : null,
    createdBy: String(row.created_by || ''),
    createdByName: row.created_by_name ? String(row.created_by_name) : null,
    reason: row.reason ? String(row.reason) : null,
    source: row.source ? String(row.source) : undefined,
    createdAt: String(row.created_at || ''),
  };
}

export function mapStudentMonthFeeOverride(
  row: Record<string, unknown>
): StudentMonthFeeOverride {
  return {
    id: String(row.id || ''),
    schoolId: String(row.school_id || ''),
    studentId: String(row.student_id || ''),
    billingPeriod: String(row.billing_period || ''),
    monthlyFeePaise: Math.max(0, asInt(row.monthly_fee_paise, 0)),
    createdBy: String(row.created_by || ''),
    createdByName: row.created_by_name ? String(row.created_by_name) : null,
    reason: String(row.reason || ''),
    source: row.source ? String(row.source) : undefined,
    createdAt: String(row.created_at || ''),
  };
}

export interface FeeHistoryBundle {
  classFeeHistory: ClassFeeHistoryEntry[];
  specialFeeHistory: StudentSpecialFeeHistoryEntry[];
  monthOverrides: StudentMonthFeeOverride[];
  /** True when migration 0017 tables are not present yet. */
  migrationPending: boolean;
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /does not exist|schema cache|Could not find the table/i.test(error.message || '')
  );
}

/**
 * Loads effective-dated fee history. Before migration 0017 is run the
 * tables do not exist: history is empty and `migrationPending` is set so
 * callers flag it instead of silently pricing history at today's fee.
 */
export async function loadFeeHistory(
  supabase: SupabaseClient,
  schoolId: string,
  studentId: string
): Promise<FeeHistoryBundle> {
  const [classRes, specialRes, overrideRes] = await Promise.all([
    supabase.from('class_fee_history').select('*').eq('school_id', schoolId),
    supabase
      .from('student_special_fee_history')
      .select('*')
      .eq('school_id', schoolId)
      .eq('student_id', studentId),
    supabase
      .from('student_month_fee_overrides')
      .select('*')
      .eq('school_id', schoolId)
      .eq('student_id', studentId),
  ]);
  const migrationPending = [classRes.error, specialRes.error, overrideRes.error].some((e) =>
    isMissingTableError(e as { code?: string; message?: string } | null)
  );
  return {
    classFeeHistory: (classRes.data || []).map((r) =>
      mapClassFeeHistory(r as Record<string, unknown>)
    ),
    specialFeeHistory: (specialRes.data || []).map((r) =>
      mapStudentSpecialFeeHistory(r as Record<string, unknown>)
    ),
    monthOverrides: (overrideRes.data || []).map((r) =>
      mapStudentMonthFeeOverride(r as Record<string, unknown>)
    ),
    migrationPending,
  };
}

/** Current class fee (paise) from ERP classes, for current/future fallback only. */
export async function getCurrentClassFeePaise(
  supabase: SupabaseClient,
  schoolId: string,
  className: string,
  section: string
): Promise<number | null> {
  if (!className.trim()) return null;
  const { data, error } = await supabase
    .from('erp_records')
    .select('data')
    .eq('school_id', schoolId)
    .eq('collection', 'classes');
  if (error || !data) return null;
  const wantedClass = className.trim().toLowerCase();
  const wantedSection = section.trim().toLowerCase();
  for (const row of data) {
    const cls = row.data as SchoolClass | undefined;
    if (!cls || typeof cls.monthlyFee !== 'number') continue;
    if ((cls.name || '').trim().toLowerCase() !== wantedClass) continue;
    const clsSection = (cls.section || '').trim().toLowerCase();
    if (clsSection && wantedSection && clsSection !== wantedSection) continue;
    return rupeesToPaise(Math.max(0, cls.monthlyFee));
  }
  return null;
}

export async function getBillingSettings(
  supabase: SupabaseClient,
  schoolId: string
): Promise<BillingSettings> {
  const { data, error } = await supabase
    .from('billing_settings')
    .select('*')
    .eq('school_id', schoolId)
    .maybeSingle();

  if (error || !data) return defaultBillingSettings(schoolId);
  return mapBillingSettings(data as Record<string, unknown>, schoolId);
}

export async function getStudentRecordFromErp(
  supabase: SupabaseClient,
  schoolId: string,
  studentId: string
): Promise<StudentRecord | null> {
  const { data, error } = await supabase
    .from('erp_records')
    .select('data')
    .eq('school_id', schoolId)
    .eq('collection', 'students')
    .eq('id', studentId)
    .maybeSingle();

  if (error || !data?.data || typeof data.data !== 'object') return null;
  return data.data as StudentRecord;
}

export async function getStudentMapFromErp(
  supabase: SupabaseClient,
  schoolId: string
): Promise<Map<string, StudentRecord>> {
  const map = new Map<string, StudentRecord>();
  const { data, error } = await supabase
    .from('erp_records')
    .select('id, data')
    .eq('school_id', schoolId)
    .eq('collection', 'students');

  if (error || !data) return map;
  for (const row of data) {
    const recordData = row.data as StudentRecord | undefined;
    if (recordData && row.id) {
      map.set(String(row.id), recordData);
    }
  }
  return map;
}

export async function getStudentRedeemedOfferIds(
  supabase: SupabaseClient,
  schoolId: string,
  studentId: string
): Promise<string[]> {
  const { data, error } = await supabase
    .from('fee_offer_redemptions')
    .select('offer_id')
    .eq('school_id', schoolId)
    .eq('student_id', studentId);

  if (error || !data) return [];
  return Array.from(new Set(data.map((r) => String(r.offer_id || '')).filter(Boolean)));
}

export interface StudentFinancialSnapshot {
  student: StudentRecord | null;
  enrollment: StudentFeeEnrollment | null;
  invoices: FeeInvoice[];
  submissions: FeePaymentSubmission[];
  ledgerEntries: FeeLedgerEntry[];
  receipts: FeeReceipt[];
  allocations: FeePaymentAllocation[];
  redeemedOfferIds: string[];
  summary: StudentFinancialSummary;
  /** Authoritative month-wise ledger (joining..current); null if no start month is known. */
  monthlyLedger: MonthlyFeeLedger | null;
  reconciliation: FeeReconciliationIssue[];
  feeHistory: FeeHistoryBundle;
  currentPeriod: string;
}

/**
 * The one server entry point for a student's dues. Loads enrollment, fee
 * history, invoices and verified allocations and runs the authoritative
 * month-wise ledger; summary, portal, dashboard (via legacy feeDue sync),
 * reports and APK all render this same result.
 */
export async function getStudentFinancialSnapshot(
  supabase: SupabaseClient,
  schoolId: string,
  studentId: string,
  options: { currentPeriod?: string } = {}
): Promise<StudentFinancialSnapshot> {
  const currentPeriod = options.currentPeriod || currentBillingPeriodIso();
  const [
    student,
    enrollmentRes,
    invoicesRes,
    submissionsRes,
    ledgerRes,
    receiptsRes,
    redemptionsRes,
    feeHistory,
  ] = await Promise.all([
    getStudentRecordFromErp(supabase, schoolId, studentId),
    supabase
      .from('student_fee_enrollments')
      .select('*')
      .eq('school_id', schoolId)
      .eq('student_id', studentId)
      .maybeSingle(),
    supabase
      .from('fee_invoices')
      .select('*')
      .eq('school_id', schoolId)
      .eq('student_id', studentId)
      .order('billing_period', { ascending: false }),
    supabase
      .from('fee_payment_submissions')
      .select('*')
      .eq('school_id', schoolId)
      .eq('student_id', studentId)
      .order('submitted_at', { ascending: false }),
    supabase
      .from('fee_ledger_entries')
      .select('*')
      .eq('school_id', schoolId)
      .eq('student_id', studentId)
      .order('created_at', { ascending: true }),
    supabase
      .from('fee_receipts')
      .select('*')
      .eq('school_id', schoolId)
      .eq('student_id', studentId)
      .order('issued_at', { ascending: false }),
    supabase
      .from('fee_offer_redemptions')
      .select('offer_id')
      .eq('school_id', schoolId)
      .eq('student_id', studentId),
    loadFeeHistory(supabase, schoolId, studentId),
  ]);

  const enrollment = enrollmentRes.data
    ? mapStudentFeeEnrollment(enrollmentRes.data as Record<string, unknown>)
    : null;
  const invoices = (invoicesRes.data || []).map((r) => mapFeeInvoice(r as Record<string, unknown>));
  const submissions = (submissionsRes.data || []).map((r) =>
    mapFeePaymentSubmission(r as Record<string, unknown>)
  );
  const ledgerEntries = (ledgerRes.data || []).map((r) =>
    mapFeeLedgerEntry(r as Record<string, unknown>)
  );
  const receipts = (receiptsRes.data || []).map((r) => mapFeeReceipt(r as Record<string, unknown>));
  const redeemedOfferIds = Array.from(
    new Set((redemptionsRes.data || []).map((r) => String(r.offer_id || '')).filter(Boolean))
  );

  let allocations: FeePaymentAllocation[] = [];
  if (submissions.length > 0 || invoices.length > 0) {
    const queries = [];
    if (submissions.length > 0) {
      queries.push(
        supabase
          .from('fee_payment_allocations')
          .select('*')
          .eq('school_id', schoolId)
          .in('submission_id', submissions.map((s) => s.id))
      );
    }
    if (invoices.length > 0) {
      queries.push(
        supabase
          .from('fee_payment_allocations')
          .select('*')
          .eq('school_id', schoolId)
          .in('invoice_id', invoices.map((i) => i.id))
      );
    }
    const results = await Promise.all(queries);
    const byId = new Map<string, FeePaymentAllocation>();
    for (const res of results) {
      for (const row of res.data || []) {
        const alloc = mapFeePaymentAllocation(row as Record<string, unknown>);
        if (alloc.id) byId.set(alloc.id, alloc);
      }
    }
    allocations = Array.from(byId.values());
  }

  const reconciliation: FeeReconciliationIssue[] = [];
  if (feeHistory.migrationPending) {
    reconciliation.push({
      code: 'fee_history_migration_pending',
      detail:
        'Fee history tables (migration 0017) are not present yet; historical months use invoice base amounts and unknown months are flagged, not priced at today\'s fee.',
    });
  }
  if (student?.status === 'transferred' && enrollment?.status === 'active') {
    reconciliation.push({
      code: 'transferred_student_active_enrollment',
      detail:
        'Student record is transferred but fee enrollment is still active; accrual follows the enrollment until an end month is recorded (withdrawal rule undecided).',
    });
  }
  if (!enrollment) {
    reconciliation.push({
      code: 'no_fee_enrollment',
      detail: 'Student has no fee enrollment record; month rows are derived from the student record where possible.',
    });
  }

  const className = student?.className || enrollment?.className || '';
  const section = student?.section || enrollment?.section || '';
  const joiningDate = student?.joiningDate || enrollment?.enrollmentDate || undefined;
  const startPeriod =
    enrollment?.startPeriod ||
    student?.pendingFromMonth ||
    (joiningDate ? joiningDate.slice(0, 7) : undefined);

  let currentFeePaise: number | null = enrollment ? enrollment.monthlyFeePaise : null;
  let currentFeeSource: 'enrollment_current' | 'class_current' = 'enrollment_current';
  if (!enrollment) {
    currentFeePaise = await getCurrentClassFeePaise(supabase, schoolId, className, section);
    currentFeeSource = 'class_current';
  }

  let endPeriod: string | null = enrollment?.endPeriod ?? null;
  if (enrollment && !endPeriod && (!enrollment.isActive || enrollment.status !== 'active')) {
    // Existing rule: paused/withdrawn/inactive enrollments accrue no new
    // months. With no recorded end month, stop at the last recorded
    // activity month and flag it rather than accruing to today.
    const updatedPeriod = (enrollment.updatedAt || '').slice(0, 7);
    const lastInvoicePeriod = invoices
      .map((i) => i.billingPeriod)
      .filter((p) => PERIOD_RE.test(p))
      .sort()
      .pop();
    const candidate = [updatedPeriod, lastInvoicePeriod || '', startPeriod || '']
      .filter((p) => PERIOD_RE.test(p))
      .sort()
      .pop();
    endPeriod = candidate && candidate < currentPeriod ? candidate : currentPeriod;
    reconciliation.push({
      code: 'inactive_without_end_period',
      period: endPeriod,
      detail:
        'Enrollment is paused/withdrawn/inactive with no end month recorded; accrual was stopped at the last recorded month. Withdrawal/pause month charging is undecided.',
    });
  }

  const verifiedSubmissionIds = new Set(
    submissions.filter((s) => s.status === 'verified').map((s) => s.id)
  );
  const verifiedAllocations = allocations.filter((a) => verifiedSubmissionIds.has(a.submissionId));
  for (const alloc of allocations) {
    if (!verifiedSubmissionIds.has(alloc.submissionId)) {
      reconciliation.push({
        code: 'allocation_without_verified_submission',
        period: alloc.billingPeriod,
        detail: `Allocation ${alloc.id} does not belong to a verified submission for this student; excluded from month dues.`,
        amountPaise: alloc.allocatedPaise,
      });
    }
  }

  const openingBalancePaise =
    typeof student?.openingBalancePaise === 'number' && student.openingBalancePaise >= 0
      ? student.openingBalancePaise
      : 0;

  let monthlyLedger: MonthlyFeeLedger | null = null;
  if (startPeriod && PERIOD_RE.test(startPeriod)) {
    monthlyLedger = computeMonthlyFeeLedger({
      studentId,
      className,
      section,
      joiningDate,
      startPeriod,
      currentPeriod,
      endPeriod,
      classFeeHistory: feeHistory.classFeeHistory,
      specialFeeHistory: feeHistory.specialFeeHistory,
      monthOverrides: feeHistory.monthOverrides,
      currentFeePaise,
      currentFeeSource,
      invoices,
      allocations: verifiedAllocations,
      submissions,
      openingBalancePaise,
    });
    reconciliation.push(...monthlyLedger.reconciliation);
  } else {
    reconciliation.push({
      code: 'no_joining_or_start_month',
      detail:
        'No joining date or pending-from month is recorded; month-wise dues cannot be calculated and legacy feeDue is carried as a non-month balance.',
      amountPaise:
        student && typeof student.feeDue === 'number' && student.feeDue > 0
          ? rupeesToPaise(student.feeDue)
          : 0,
    });
    if (invoices.length === 0 && student && student.feeDue > 0) {
      monthlyLedger = computeMonthlyFeeLedger({
        studentId,
        className,
        section,
        startPeriod: currentPeriod,
        currentPeriod,
        endPeriod: currentPeriod,
        currentFeePaise: 0,
        invoices: [],
        allocations: [],
        legacyNonMonthPaise: rupeesToPaise(student.feeDue),
      });
      // The synthetic current row is not a real charge; keep only the
      // non-month balance so totals match the legacy amount exactly.
      monthlyLedger = {
        ...monthlyLedger,
        rows: [],
        monthlyOutstandingPaise: 0,
        totalFeePaise: 0,
        totalOutstandingPaise: monthlyLedger.nonMonthOutstandingPaise,
      };
      reconciliation.push(...monthlyLedger.reconciliation);
    }
  }

  const currentRow = monthlyLedger?.rows.find((r) => r.period === currentPeriod);
  const summary = computeStudentFinancialSummary({
    invoices,
    submissions,
    ledgerEntries,
    monthlyLedger,
    monthlyFeePaise: currentRow?.feePaise ?? enrollment?.monthlyFeePaise ?? currentFeePaise ?? 0,
    openingBalancePaise,
  });

  return {
    student,
    enrollment,
    invoices,
    submissions,
    ledgerEntries,
    receipts,
    allocations,
    redeemedOfferIds,
    summary,
    monthlyLedger,
    reconciliation,
    feeHistory,
    currentPeriod,
  };
}

/**
 * Recalculates legacy `feeDue` (rupees) on the ERP student record from the
 * authoritative month-wise ledger, so dashboard, portal, reports and APK
 * fallbacks show the identical total. Never throws.
 */
export async function syncLegacyStudentFeeDue(
  supabase: SupabaseClient,
  schoolId: string,
  studentId: string
): Promise<number | null> {
  try {
    const snapshot = await getStudentFinancialSnapshot(supabase, schoolId, studentId);
    const outstandingPaise = snapshot.summary.outstandingPaise;
    const feeDueRupees = paiseToRupees(outstandingPaise);

    const { data: erpRow } = await supabase
      .from('erp_records')
      .select('data')
      .eq('school_id', schoolId)
      .eq('collection', 'students')
      .eq('id', studentId)
      .maybeSingle();

    if (erpRow?.data && typeof erpRow.data === 'object') {
      const updatedData = {
        ...(erpRow.data as Record<string, unknown>),
        feeDue: feeDueRupees,
      };
      await supabase
        .from('erp_records')
        .update({ data: updatedData })
        .eq('school_id', schoolId)
        .eq('collection', 'students')
        .eq('id', studentId);
    }

    return outstandingPaise;
  } catch {
    return null;
  }
}

/** Syncs legacy feeDue for many students in bounded batches (no silent cap). */
export async function syncLegacyFeeDueForStudents(
  supabase: SupabaseClient,
  schoolId: string,
  studentIds: string[]
): Promise<{ synced: number; failed: number }> {
  const unique = Array.from(new Set(studentIds.filter(Boolean)));
  let synced = 0;
  let failed = 0;
  for (let i = 0; i < unique.length; i += 20) {
    const batch = unique.slice(i, i + 20);
    const results = await Promise.allSettled(
      batch.map((sid) => syncLegacyStudentFeeDue(supabase, schoolId, sid))
    );
    for (const result of results) {
      if (result.status === 'fulfilled' && result.value !== null) synced += 1;
      else failed += 1;
    }
  }
  return { synced, failed };
}

/**
 * Idempotently creates a monthly invoice for a specific `(schoolId, studentId, billingPeriod)`
 * along with its immutable `invoice_charge` ledger entry.
 */
export async function ensureInvoiceForPeriod(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    studentId: string;
    studentName: string;
    className: string;
    billingPeriod: string;
    monthlyFeePaise: number;
    /** Explicit due date (joining date for the joining month). */
    dueDate?: string;
    /** @deprecated Confirmed rule: later months are due on the 1st. */
    dueDayOfMonth?: number;
    notes?: string;
    actorId?: string;
  }
): Promise<{ invoice: FeeInvoice | null; created: boolean }> {
  const { data: existing } = await supabase
    .from('fee_invoices')
    .select('*')
    .eq('school_id', params.schoolId)
    .eq('student_id', params.studentId)
    .eq('billing_period', params.billingPeriod)
    .maybeSingle();

  if (existing) {
    return { invoice: mapFeeInvoice(existing as Record<string, unknown>), created: false };
  }

  const dueDate =
    params.dueDate && ISO_DATE_RE.test(params.dueDate)
      ? params.dueDate
      : `${params.billingPeriod}-01`;

  const { data: inserted, error: insertError } = await supabase
    .from('fee_invoices')
    .insert({
      id: `inv_${randomBytes(8).toString('hex')}`,
      school_id: params.schoolId,
      student_id: params.studentId,
      student_name: params.studentName,
      class_name: params.className,
      billing_period: params.billingPeriod,
      due_date: dueDate,
      base_amount_paise: params.monthlyFeePaise,
      discount_paise: 0,
      late_fee_paise: 0,
      amount_due_paise: params.monthlyFeePaise,
      amount_paid_paise: 0,
      status: 'unpaid',
      notes: params.notes || '',
    })
    .select('*')
    .maybeSingle();

  if (insertError) {
    // Handle race condition on unique(school_id, student_id, billing_period)
    if (insertError.code === '23505') {
      const { data: retry } = await supabase
        .from('fee_invoices')
        .select('*')
        .eq('school_id', params.schoolId)
        .eq('student_id', params.studentId)
        .eq('billing_period', params.billingPeriod)
        .maybeSingle();
      return {
        invoice: retry ? mapFeeInvoice(retry as Record<string, unknown>) : null,
        created: false,
      };
    }
    throw new Error(insertError.message || 'Failed to create invoice.');
  }

  if (!inserted) return { invoice: null, created: false };
  const invoice = mapFeeInvoice(inserted as Record<string, unknown>);

  await supabase.from('fee_ledger_entries').insert({
    id: `led_${randomBytes(8).toString('hex')}`,
    school_id: params.schoolId,
    student_id: params.studentId,
    invoice_id: invoice.id,
    entry_type: 'invoice_charge',
    amount_paise: params.monthlyFeePaise,
    direction: 'debit',
    description: `Monthly tuition fee invoice for ${params.billingPeriod}`,
    created_by: params.actorId || 'system:enrollment',
  });

  return { invoice, created: true };
}

export async function recordBillingAuditLog(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    actorId: string;
    actorName: string;
    actorRole: string;
    action: string;
    entityType: string;
    entityId: string;
    reason?: string;
    metadata?: Record<string, unknown>;
  }
): Promise<boolean> {
  try {
    const { error } = await supabase.from('billing_audit_logs').insert({
      id: `baud_${randomBytes(8).toString('hex')}`,
      school_id: params.schoolId,
      actor_id: params.actorId,
      actor_name: params.actorName,
      actor_role: params.actorRole,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId,
      reason: params.reason ?? null,
      metadata: params.metadata ?? {},
    });
    return !error;
  } catch {
    // Non-blocking audit log write
    return false;
  }
}

/**
 * Exact-month outstanding for selected periods from a snapshot: ledger row
 * for joining..current, resolved applicable fee minus exact-month
 * allocations for future months, 0 outside the accrual range, and null
 * when a historical fee is unknown (caller must not invent a price).
 */
export function outstandingByPeriodForSnapshot(
  snapshot: StudentFinancialSnapshot,
  studentId: string,
  periods: string[]
): Record<string, number | null> {
  const currentPeriod = snapshot.currentPeriod;
  const verifiedSubmissionIds = new Set(
    snapshot.submissions.filter((sub) => sub.status === 'verified').map((sub) => sub.id)
  );
  const result: Record<string, number | null> = {};
  for (const period of periods) {
    const row = snapshot.monthlyLedger?.rows.find((r) => r.period === period);
    if (row) {
      result[period] = row.outstandingPaise;
      continue;
    }
    if (period <= currentPeriod) {
      result[period] = 0;
      continue;
    }
    const futureInvoice = snapshot.invoices.find(
      (inv) => inv.billingPeriod === period && inv.status !== 'void'
    );
    const resolved = resolveApplicableFeePaise({
      studentId,
      className: snapshot.student?.className || snapshot.enrollment?.className || '',
      section: snapshot.student?.section || snapshot.enrollment?.section || '',
      classFeeHistory: snapshot.feeHistory.classFeeHistory,
      specialFeeHistory: snapshot.feeHistory.specialFeeHistory,
      monthOverrides: snapshot.feeHistory.monthOverrides,
      currentFeePaise: snapshot.enrollment?.monthlyFeePaise ?? null,
      period,
      currentPeriod,
      invoiceBasePaise: futureInvoice ? futureInvoice.baseAmountPaise : null,
    });
    if (resolved.feePaise === null) {
      result[period] = null;
      continue;
    }
    const allocated = snapshot.allocations
      .filter((a) => a.billingPeriod === period && verifiedSubmissionIds.has(a.submissionId))
      .reduce((sum, a) => sum + a.allocatedPaise, 0);
    const payable = Math.max(
      0,
      resolved.feePaise - (futureInvoice?.discountPaise || 0) + (futureInvoice?.lateFeePaise || 0)
    );
    result[period] = Math.max(
      0,
      payable - Math.max(allocated, futureInvoice?.amountPaidPaise || 0)
    );
  }
  return result;
}

/**
 * Seeds effective-dated history at enrollment so later missing-invoice
 * months price at the fee applicable then: a student fee that differs
 * from the current class fee is a special fee; an equal fee seeds class
 * history (only when no covering class row exists). Pre-migration this
 * is a no-op flagged via `migrationPending`.
 */
export async function seedFeeHistoryAtEnrollment(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    studentId: string;
    className: string;
    section: string;
    monthlyFeePaise: number;
    startPeriod: string;
    isSpecialFee?: boolean;
    actorId: string;
    actorName: string;
    actorRole: string;
  }
): Promise<{ seeded: 'special' | 'class' | null; migrationPending: boolean }> {
  const history = await loadFeeHistory(supabase, params.schoolId, params.studentId);
  if (history.migrationPending) return { seeded: null, migrationPending: true };
  const classFeePaise = await getCurrentClassFeePaise(
    supabase,
    params.schoolId,
    params.className,
    params.section
  );
  const isSpecial =
    params.isSpecialFee === true ||
    (classFeePaise !== null && classFeePaise !== params.monthlyFeePaise);
  if (isSpecial) {
    const covering = history.specialFeeHistory.some(
      (e) =>
        e.effectiveFromPeriod <= params.startPeriod &&
        (!e.effectiveToPeriod || e.effectiveToPeriod >= params.startPeriod) &&
        e.monthlyFeePaise === params.monthlyFeePaise
    );
    if (covering) return { seeded: null, migrationPending: false };
    const { error } = await supabase.from('student_special_fee_history').insert({
      id: `sfh_${randomBytes(8).toString('hex')}`,
      school_id: params.schoolId,
      student_id: params.studentId,
      monthly_fee_paise: params.monthlyFeePaise,
      effective_from_period: params.startPeriod,
      effective_to_period: null,
      created_by: params.actorId,
      created_by_name: params.actorName,
      reason: 'Special student fee recorded at enrollment.',
      source: 'enrollment_special',
    });
    return {
      seeded: error ? null : 'special',
      migrationPending: isMissingTableError(error as { code?: string; message?: string } | null),
    };
  }
  if (classFeePaise !== null && params.className.trim()) {
    const covering = history.classFeeHistory.some(
      (e) =>
        e.className.trim().toLowerCase() === params.className.trim().toLowerCase() &&
        (e.section.trim() === '' ||
          e.section.trim().toLowerCase() === params.section.trim().toLowerCase()) &&
        e.effectiveFromPeriod <= params.startPeriod &&
        (!e.effectiveToPeriod || e.effectiveToPeriod >= params.startPeriod)
    );
    if (covering) return { seeded: null, migrationPending: false };
    const { error } = await supabase.from('class_fee_history').insert({
      id: `cfh_${randomBytes(8).toString('hex')}`,
      school_id: params.schoolId,
      class_name: params.className,
      section: params.section,
      monthly_fee_paise: params.monthlyFeePaise,
      effective_from_period: params.startPeriod,
      effective_to_period: null,
      created_by: params.actorId,
      created_by_name: params.actorName,
      reason: 'Class fee recorded at enrollment.',
      source: 'enrollment_class_fee',
    });
    return {
      seeded: error ? null : 'class',
      migrationPending: isMissingTableError(error as { code?: string; message?: string } | null),
    };
  }
  return { seeded: null, migrationPending: false };
}

export interface FeeChangeRequest {
  scope: 'month' | 'special' | 'class';
  monthlyFeePaise: number;
  /** scope=month: exactly these intended month(s). */
  periods?: string[];
  /** scope=special|class: first month the new fee applies to. */
  effectiveFromPeriod?: string;
  effectiveToPeriod?: string | null;
  className?: string;
  section?: string;
  reason: string;
  source?: string;
}

export interface FeeChangeResult {
  applied: boolean;
  migrationPending: boolean;
  historyIds: string[];
  affectedStudentIds: string[];
  affectedPeriods: string[];
  previousFees: Array<{ period: string; feePaise: number | null; source: string }>;
  refreshedInvoiceIds: string[];
  auditRecorded: boolean;
  synced: number;
  syncFailed: number;
}

/**
 * Applies an admin fee change for exactly the intended month(s):
 * - month: one append-only override per listed period (historical,
 *   current or future), nothing else changes;
 * - special: effective-dated special fee for this student;
 * - class: effective-dated class fee for every enrolled student in the
 *   class/section without a special fee or month override for a month.
 * Payment submissions/allocations/receipts are never touched. Existing
 * invoice caches for intended months are refreshed (paid/discount/late
 * preserved), legacy feeDue is re-synced from the ledger for every
 * affected student, the change is audited with actor + timestamp, and
 * other admins are notified.
 */
export async function applyFeeChange(
  supabase: SupabaseClient,
  params: {
    schoolId: string;
    studentId: string;
    studentName: string;
    className: string;
    section: string;
    change: FeeChangeRequest;
    actorId: string;
    actorName: string;
    actorRole: string;
  }
): Promise<FeeChangeResult> {
  const { schoolId, studentId, change } = params;
  const currentPeriod = currentBillingPeriodIso();
  const before = await getStudentFinancialSnapshot(supabase, schoolId, studentId);
  const intendedPeriods =
    change.scope === 'month'
      ? Array.from(new Set(change.periods || [])).sort()
      : [change.effectiveFromPeriod || currentPeriod];
  const previousFees = intendedPeriods.map((period) => {
    const row = before.monthlyLedger?.rows.find((r) => r.period === period);
    if (row) return { period, feePaise: row.feePaise, source: row.feeSource };
    const resolved = resolveApplicableFeePaise({
      studentId,
      className: params.className,
      section: params.section,
      classFeeHistory: before.feeHistory.classFeeHistory,
      specialFeeHistory: before.feeHistory.specialFeeHistory,
      monthOverrides: before.feeHistory.monthOverrides,
      currentFeePaise: before.enrollment?.monthlyFeePaise ?? null,
      period,
      currentPeriod,
    });
    return { period, feePaise: resolved.feePaise, source: resolved.source };
  });

  const historyIds: string[] = [];
  const insertRows: Array<{ table: string; row: Record<string, unknown> }> = [];
  if (change.scope === 'month') {
    for (const period of intendedPeriods) {
      const id = `mfo_${randomBytes(8).toString('hex')}`;
      historyIds.push(id);
      insertRows.push({
        table: 'student_month_fee_overrides',
        row: {
          id,
          school_id: schoolId,
          student_id: studentId,
          billing_period: period,
          monthly_fee_paise: change.monthlyFeePaise,
          created_by: params.actorId,
          created_by_name: params.actorName,
          reason: change.reason,
          source: change.source || 'admin_month_override',
        },
      });
    }
  } else if (change.scope === 'special') {
    const id = `sfh_${randomBytes(8).toString('hex')}`;
    historyIds.push(id);
    insertRows.push({
      table: 'student_special_fee_history',
      row: {
        id,
        school_id: schoolId,
        student_id: studentId,
        monthly_fee_paise: change.monthlyFeePaise,
        effective_from_period: intendedPeriods[0],
        effective_to_period: change.effectiveToPeriod ?? null,
        created_by: params.actorId,
        created_by_name: params.actorName,
        reason: change.reason,
        source: change.source || 'admin_special_fee',
      },
    });
  } else {
    const id = `cfh_${randomBytes(8).toString('hex')}`;
    historyIds.push(id);
    insertRows.push({
      table: 'class_fee_history',
      row: {
        id,
        school_id: schoolId,
        class_name: change.className || params.className,
        section: change.section ?? params.section ?? '',
        monthly_fee_paise: change.monthlyFeePaise,
        effective_from_period: intendedPeriods[0],
        effective_to_period: change.effectiveToPeriod ?? null,
        created_by: params.actorId,
        created_by_name: params.actorName,
        reason: change.reason,
        source: change.source || 'admin_class_fee',
      },
    });
  }

  for (const { table, row } of insertRows) {
    const { error } = await supabase.from(table).insert(row);
    if (error) {
      return {
        applied: false,
        migrationPending: isMissingTableError(
          error as { code?: string; message?: string }
        ),
        historyIds: [],
        affectedStudentIds: [],
        affectedPeriods: intendedPeriods,
        previousFees,
        refreshedInvoiceIds: [],
        auditRecorded: false,
        synced: 0,
        syncFailed: 0,
      };
    }
  }

  // Affected students: this student, or every enrollment in the class.
  let affectedStudentIds = [studentId];
  if (change.scope === 'class') {
    const { data: enrollments } = await supabase
      .from('student_fee_enrollments')
      .select('student_id, class_name, section')
      .eq('school_id', schoolId);
    const wantedClass = (change.className || params.className).trim().toLowerCase();
    const wantedSection = (change.section ?? params.section ?? '').trim().toLowerCase();
    affectedStudentIds = Array.from(
      new Set(
        (enrollments || [])
          .filter(
            (e) =>
              String(e.class_name || '').trim().toLowerCase() === wantedClass &&
              (!wantedSection ||
                String(e.section || '').trim().toLowerCase() === wantedSection)
          )
          .map((e) => String(e.student_id || ''))
          .filter(Boolean)
      )
    );
    if (!affectedStudentIds.includes(studentId)) affectedStudentIds.push(studentId);
  }

  // Refresh existing invoice caches for intended months only. The ledger
  // remains authoritative; this keeps invoice lists/reminders aligned.
  const refreshedInvoiceIds: string[] = [];
  const fromPeriod = intendedPeriods[0];
  const toPeriod =
    change.scope === 'month'
      ? intendedPeriods[intendedPeriods.length - 1]
      : change.effectiveToPeriod || '9999-12';
  for (const affectedId of affectedStudentIds) {
    const snapshot = await getStudentFinancialSnapshot(supabase, schoolId, affectedId);
    const joiningDate = snapshot.student?.joiningDate || snapshot.enrollment?.enrollmentDate || '';
    const startPeriod = snapshot.enrollment?.startPeriod || '';
    for (const invoice of snapshot.invoices) {
      if (invoice.status === 'void') continue;
      if (change.scope === 'month' && !intendedPeriods.includes(invoice.billingPeriod)) continue;
      if (change.scope !== 'month' && (invoice.billingPeriod < fromPeriod || invoice.billingPeriod > toPeriod)) {
        continue;
      }
      // A higher-priority layer (override > special > class) may still win
      // for this month; only refresh when the ledger fee actually changed
      // to the new amount for an in-range month, or resolve it directly.
      const row = snapshot.monthlyLedger?.rows.find((r) => r.period === invoice.billingPeriod);
      const resolved = row
        ? { feePaise: row.feePaise }
        : resolveApplicableFeePaise({
            studentId: affectedId,
            className: snapshot.student?.className || snapshot.enrollment?.className || '',
            section: snapshot.student?.section || snapshot.enrollment?.section || '',
            classFeeHistory: snapshot.feeHistory.classFeeHistory,
            specialFeeHistory: snapshot.feeHistory.specialFeeHistory,
            monthOverrides: snapshot.feeHistory.monthOverrides,
            currentFeePaise: snapshot.enrollment?.monthlyFeePaise ?? null,
            period: invoice.billingPeriod,
            currentPeriod,
            invoiceBasePaise: invoice.baseAmountPaise,
          });
      if (resolved.feePaise === null || resolved.feePaise === invoice.baseAmountPaise) continue;
      const amountDuePaise = Math.max(
        0,
        resolved.feePaise - invoice.discountPaise + invoice.lateFeePaise
      );
      const status =
        invoice.amountPaidPaise >= amountDuePaise
          ? 'paid'
          : invoice.amountPaidPaise > 0
            ? 'partial'
            : 'unpaid';
      const dueDate =
        joiningDate &&
        invoice.billingPeriod === startPeriod &&
        joiningDate.slice(0, 7) === invoice.billingPeriod
          ? joiningDate
          : `${invoice.billingPeriod}-01`;
      const { error } = await supabase
        .from('fee_invoices')
        .update({
          base_amount_paise: resolved.feePaise,
          amount_due_paise: amountDuePaise,
          status,
          due_date: dueDate,
        })
        .eq('school_id', schoolId)
        .eq('id', invoice.id);
      if (!error) refreshedInvoiceIds.push(invoice.id);
    }
  }

  const syncResult = await syncLegacyFeeDueForStudents(supabase, schoolId, affectedStudentIds);

  const auditRecorded = await recordBillingAuditLog(supabase, {
    schoolId,
    actorId: params.actorId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    action:
      change.scope === 'month'
        ? 'fee.month_override_created'
        : change.scope === 'special'
          ? 'fee.special_fee_changed'
          : 'fee.class_fee_changed',
    entityType: 'student',
    entityId: studentId,
    reason: change.reason,
    metadata: {
      studentId,
      scope: change.scope,
      periods: intendedPeriods,
      effectiveFromPeriod: change.effectiveFromPeriod || null,
      effectiveToPeriod: change.effectiveToPeriod ?? null,
      className: change.className || params.className,
      section: change.section ?? params.section,
      previousFees,
      newMonthlyFeePaise: change.monthlyFeePaise,
      historyIds,
      affectedStudentIds,
      refreshedInvoiceIds,
      changedAt: new Date().toISOString(),
    },
  });

  await notifyStudentFeeChanged(supabase, {
    schoolId,
    studentId,
    studentName: params.studentName,
    scope: change.scope,
    periods: intendedPeriods,
    effectiveFromPeriod: change.effectiveFromPeriod,
    monthlyFeePaise: change.monthlyFeePaise,
    actorId: params.actorId,
    actorName: params.actorName,
  }).catch(() => {});

  return {
    applied: true,
    migrationPending: false,
    historyIds,
    affectedStudentIds,
    affectedPeriods: intendedPeriods,
    previousFees,
    refreshedInvoiceIds,
    auditRecorded,
    synced: syncResult.synced,
    syncFailed: syncResult.failed,
  };
}

export async function listAllSchoolIds(supabase: SupabaseClient): Promise<string[]> {
  const defaultSchool = (process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').trim();
  const ids = new Set<string>([defaultSchool]);

  const [enrollRes, settingsRes] = await Promise.all([
    supabase.from('student_fee_enrollments').select('school_id'),
    supabase.from('billing_settings').select('school_id'),
  ]);

  for (const row of enrollRes.data || []) {
    if (row.school_id) ids.add(String(row.school_id));
  }
  for (const row of settingsRes.data || []) {
    if (row.school_id) ids.add(String(row.school_id));
  }

  return Array.from(ids);
}
