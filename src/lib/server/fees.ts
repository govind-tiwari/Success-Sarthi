import 'server-only';
import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isOwnerRole, isSuperAdminRole, normalizeRole } from '@/lib/auth/permissions';
import {
  computeMonthlyFeeLedger,
  computeStudentFinancialSummary,
  currentPeriodAsiaKolkata,
  isValidCalendarDate,
  paiseToRupees,
  resolveApplicableFeePaise,
  rupeesToPaise,
  todayAsiaKolkata,
} from '@/lib/fees/engine';
import { buildFeeLedgerDto, type FeeLedgerDto } from '@/lib/fees/dto';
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
  return isValidCalendarDate(dateStr);
}
export class FeeDataError extends Error {}
export function assertNoDbError(error: { message?: string } | null | undefined, label: string): void {
  if (error) throw new FeeDataError(`${label}: ${error.message || 'database error'}`);
}
/** Paginated fetch: never silently truncates at PostgREST default limit. */
export async function fetchAllRows<T>(label: string, makeQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message?: string; code?: string } | null }>): Promise<T[]> {
  const out: T[] = []; const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await makeQuery(from, from + page - 1);
    assertNoDbError(error, label);
    const rows = data || []; out.push(...rows);
    if (rows.length < page) return out;
    if (out.length > 200000) throw new FeeDataError(`${label}: result exceeds safety cap; narrow the query.`);
  }
}

