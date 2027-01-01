import 'server-only';
import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isOwnerRole, isSuperAdminRole, normalizeRole } from '@/lib/auth/permissions';
import {
  computeStudentFinancialSummary,
  paiseToRupees,
} from '@/lib/fees/engine';
import { requireAdmin, requireStaffOrAdmin, type AuthorizedUserContext } from '@/lib/server/auth';
import type {
  BillingAuditLog,
  BillingSettings,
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
    dueDayOfMonth: 10,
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
}

export async function getStudentFinancialSnapshot(
  supabase: SupabaseClient,
  schoolId: string,
  studentId: string
): Promise<StudentFinancialSnapshot> {
  const [
    student,
    enrollmentRes,
    invoicesRes,
    submissionsRes,
    ledgerRes,
    receiptsRes,
    redemptionsRes,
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
  if (submissions.length > 0) {
    const { data: allocData } = await supabase
      .from('fee_payment_allocations')
      .select('*')
      .eq('school_id', schoolId)
      .in(
        'submission_id',
        submissions.map((s) => s.id)
      );
    if (allocData) {
      allocations = allocData.map((r) => mapFeePaymentAllocation(r as Record<string, unknown>));
    }
  }

  const summary = computeStudentFinancialSummary({
    invoices,
    submissions,
    ledgerEntries,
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
  };
}

/**
 * Safely recalculates and syncs legacy `feeDue` (in rupees) on `erp_records` (`collection = 'students'`)
 * from the authoritative `fee_invoices` table. Never throws.
 */
export async function syncLegacyStudentFeeDue(
  supabase: SupabaseClient,
  schoolId: string,
  studentId: string
): Promise<number | null> {
  try {
    const { data: invoiceRows, error: invError } = await supabase
      .from('fee_invoices')
      .select('amount_due_paise, amount_paid_paise, status')
      .eq('school_id', schoolId)
      .eq('student_id', studentId);

    if (invError) return null;

    let outstandingPaise = 0;
    for (const row of invoiceRows || []) {
      if (row.status === 'void') continue;
      const due = Math.max(0, asInt(row.amount_due_paise, 0));
      const paid = Math.max(0, asInt(row.amount_paid_paise, 0));
      if (due > paid) outstandingPaise += due - paid;
    }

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

  const dueDay = Math.min(28, Math.max(1, Math.trunc(params.dueDayOfMonth || 10)));
  const dueDate = `${params.billingPeriod}-${String(dueDay).padStart(2, '0')}`;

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
): Promise<void> {
  try {
    await supabase.from('billing_audit_logs').insert({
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
  } catch {
    // Non-blocking audit log write
  }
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