export function todayDateIso(nowMs = Date.now()): string { return todayAsiaKolkata(nowMs); }
export function currentBillingPeriodIso(nowMs = Date.now()): string { return currentPeriodAsiaKolkata(nowMs); }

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
    invoiceKind: (['monthly','opening_balance','adjustment','legacy'].includes(String(row.invoice_kind)) ? String(row.invoice_kind) : (String(row.notes||'').includes('[OPENING_BALANCE]') ? 'opening_balance' : String(row.notes||'').includes('[ADJUSTMENT]') ? 'adjustment' : 'monthly')) as FeeInvoice['invoiceKind'],
    originalBaseAmountPaise: row.original_base_amount_paise == null ? Math.max(0, asInt(row.base_amount_paise,0)) : Math.max(0, asInt(row.original_base_amount_paise,0)),
    classNameAtPeriod: row.class_name_at_period ? String(row.class_name_at_period) : String(row.class_name || ''),
    sectionAtPeriod: row.section_at_period ? String(row.section_at_period) : '',
    notes: String(row.notes || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

const VALID_PAYMENT_MODES = new Set(['upi', 'bank_transfer', 'cash', 'cheque', 'card', 'online']);

export function mapFeePaymentSubmission(row: Record<string, unknown>): FeePaymentSubmission {
  const statusRaw = String(row.status || 'pending_verification');
  const status: FeePaymentSubmissionStatus =
    (['verified','rejected','reversed','refunded','partially_refunded','partially_reversed'].includes(statusRaw) ? statusRaw : 'pending_verification') as FeePaymentSubmissionStatus;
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
    requestedAllocations: Array.isArray(row.requested_allocations) ? (row.requested_allocations as Array<Record<string,unknown>>).map((a)=>({period:String(a.period??a.billingPeriod??''),amountPaise:Math.max(0,asInt(a.amountPaise??a.allocatedPaise,0))})).filter((a)=>a.period&&a.amountPaise>0) : [],
    unallocatedPaise: Math.max(0, asInt(row.unallocated_paise,0)),
    refundedPaise: Math.max(0, asInt(row.refunded_paise,0)),
    reversedPaise: Math.max(0, asInt(row.reversed_paise,0)),
    source: (['portal','counter','advance_apply','legacy'].includes(String(row.source)) ? String(row.source) : 'portal') as FeePaymentSubmission['source'],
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
    paymentDate: row.payment_date ? String(row.payment_date).slice(0, 10) : null,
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
    allocationKind: (['payment','advance_applied','reversal','refund'].includes(String(row.allocation_kind)) ? String(row.allocation_kind) : 'payment') as FeePaymentAllocation['allocationKind'],
    reversalOfAllocationId: row.reversal_of_allocation_id ? String(row.reversal_of_allocation_id) : null,
    studentId: row.student_id ? String(row.student_id) : undefined,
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
  'payment_reversal',
  'refund',
  'opening_balance',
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
    billingPeriod: row.billing_period ? String(row.billing_period) : null,
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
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
    allocations: Array.isArray(row.allocations) ? (row.allocations as Array<Record<string,unknown>>).map((a)=>({period:String(a.period??a.billingPeriod??''),amountPaise:Math.max(0,asInt(a.amountPaise??a.allocatedPaise,0))})) : [],
    unallocatedPaise: Math.max(0, asInt(row.unallocated_paise, asInt(row.advance_credit_paise,0))),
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
  const load = async (table: string, extra?: (q: any) => any) => {
    try {
      return await fetchAllRows<Record<string, unknown>>(table, (from, to) => {
        let q: any = supabase.from(table).select('*').eq('school_id', schoolId);
        if (extra) q = extra(q);
        return q.range(from, to);
      });
    } catch (e) {
      if (isMissingTableError(e as { code?: string; message?: string })) return null;
      // fetchAllRows wraps message; detect missing table in text
      if (/does not exist|schema cache|Could not find the table/i.test(String((e as Error).message))) return null;
      throw e;
    }
  };
  const [classRows, specialRows, overrideRows] = await Promise.all([
    load('class_fee_history'),
    load('student_special_fee_history', (q) => q.eq('student_id', studentId)),
    load('student_month_fee_overrides', (q) => q.eq('student_id', studentId)),
  ]);
  return {
    classFeeHistory: (classRows || []).map(mapClassFeeHistory),
    specialFeeHistory: (specialRows || []).map(mapStudentSpecialFeeHistory),
    monthOverrides: (overrideRows || []).map(mapStudentMonthFeeOverride),
    migrationPending: classRows === null || specialRows === null || overrideRows === null,
  };
}

/** Current class fee (paise) from ERP classes, for current/future fallback only. */
export async function getCurrentClassFeePaise(
  supabase: SupabaseClient, schoolId: string, className: string, section: string
): Promise<number | null> {
  if (!className.trim()) return null;
  const data = await fetchAllRows<{ data: unknown }>('classes', (from, to) =>
    supabase.from('erp_records').select('data').eq('school_id', schoolId).eq('collection', 'classes').range(from, to) as any);
  const wantedClass = className.trim().toLowerCase();
  const wantedSection = section.trim().toLowerCase();
  let blankMatch: number | null = null;
  for (const row of data) {
    const cls = row.data as SchoolClass | undefined;
    if (!cls || typeof cls.monthlyFee !== 'number' || !Number.isFinite(cls.monthlyFee)) continue;
    if ((cls.name || '').trim().toLowerCase() !== wantedClass) continue;
    const clsSection = (cls.section || '').trim().toLowerCase();
    if (clsSection && wantedSection && clsSection === wantedSection) return rupeesToPaise(Math.max(0, cls.monthlyFee));
    if (!clsSection && blankMatch === null) blankMatch = rupeesToPaise(Math.max(0, cls.monthlyFee));
  }
  return blankMatch;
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

  assertNoDbError(error, 'billing_settings');
  if (!data) return defaultBillingSettings(schoolId);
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

  assertNoDbError(error, 'student record');
  if (!data?.data || typeof data.data !== 'object') return null;
  return data.data as StudentRecord;
}

export async function getStudentMapFromErp(supabase: SupabaseClient, schoolId: string): Promise<Map<string, StudentRecord>> {
  const map = new Map<string, StudentRecord>();
  const data = await fetchAllRows<{ id: string; data: unknown }>('students', (from, to) =>
    supabase.from('erp_records').select('id, data').eq('school_id', schoolId).eq('collection', 'students').range(from, to) as any);
  for (const row of data) if (row.data && row.id) map.set(String(row.id), row.data as StudentRecord);
  return map;
}

export async function getStudentRedeemedOfferIds(supabase: SupabaseClient, schoolId: string, studentId: string): Promise<string[]> {
  const data = await fetchAllRows<{ offer_id: string }>('fee_offer_redemptions', (from, to) =>
    supabase.from('fee_offer_redemptions').select('offer_id').eq('school_id', schoolId).eq('student_id', studentId).range(from, to) as any);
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
  dto: FeeLedgerDto;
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
  const page = (table: string, orderCol: string, asc = true) =>
    fetchAllRows<Record<string, unknown>>(table, (from, to) =>
      supabase.from(table).select('*').eq('school_id', schoolId).eq('student_id', studentId)
        .order(orderCol, { ascending: asc }).range(from, to) as any);
  const [student, enrollmentRes, invoiceRows, submissionRows, ledgerRows, receiptRows, redemptionRows, feeHistory] =
    await Promise.all([
      getStudentRecordFromErp(supabase, schoolId, studentId),
      supabase.from('student_fee_enrollments').select('*').eq('school_id', schoolId).eq('student_id', studentId).maybeSingle(),
      page('fee_invoices', 'billing_period', false),
      page('fee_payment_submissions', 'submitted_at', false),
      page('fee_ledger_entries', 'created_at', true),
      page('fee_receipts', 'issued_at', false),
      fetchAllRows<Record<string, unknown>>('fee_offer_redemptions', (from, to) =>
        supabase.from('fee_offer_redemptions').select('offer_id').eq('school_id', schoolId).eq('student_id', studentId).range(from, to) as any),
      loadFeeHistory(supabase, schoolId, studentId),
    ]);
  assertNoDbError(enrollmentRes.error, 'student_fee_enrollments');
  const invoicesRes = { data: invoiceRows };
  const submissionsRes = { data: submissionRows };
  const ledgerRes = { data: ledgerRows };
  const receiptsRes = { data: receiptRows };
  const redemptionsRes = { data: redemptionRows };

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
  {
    const ids = submissions.map((x) => x.id);
    const byId = new Map<string, FeePaymentAllocation>();
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const rows = await fetchAllRows<Record<string, unknown>>('fee_payment_allocations', (from, to) =>
        supabase.from('fee_payment_allocations').select('*').eq('school_id', schoolId).in('submission_id', chunk).range(from, to) as any);
      for (const row of rows) {
        const alloc = mapFeePaymentAllocation(row);
        if (alloc.schoolId !== schoolId) throw new FeeDataError('Cross-tenant allocation row detected.');
        if (alloc.studentId && alloc.studentId !== studentId) throw new FeeDataError('Allocation student mismatch detected.');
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
    submissions.filter((s) => ['verified','partially_refunded','partially_reversed'].includes(s.status)).map((s) => s.id)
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
      classByPeriod: Object.fromEntries(invoices.filter((i) => i.invoiceKind === 'monthly' || !i.invoiceKind).map((i) => [i.billingPeriod, { className: i.classNameAtPeriod || i.className || className, section: i.sectionAtPeriod || section }])),
      // Signed non-month entries not already represented by a non-month invoice.
      nonMonthAdjustmentPaise: ledgerEntries
        .filter((e) => (e.entryType === 'adjustment' || e.entryType === 'opening_balance') && !e.invoiceId)
        .reduce((sum, e) => sum + (e.direction === 'credit' ? -e.amountPaise : e.amountPaise), 0),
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

  const dto = buildFeeLedgerDto({ currentPeriod, monthlyLedger, summary, allocations, submissions, invoices, receipts, ledgerEntries, reconciliation });
  return {
    dto,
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
  supabase: SupabaseClient, schoolId: string, studentId: string
): Promise<number | null> {
  const snapshot = await getStudentFinancialSnapshot(supabase, schoolId, studentId);
  // Unknown-fee months excluded from total: syncing would fabricate a
  // complete-looking feeDue. Refuse and let caller surface reconciliation.
  if (snapshot.monthlyLedger && snapshot.monthlyLedger.unknownFeePeriods.length > 0) return null;
  if (!snapshot.monthlyLedger) return null;
  const outstandingPaise = snapshot.dto.summary.outstandingPaise;
  const feeDueRupees = paiseToRupees(outstandingPaise);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data: erpRow, error } = await supabase.from('erp_records')
      .select('data, updated_at').eq('school_id', schoolId).eq('collection', 'students').eq('id', studentId).maybeSingle();
    assertNoDbError(error, 'erp student feeDue read');
    if (!erpRow?.data || typeof erpRow.data !== 'object') return null;
    const updatedData = { ...(erpRow.data as Record<string, unknown>), feeDue: feeDueRupees };
    // Compare-and-swap on updated_at so a concurrent edit is never clobbered.
    const { data: updated, error: updErr } = await supabase.from('erp_records')
      .update({ data: updatedData }).eq('school_id', schoolId).eq('collection', 'students').eq('id', studentId)
      .eq('updated_at', erpRow.updated_at).select('id');
    assertNoDbError(updErr, 'erp student feeDue sync');
    if (updated && updated.length > 0) return outstandingPaise;
  }
  throw new FeeDataError('feeDue sync conflicted with a concurrent student update; retry.');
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
    schoolId: string; studentId: string; studentName: string; className: string; section?: string;
    billingPeriod: string; monthlyFeePaise: number; dueDate?: string; dueDayOfMonth?: number;
    notes?: string; actorId?: string;
  }
): Promise<{ invoice: FeeInvoice | null; created: boolean }> {
  if (!isValidBillingPeriod(params.billingPeriod)) throw new Error('Invalid billing period.');
  if (!Number.isInteger(params.monthlyFeePaise) || params.monthlyFeePaise < 0) throw new Error('monthlyFeePaise must be non-negative integer paise.');
  const dueDate = params.dueDate && isValidIsoDate(params.dueDate) ? params.dueDate : `${params.billingPeriod}-01`;
  const { data, error } = await supabase.rpc('materialise_monthly_invoice_v2', {
    p_school_id: params.schoolId, p_student_id: params.studentId, p_student_name: params.studentName,
    p_class_name: params.className, p_section: params.section || '', p_period: params.billingPeriod,
    p_fee_paise: params.monthlyFeePaise, p_due_date: dueDate, p_actor_id: params.actorId || 'system',
  });
  if (error) throw new FeeDataError(`materialise invoice ${params.billingPeriod}: ${error.message} (migration 0018 required)`);
  const result = data as { invoiceId: string; created: boolean };
  const { data: row, error: readErr } = await supabase.from('fee_invoices').select('*')
    .eq('school_id', params.schoolId).eq('id', result.invoiceId).maybeSingle();
  assertNoDbError(readErr, 'materialised invoice read');
  return { invoice: row ? mapFeeInvoice(row as Record<string, unknown>) : null, created: Boolean(result.created) };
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
    snapshot.submissions.filter((sub) => ['verified','partially_refunded','partially_reversed'].includes(sub.status)).map((sub) => sub.id)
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
      .reduce((sum, a) => sum + (a.allocationKind === 'reversal' || a.allocationKind === 'refund' ? -a.allocatedPaise : a.allocatedPaise), 0);
    const payable = Math.max(
      0,
      resolved.feePaise - (futureInvoice?.discountPaise || 0) + (futureInvoice?.lateFeePaise || 0)
    );
    result[period] = Math.max(
      0,
      payable - Math.max(0, allocated)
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
  idempotencyKey?: string;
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
    schoolId: string; studentId: string; studentName: string; className: string; section: string;
    change: FeeChangeRequest; actorId: string; actorName: string; actorRole: string;
  }
): Promise<FeeChangeResult> {
  const { schoolId, studentId, change } = params;
  if (!Number.isInteger(change.monthlyFeePaise) || change.monthlyFeePaise < 0) throw new Error('monthlyFeePaise must be non-negative integer paise.');
  if (!change.reason?.trim()) throw new Error('Reason is required for a fee change.');
  const currentPeriod = currentBillingPeriodIso();
  const intendedPeriods = change.scope === 'month'
    ? Array.from(new Set(change.periods || [])).sort()
    : [change.effectiveFromPeriod || currentPeriod];
  if (change.scope === 'month' && (intendedPeriods.length === 0 || intendedPeriods.length > 60 || intendedPeriods.some((x) => !isValidBillingPeriod(x)))) {
    throw new Error('feeChange.periods must list 1-60 intended YYYY-MM months.');
  }
  if (change.scope !== 'month') {
    if (!isValidBillingPeriod(intendedPeriods[0])) throw new Error('effectiveFromPeriod must be YYYY-MM.');
    if (change.effectiveToPeriod && (!isValidBillingPeriod(change.effectiveToPeriod) || change.effectiveToPeriod < intendedPeriods[0])) {
      throw new Error('effectiveToPeriod must be YYYY-MM on/after effectiveFromPeriod.');
    }
  }
  const before = await getStudentFinancialSnapshot(supabase, schoolId, studentId);
  const previousFees = intendedPeriods.map((period) => {
    const row = before.monthlyLedger?.rows.find((r) => r.period === period);
    if (row) return { period, feePaise: row.feePaise, source: row.feeSource };
    const resolved = resolveApplicableFeePaise({
      studentId, className: params.className, section: params.section,
      classFeeHistory: before.feeHistory.classFeeHistory, specialFeeHistory: before.feeHistory.specialFeeHistory,
      monthOverrides: before.feeHistory.monthOverrides, currentFeePaise: before.enrollment?.monthlyFeePaise ?? null,
      period, currentPeriod,
    });
    return { period, feePaise: resolved.feePaise, source: resolved.source };
  });
  // Atomic in DB (history + invoice cache refresh + audit + idempotency).
  const { data, error } = await supabase.rpc('apply_fee_change_v2', {
    p_school_id: schoolId, p_student_id: studentId, p_scope: change.scope,
    p_monthly_fee_paise: change.monthlyFeePaise,
    p_periods: change.scope === 'month' ? intendedPeriods : null,
    p_effective_from: change.scope === 'month' ? null : intendedPeriods[0],
    p_effective_to: change.effectiveToPeriod ?? null,
    p_class_name: change.className || params.className, p_section: change.section ?? params.section ?? '',
    p_reason: change.reason, p_actor_id: params.actorId, p_actor_name: params.actorName, p_actor_role: params.actorRole,
    p_idempotency_key: change.idempotencyKey || null,
  });
  if (error) {
    const missing = /apply_fee_change_v2|does not exist|schema cache|Could not find/i.test(error.message || '');
    return { applied: false, migrationPending: missing, historyIds: [], affectedStudentIds: [],
      affectedPeriods: intendedPeriods, previousFees, refreshedInvoiceIds: [], auditRecorded: false, synced: 0, syncFailed: 0 };
  }
  const result = data as { historyIds?: string[]; affectedStudentIds?: string[] };
  const affectedStudentIds = result.affectedStudentIds?.length ? result.affectedStudentIds : [studentId];
  const syncResult = await syncLegacyFeeDueForStudents(supabase, schoolId, affectedStudentIds);
  await notifyStudentFeeChanged(supabase, {
    schoolId, studentId, studentName: params.studentName, scope: change.scope, periods: intendedPeriods,
    effectiveFromPeriod: change.effectiveFromPeriod, monthlyFeePaise: change.monthlyFeePaise,
    actorId: params.actorId, actorName: params.actorName,
  }).catch(() => {});
  return { applied: true, migrationPending: false, historyIds: result.historyIds || [], affectedStudentIds,
    affectedPeriods: intendedPeriods, previousFees, refreshedInvoiceIds: [], auditRecorded: true,
    synced: syncResult.synced, syncFailed: syncResult.failed };
}

export async function listAllSchoolIds(supabase: SupabaseClient): Promise<string[]> {
  const ids = new Set<string>([(process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').trim()]);
  for (const table of ['student_fee_enrollments', 'billing_settings']) {
    const rows = await fetchAllRows<{ school_id: string }>(table, (from, to) =>
      supabase.from(table).select('school_id').range(from, to) as any);
    for (const r of rows) if (r.school_id) ids.add(String(r.school_id));
  }
  return Array.from(ids);
}
