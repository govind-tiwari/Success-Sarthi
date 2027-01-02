import type {
  ClassFeeHistoryEntry,
  FeeAmountSource,
  FeeInvoice,
  FeeInvoiceStatus,
  FeeLedgerEntry,
  FeeOffer,
  FeePaymentSubmission,
  FeeQuote,
  FeeQuoteLineItem,
  FeeReconciliationIssue,
  MonthlyFeeLedger,
  MonthlyFeeLedgerRow,
  StudentFeeEnrollment,
  StudentFinancialSummary,
  StudentMonthFeeOverride,
  StudentSpecialFeeHistoryEntry,
} from '../../types/erp';

const PERIOD_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const ISO_DATE_PREFIX_REGEX = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])/;

function assertIntegerPaise(value: number, label: string): number {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer amount in paise.`);
  }
  return value;
}

function assertValidPeriod(period: string, label = 'billingPeriod'): string {
  const trimmed = (period || '').trim();
  if (!PERIOD_REGEX.test(trimmed)) {
    throw new Error(`${label} must be in YYYY-MM format (received "${period}").`);
  }
  return trimmed;
}

function extractDateOnly(isoDate: string): string {
  const trimmed = (isoDate || '').trim();
  const match = ISO_DATE_PREFIX_REGEX.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid ISO date "${isoDate}". Expected YYYY-MM-DD or ISO-8601 string.`);
  }
  const y = Number(match[1]); const m = Number(match[2]); const d = Number(match[3]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new Error(`Invalid calendar date "${isoDate}".`);
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/** Current YYYY-MM in Asia/Kolkata regardless of server timezone. */
export function currentPeriodAsiaKolkata(nowMs = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).formatToParts(new Date(nowMs));
  const y = parts.find((x) => x.type === 'year')?.value;
  const m = parts.find((x) => x.type === 'month')?.value;
  return `${y}-${m}`;
}
export function todayAsiaKolkata(nowMs = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(nowMs));
}
export function isValidCalendarDate(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  try { return extractDateOnly(v) === v.trim(); } catch { return false; }
}

function formatIndianInteger(absWholeRupees: number): string {
  const raw = String(absWholeRupees);
  if (raw.length <= 3) return raw;
  const lastThree = raw.slice(-3);
  const leading = raw.slice(0, -3);
  const grouped = leading.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${grouped},${lastThree}`;
}

/**
 * Converts a non-negative finite rupee value to integer paise.
 */
export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees) || rupees < 0) {
    throw new Error('Rupee amount must be a non-negative finite number.');
  }
  return Math.round(rupees * 100);
}

/**
 * Converts integer paise to rupees for display or legacy field sync ONLY.
 * Never use the returned number for financial arithmetic.
 */
export function paiseToRupees(paise: number): number {
  if (!Number.isFinite(paise) || !Number.isInteger(paise)) {
    throw new Error('Paise amount must be a finite integer.');
  }
  return paise / 100;
}

/**
 * Formats integer paise as Indian Rupees (e.g. `₹2,000` or `₹2,000.50`) using pure integer math.
 */
export function formatPaiseInr(paise: number): string {
  if (!Number.isFinite(paise) || !Number.isInteger(paise)) {
    throw new Error('Paise amount must be a finite integer.');
  }
  const negative = paise < 0;
  const absPaise = Math.abs(paise);
  const whole = Math.trunc(absPaise / 100);
  const remainder = absPaise % 100;
  const prefix = negative ? '-₹' : '₹';
  const groupedWhole = formatIndianInteger(whole);
  if (remainder === 0) {
    return `${prefix}${groupedWhole}`;
  }
  return `${prefix}${groupedWhole}.${String(remainder).padStart(2, '0')}`;
}

/**
 * Extracts `YYYY-MM` period key from an ISO date or timestamp string.
 */
export function periodFromDate(isoDate: string): string {
  const dateOnly = extractDateOnly(isoDate);
  return dateOnly.slice(0, 7);
}

/**
 * Steps a `YYYY-MM` billing period backward by one calendar month.
 */
export function previousPeriod(period: string): string {
  const valid = assertValidPeriod(period);
  const year = Number(valid.slice(0, 4));
  const month = Number(valid.slice(5, 7));
  if (month === 1) {
    return `${year - 1}-12`;
  }
  return `${year}-${String(month - 1).padStart(2, '0')}`;
}

/**
 * Advances a `YYYY-MM` billing period by one calendar month.
 */
export function nextPeriod(period: string): string {
  const valid = assertValidPeriod(period);
  const year = Number(valid.slice(0, 4));
  const month = Number(valid.slice(5, 7));
  if (month === 12) {
    return `${year + 1}-01`;
  }
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

/**
 * Returns an inclusive ordered list of `YYYY-MM` periods from `startPeriod` to `endPeriod`.
 * Returns `[]` if `startPeriod > endPeriod`.
 */
export function listPeriodsBetween(startPeriod: string, endPeriod: string): string[] {
  const start = assertValidPeriod(startPeriod, 'startPeriod');
  const end = assertValidPeriod(endPeriod, 'endPeriod');
  if (start > end) return [];
  const months = (Number(end.slice(0,4))-Number(start.slice(0,4)))*12 + Number(end.slice(5,7))-Number(start.slice(5,7)) + 1;
  if (months > 240) throw new Error('Period range exceeds 240 months; refusing unbounded ledger generation.');

  const result: string[] = [];
  let cursor = start;
  while (cursor <= end) {
    result.push(cursor);
    cursor = nextPeriod(cursor);
  }
  return result;
}

/**
 * Full-month billing rule: regardless of whether a student enrolls on the 1st, 15th, or 31st,
 * their initial billed period is the FULL calendar month of enrollment (never prorated).
 */
export function computeEnrollmentInitialPeriod(enrollmentDateIso: string): string {
  return periodFromDate(enrollmentDateIso);
}

export interface OfferEligibilityContext {
  todayIso: string;
  selectedPeriods: string[];
  studentId?: string;
  className?: string;
  alreadyRedeemedOfferIds?: string[] | Set<string>;
  publicOnly?: boolean;
}

export interface OfferEligibilityResult {
  eligible: boolean;
  reason: string | null;
}

/**
 * Validates whether a fee offer is eligible for the given student, class, periods, and date.
 */
export function isOfferEligible(
  offer: FeeOffer,
  context: OfferEligibilityContext
): OfferEligibilityResult {
  if (!offer.isActive) {
    return { eligible: false, reason: 'Offer is inactive.' };
  }

  if (context.publicOnly && !offer.isPublic) {
    return { eligible: false, reason: 'Offer is not publicly available.' };
  }

  const today = extractDateOnly(context.todayIso);
  if (offer.startDate) {
    const start = extractDateOnly(offer.startDate);
    if (today < start) {
      return { eligible: false, reason: `Offer is not active until ${start}.` };
    }
  }
  if (offer.expiryDate) {
    const expiry = extractDateOnly(offer.expiryDate);
    if (today > expiry) {
      return { eligible: false, reason: `Offer expired on ${expiry}.` };
    }
  }

  if (offer.maxRedemptions !== null && offer.maxRedemptions !== undefined) {
    if (offer.redemptionsCount >= offer.maxRedemptions) {
      return { eligible: false, reason: 'Offer redemption limit has been reached.' };
    }
  }

  if (context.alreadyRedeemedOfferIds) {
    const redeemedSet =
      context.alreadyRedeemedOfferIds instanceof Set
        ? context.alreadyRedeemedOfferIds
        : new Set(context.alreadyRedeemedOfferIds);
    if (redeemedSet.has(offer.id)) {
      return { eligible: false, reason: 'Offer has already been redeemed by this student.' };
    }
  }

  const normalizedClass = (context.className || '').trim().toLowerCase();
  const normalizedStudent = (context.studentId || '').trim();

  if (offer.scope === 'class') {
    const allowedClasses = (offer.targetClassNames || []).map((c) => c.trim().toLowerCase()).filter(Boolean);
    if (!normalizedClass || !allowedClasses.includes(normalizedClass)) {
      return { eligible: false, reason: 'Offer does not apply to this class.' };
    }
  } else if (offer.scope === 'student') {
    const allowedStudents = (offer.targetStudentIds || []).map((id) => id.trim()).filter(Boolean);
    if (!normalizedStudent || !allowedStudents.includes(normalizedStudent)) {
      return { eligible: false, reason: 'Offer does not apply to this student.' };
    }
  }

  const selectedPeriods = context.selectedPeriods || [];
  if (selectedPeriods.length === 0) {
    return { eligible: false, reason: 'At least one billing period must be selected.' };
  }

  if (offer.applicablePeriods && offer.applicablePeriods.length > 0) {
    const allowedPeriods = new Set(offer.applicablePeriods.map((p) => p.trim()));
    const allAllowed = selectedPeriods.every((p) => allowedPeriods.has(p.trim()));
    if (!allAllowed) {
      return { eligible: false, reason: 'One or more selected periods are not eligible for this offer.' };
    }
  }

  const minMonths = Math.max(0, Math.trunc(offer.minMonths || 0));
  if (selectedPeriods.length < minMonths) {
    return {
      eligible: false,
      reason: `Offer requires at least ${minMonths} month(s) to be selected.`,
    };
  }

  if (offer.offerType === 'bundle') {
    const bundleMonths = Math.trunc(offer.bundleMonths || 0);
    if (bundleMonths <= 0) {
      return { eligible: false, reason: 'Bundle offer is misconfigured.' };
    }
    if (selectedPeriods.length < bundleMonths) {
      return {
        eligible: false,
        reason: `Bundle offer requires a multiple of ${bundleMonths} month(s).`,
      };
    }
  }

  return { eligible: true, reason: null };
}

export interface CalculateFeeQuoteInput {
  monthlyFeePaise: number;
  selectedPeriods: string[];
  /**
   * Authoritative month outstanding from computeMonthlyFeeLedger, keyed by
   * period. `null` means the historical fee is unknown: quoting must fail
   * rather than price that month at today's fee.
   */
  outstandingByPeriod?: Record<string, number | null>;
  existingDueByPeriod?: Record<string, number>;
  offer?: FeeOffer | null;
  todayIso: string;
  studentId?: string;
  className?: string;
  alreadyRedeemedOfferIds?: string[] | Set<string>;
  publicOnly?: boolean;
}

/**
 * Calculates an exact integer-paise fee quote for selected billing periods and an optional offer.
 */
export function calculateFeeQuote(input: CalculateFeeQuoteInput): FeeQuote {
  const monthlyFeePaise = assertIntegerPaise(input.monthlyFeePaise, 'monthlyFeePaise');
  const uniqueSortedPeriods = Array.from(
    new Set((input.selectedPeriods || []).map((p) => assertValidPeriod(p)))
  ).sort();

  const lineItems: FeeQuoteLineItem[] = [];
  let basePaise = 0;

  for (const period of uniqueSortedPeriods) {
    const hasLedgerDue =
      input.outstandingByPeriod !== undefined &&
      Object.prototype.hasOwnProperty.call(input.outstandingByPeriod, period);
    if (hasLedgerDue && input.outstandingByPeriod![period] === null) {
      throw new Error(
        `Historical fee for ${period} is unknown; admin reconciliation is required before quoting that month.`
      );
    }
    const hasExistingDue =
      input.existingDueByPeriod !== undefined &&
      Object.prototype.hasOwnProperty.call(input.existingDueByPeriod, period);
    const rawAmount = hasLedgerDue
      ? input.outstandingByPeriod![period]!
      : hasExistingDue
        ? input.existingDueByPeriod![period]
        : monthlyFeePaise;
    const amountPaise = assertIntegerPaise(rawAmount, `due[${period}]`);
    lineItems.push({
      period,
      label: hasLedgerDue || hasExistingDue ? `Due for ${period}` : `Monthly Fee (${period})`,
      amountPaise,
    });
    basePaise += amountPaise;
  }

  if (uniqueSortedPeriods.length === 0 || !input.offer) {
    return {
      basePaise,
      discountPaise: 0,
      payablePaise: basePaise,
      lineItems,
      appliedOffer: null,
      rejectionReason: null,
    };
  }

  const eligibility = isOfferEligible(input.offer, {
    todayIso: input.todayIso,
    selectedPeriods: uniqueSortedPeriods,
    studentId: input.studentId,
    className: input.className,
    alreadyRedeemedOfferIds: input.alreadyRedeemedOfferIds,
    publicOnly: input.publicOnly,
  });

  if (!eligibility.eligible) {
    return {
      basePaise,
      discountPaise: 0,
      payablePaise: basePaise,
      lineItems,
      appliedOffer: null,
      rejectionReason: eligibility.reason,
    };
  }

  const offer = input.offer;
  let discountPaise = 0;

  if (offer.offerType === 'fixed') {
    const rawFixed = assertIntegerPaise(offer.discountPaise || 0, 'offer.discountPaise');
    discountPaise = Math.min(basePaise, rawFixed);
  } else if (offer.offerType === 'percentage') {
    const bps = Math.max(0, Math.min(10000, Math.trunc(offer.discountBps || 0)));
    discountPaise = Math.min(basePaise, Math.floor((basePaise * bps) / 10000));
  } else if (offer.offerType === 'bundle') {
    const bundleMonths = Math.trunc(offer.bundleMonths || 0);
    const bundleTotalPaise = assertIntegerPaise(offer.bundleTotalPaise || 0, 'offer.bundleTotalPaise');
    const bundleCount = Math.floor(uniqueSortedPeriods.length / bundleMonths);
    const bundledMonthCount = bundleCount * bundleMonths;
    let bundledBasePaise = 0;
    for (let i = 0; i < bundledMonthCount; i += 1) {
      bundledBasePaise += lineItems[i].amountPaise;
    }
    const targetBundledTotal = bundleCount * bundleTotalPaise;
    discountPaise = Math.max(0, Math.min(basePaise, bundledBasePaise - targetBundledTotal));
  } else if (offer.offerType === 'advance') {
    const bps = Math.max(0, Math.min(10000, Math.trunc(offer.discountBps || 0)));
    if (bps > 0) {
      discountPaise = Math.min(basePaise, Math.floor((basePaise * bps) / 10000));
    } else {
      const rawFixed = assertIntegerPaise(offer.discountPaise || 0, 'offer.discountPaise');
      discountPaise = Math.min(basePaise, rawFixed);
    }
  }

  const payablePaise = Math.max(0, basePaise - discountPaise);

  return {
    basePaise,
    discountPaise,
    payablePaise,
    lineItems,
    appliedOffer: {
      id: offer.id,
      code: offer.code,
      title: offer.title,
      offerType: offer.offerType,
      scope: offer.scope,
    },
    rejectionReason: null,
  };
}

export interface AllocatableInvoice {
  id: string;
  billingPeriod: string;
  amountDuePaise: number;
  amountPaidPaise: number;
  status: FeeInvoiceStatus;
}

export interface PlannedAllocation {
  invoiceId: string;
  billingPeriod: string;
  allocatedPaise: number;
}

export interface AllocateVerifiedPaymentResult {
  allocations: PlannedAllocation[];
  updatedInvoices: AllocatableInvoice[];
  advanceCreditPaise: number;
}

/**
 * Allocates a verified integer-paise payment chronologically across the
 * invoices the caller explicitly selected. Callers must pass only the
 * month(s) the payment was allocated to; this must never be used to clear
 * an unselected month. How one payment is split across several selected
 * months (and any leftover advance) is undecided — see
 * planExactMonthAllocations for the exact-month contract.
 */
export function allocateVerifiedPayment(input: {
  verifiedAmountPaise: number;
  invoices: AllocatableInvoice[];
}): AllocateVerifiedPaymentResult {
  if (!input.invoices || input.invoices.length === 0) throw new Error('Explicit month allocation is required; empty selection never allocates to all unpaid months.');
  let remaining = assertIntegerPaise(input.verifiedAmountPaise, 'verifiedAmountPaise');

  const sorted = [...input.invoices].sort((a, b) => {
    const pCmp = a.billingPeriod.localeCompare(b.billingPeriod);
    if (pCmp !== 0) return pCmp;
    return a.id.localeCompare(b.id);
  });

  const allocations: PlannedAllocation[] = [];
  const updatedInvoices: AllocatableInvoice[] = [];

  for (const inv of sorted) {
    const due = assertIntegerPaise(inv.amountDuePaise, `invoice[${inv.id}].amountDuePaise`);
    const alreadyPaid = assertIntegerPaise(inv.amountPaidPaise, `invoice[${inv.id}].amountPaidPaise`);

    if (inv.status === 'void' || remaining <= 0 || alreadyPaid >= due) {
      updatedInvoices.push({ ...inv });
      continue;
    }

    const needed = due - alreadyPaid;
    const allocatedPaise = Math.min(remaining, needed);
    const newPaid = alreadyPaid + allocatedPaise;
    remaining -= allocatedPaise;

    const newStatus: FeeInvoiceStatus =
      newPaid >= due ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid';

    allocations.push({
      invoiceId: inv.id,
      billingPeriod: inv.billingPeriod,
      allocatedPaise,
    });

    updatedInvoices.push({
      ...inv,
      amountPaidPaise: newPaid,
      status: newStatus,
    });
  }

  return {
    allocations,
    updatedInvoices,
    advanceCreditPaise: remaining,
  };
}

/**
 * Computes a student's financial summary. When `monthlyLedger` is given
 * (the authoritative month-wise calculation) outstanding comes from it —
 * including months with no invoice — never from invoices alone. The
 * invoice-only path remains only for legacy callers without a ledger.
 */
export function computeStudentFinancialSummary(input: {
  invoices: Pick<FeeInvoice, 'amountDuePaise' | 'amountPaidPaise' | 'status'>[];
  submissions: Pick<FeePaymentSubmission, 'status' | 'submittedAmountPaise' | 'verifiedAmountPaise'>[];
  ledgerEntries: Pick<FeeLedgerEntry, 'entryType' | 'amountPaise'>[];
  monthlyLedger?: MonthlyFeeLedger | null;
  monthlyFeePaise?: number;
  openingBalancePaise?: number;
}): StudentFinancialSummary {
  let totalGeneratedPaise = 0;
  let outstandingPaise = 0;

  for (const inv of input.invoices || []) {
    if (inv.status === 'void') continue;
    const due = Math.max(0, Math.trunc(inv.amountDuePaise || 0));
    const paid = Math.max(0, Math.trunc(inv.amountPaidPaise || 0));
    totalGeneratedPaise += due;
    if (due > paid) {
      outstandingPaise += due - paid;
    }
  }

  let totalVerifiedPaise = 0;
  let pendingVerificationPaise = 0;

  for (const sub of input.submissions || []) {
    if (sub.status === 'verified' || sub.status === 'partially_refunded') {
      const amount =
        sub.verifiedAmountPaise !== null && sub.verifiedAmountPaise !== undefined
          ? sub.verifiedAmountPaise
          : sub.submittedAmountPaise;
      totalVerifiedPaise += Math.max(0, Math.trunc(amount || 0));
    } else if (sub.status === 'pending_verification') {
      pendingVerificationPaise += Math.max(0, Math.trunc(sub.submittedAmountPaise || 0));
    }
  }

  let advanceCreditTotal = 0;
  let advanceAppliedTotal = 0;
  let refundedTotal = 0;
  let reversedTotal = 0;

  for (const entry of input.ledgerEntries || []) {
    const amount = Math.max(0, Math.trunc(entry.amountPaise || 0));
    if (entry.entryType === 'advance_credit') {
      advanceCreditTotal += amount;
    } else if (entry.entryType === 'advance_applied') {
      advanceAppliedTotal += amount;
    } else if (entry.entryType === 'refund') {
      refundedTotal += amount;
    } else if (entry.entryType === 'payment_reversal') {
      reversedTotal += amount;
    }
  }

  const ledger = input.monthlyLedger || null;
  return {
    totalGeneratedPaise: ledger
      ? Math.max(totalGeneratedPaise, ledger.totalFeePaise)
      : totalGeneratedPaise,
    totalVerifiedPaise,
    outstandingPaise: ledger ? ledger.totalOutstandingPaise : outstandingPaise,
    pendingVerificationPaise,
    advanceBalancePaise: Math.max(0, advanceCreditTotal - advanceAppliedTotal),
    unallocatedAdvancePaise: Math.max(0, advanceCreditTotal - advanceAppliedTotal),
    refundedPaise: refundedTotal,
    reversedPaise: reversedTotal,
    totalsIncomplete: Boolean(ledger && ledger.unknownFeePeriods.length > 0),
    monthlyDuePaise: ledger ? ledger.monthlyOutstandingPaise : outstandingPaise,
    lumpSumDuePaise: ledger ? ledger.nonMonthOutstandingPaise : 0,
    monthlyFeePaise: input.monthlyFeePaise,
    openingBalancePaise: input.openingBalancePaise,
    unknownFeePeriods: ledger ? ledger.unknownFeePeriods : [],
    overAllocatedPaise: ledger ? ledger.overAllocatedPaise : 0,
  };
}

export interface PlannedMonthlyInvoice {
  schoolId: string;
  studentId: string;
  billingPeriod: string;
  baseAmountPaise: number;
  amountDuePaise: number;
  key: string;
}

/**
 * Generates an idempotent catch-up plan for monthly invoices across enrollments up to `targetPeriod`.
 * Skips inactive/withdrawn enrollments, periods prior to `startPeriod`, and existing invoice keys.
 */
export function planMonthlyBillingCatchup(input: {
  enrollments: StudentFeeEnrollment[];
  existingInvoiceKeys: Set<string> | string[];
  targetPeriod: string;
  /**
   * When any fee history is supplied, each period is priced at the fee
   * applicable then and historical periods with unknown fee are skipped
   * (flagged via the ledger) instead of priced at today's enrollment fee.
   */
  currentPeriod?: string;
  classFeeHistory?: ClassFeeHistoryEntry[];
  specialFeeHistory?: StudentSpecialFeeHistoryEntry[];
  monthOverrides?: StudentMonthFeeOverride[];
}): PlannedMonthlyInvoice[] {
  const target = assertValidPeriod(input.targetPeriod, 'targetPeriod');
  const existingSet =
    input.existingInvoiceKeys instanceof Set
      ? input.existingInvoiceKeys
      : new Set(input.existingInvoiceKeys);

  const planned: PlannedMonthlyInvoice[] = [];

  const strictHistory =
    input.classFeeHistory !== undefined ||
    input.specialFeeHistory !== undefined ||
    input.monthOverrides !== undefined;
  const currentPeriod = input.currentPeriod
    ? assertValidPeriod(input.currentPeriod, 'currentPeriod')
    : target;

  for (const enrollment of input.enrollments || []) {
    if (!enrollment.isActive || enrollment.status !== 'active') continue;
    const enrollmentFeePaise = Math.max(0, Math.trunc(enrollment.monthlyFeePaise || 0));
    if (!strictHistory && enrollmentFeePaise <= 0) continue;

    const startPeriod = enrollment.startPeriod
      ? assertValidPeriod(enrollment.startPeriod, 'enrollment.startPeriod')
      : computeEnrollmentInitialPeriod(enrollment.enrollmentDate);

    const effectiveEnd =
      enrollment.endPeriod && enrollment.endPeriod < target
        ? assertValidPeriod(enrollment.endPeriod, 'enrollment.endPeriod')
        : target;

    if (startPeriod > effectiveEnd) continue;

    const periods = listPeriodsBetween(startPeriod, effectiveEnd);
    for (const billingPeriod of periods) {
      const key = `${enrollment.schoolId}:${enrollment.studentId}:${billingPeriod}`;
      if (existingSet.has(key)) continue;
      const feePaise = strictHistory
        ? resolveApplicableFeePaise({
            studentId: enrollment.studentId,
            className: enrollment.className,
            section: enrollment.section,
            classFeeHistory: input.classFeeHistory,
            specialFeeHistory: input.specialFeeHistory,
            monthOverrides: input.monthOverrides,
            currentFeePaise: enrollmentFeePaise,
            period: billingPeriod,
            currentPeriod,
          }).feePaise
        : enrollmentFeePaise;
      if (feePaise === null || feePaise <= 0) continue;
      planned.push({
        schoolId: enrollment.schoolId,
        studentId: enrollment.studentId,
        billingPeriod,
        baseAmountPaise: feePaise,
        amountDuePaise: feePaise,
        key,
      });
    }
  }

  return planned;
}

// =============================================================================
// Month-wise fee ledger (Part C) — the ONE authoritative due calculation.
//
// Confirmed rules encoded here (and nowhere else):
// - Every month from the joining/start month through the current month
//   (inclusive) is charged; the joining month is charged in full even when
//   the student joins on the last day. No proration.
// - Later months are due on the 1st; the joining month is due on the
//   joining date.
// - A month with no payment is due in full; a partial payment leaves
//   exactly fee - allocated for that month; multiple partials in the same
//   month sum (deduped by allocation id, never double counted).
// - A payment clears only its allocated month. Over-allocation to one
//   month never reduces another month; it is reported separately.
// - A special student fee overrides the class fee; an explicit month
//   override overrides both (admin historical/current/future change for
//   exactly the intended month(s)).
// - Historical months use the fee applicable then (effective-dated history
//   or that month's invoice base amount), never today's fee. A historical
//   month with neither history nor an invoice is flagged `unknown_fee`
//   for reconciliation instead of being silently priced at today's fee.
// - Opening/adjustment/legacy lump sums are kept as a separate non-month
//   balance: included in the total owed, never allocated to a month.
// All money is integer paise. Web, APK, student portal, dashboard and
// reports must render this result (via the server snapshot / legacy
// feeDue sync), never recompute dues themselves.
// =============================================================================

export interface FeeHistoryInput {
  studentId?: string;
  className?: string;
  section?: string;
  classFeeHistory?: ClassFeeHistoryEntry[];
  specialFeeHistory?: StudentSpecialFeeHistoryEntry[];
  monthOverrides?: StudentMonthFeeOverride[];
  /** Fee applicable to the current/future month only (enrollment or class). */
  currentFeePaise?: number | null;
  currentFeeSource?: 'enrollment_current' | 'class_current';
}

function normalizeKey(value: string | undefined | null): string {
  return (value || '').trim().toLowerCase();
}

function pickEffectiveHistory<T extends {
  monthlyFeePaise: number;
  effectiveFromPeriod: string;
  effectiveToPeriod?: string | null;
  createdAt: string;
  id: string;
}>(entries: T[], period: string): T | null {
  const covering = entries.filter(
    (e) =>
      PERIOD_REGEX.test(e.effectiveFromPeriod || '') &&
      e.effectiveFromPeriod <= period &&
      (!e.effectiveToPeriod || e.effectiveToPeriod >= period)
  );
  if (covering.length === 0) return null;
  // Latest effective-from wins (a Feb correction does not override an
  // already-scheduled Jun change for Jun onward); ties go to the newest row.
  covering.sort((a, b) => {
    if (a.effectiveFromPeriod !== b.effectiveFromPeriod) {
      return b.effectiveFromPeriod.localeCompare(a.effectiveFromPeriod);
    }
    if (a.createdAt !== b.createdAt) return b.createdAt.localeCompare(a.createdAt);
    return b.id.localeCompare(a.id);
  });
  return covering[0];
}

export interface ResolvedApplicableFee {
  feePaise: number | null;
  source: FeeAmountSource;
}

/**
 * Resolves the fee applicable to exactly one period.
 * Priority: month override > special fee history > class fee history >
 * that month's invoice base amount > current fee (current/future only).
 */
export function resolveApplicableFeePaise(
  input: FeeHistoryInput & {
    period: string;
    currentPeriod: string;
    invoiceBasePaise?: number | null;
  }
): ResolvedApplicableFee {
  const period = assertValidPeriod(input.period, 'period');
  const currentPeriod = assertValidPeriod(input.currentPeriod, 'currentPeriod');

  const overrides = (input.monthOverrides || []).filter(
    (o) =>
      o.billingPeriod === period &&
      (!input.studentId || !o.studentId || o.studentId === input.studentId)
  );
  if (overrides.length > 0) {
    overrides.sort((a, b) =>
      a.createdAt !== b.createdAt
        ? b.createdAt.localeCompare(a.createdAt)
        : b.id.localeCompare(a.id)
    );
    return {
      feePaise: assertIntegerPaise(overrides[0].monthlyFeePaise, 'monthOverride.monthlyFeePaise'),
      source: 'month_override',
    };
  }

  const special = pickEffectiveHistory(
    (input.specialFeeHistory || []).filter(
      (e) => !input.studentId || !e.studentId || e.studentId === input.studentId
    ),
    period
  );
  if (special) {
    return {
      feePaise: assertIntegerPaise(special.monthlyFeePaise, 'specialFee.monthlyFeePaise'),
      source: 'special_fee',
    };
  }

  const className = normalizeKey(input.className);
  const section = normalizeKey(input.section);
  // Empty class never matches every class history row (TS/SQL parity).
  // Section-specific rows beat class-wide (blank-section) rows.
  const classCandidates = !className ? [] : (input.classFeeHistory || []).filter((e) => {
      if (normalizeKey(e.className) !== className) return false;
      const entrySection = normalizeKey(e.section);
      return entrySection === '' || entrySection === section;
    });
  const specific = classCandidates.filter((e) => normalizeKey(e.section) !== '');
  const classEntry = pickEffectiveHistory(specific.length ? specific : classCandidates, period);
  if (classEntry) {
    return {
      feePaise: assertIntegerPaise(classEntry.monthlyFeePaise, 'classFee.monthlyFeePaise'),
      source: 'class_fee',
    };
  }

  if (input.invoiceBasePaise !== null && input.invoiceBasePaise !== undefined) {
    return {
      feePaise: assertIntegerPaise(input.invoiceBasePaise, 'invoice.baseAmountPaise'),
      source: 'invoice_base',
    };
  }

  const expiredSpecial = (input.specialFeeHistory || []).some(
    (e) => (!input.studentId || !e.studentId || e.studentId === input.studentId) &&
      e.effectiveToPeriod && e.effectiveToPeriod < period && e.effectiveFromPeriod <= period
  );
  if (
    period >= currentPeriod &&
    input.currentFeePaise !== null &&
    input.currentFeePaise !== undefined &&
    // An expired special fee must not keep pricing via the stale enrollment
    // current fee; class_current fallback remains allowed.
    !(expiredSpecial && (input.currentFeeSource || 'enrollment_current') === 'enrollment_current')
  ) {
    return {
      feePaise: assertIntegerPaise(input.currentFeePaise, 'currentFeePaise'),
      source: input.currentFeeSource || 'enrollment_current',
    };
  }

  return { feePaise: null, source: 'unknown' };
}

export interface MonthlyFeeLedgerInput extends FeeHistoryInput {
  joiningDate?: string;
  /** Explicit start (pending-from) month; defaults to the joining month. */
  startPeriod?: string;
  currentPeriod: string;
  /** Accrual stop month for paused/withdrawn/inactive enrollments. */
  endPeriod?: string | null;
  invoices?: Array<
    Pick<
      FeeInvoice,
      | 'id'
      | 'billingPeriod'
      | 'baseAmountPaise'
      | 'discountPaise'
      | 'lateFeePaise'
      | 'amountDuePaise'
      | 'amountPaidPaise'
      | 'status'
      | 'notes'
      | 'createdAt'
    > & { invoiceKind?: string }
  >;
  /** Verified allocations only; each clears exactly its billingPeriod. */
  allocations?: Array<{
    id: string;
    submissionId?: string;
    billingPeriod: string;
    allocatedPaise: number;
    allocationKind?: string;
  }>;
  /** Signed non-month adjustment net (debit +, credit -) not already in invoices. */
  nonMonthAdjustmentPaise?: number;
  submissions?: Array<
    Pick<
      FeePaymentSubmission,
      'id' | 'status' | 'selectedPeriods' | 'referenceUtr' | 'verifiedAmountPaise' | 'submittedAmountPaise'
    >
  >;
  /**
   * Legacy lump-sum due (paise) to carry as non-month balance. Callers must
   * pass this only when it is not already represented by invoices (e.g. a
   * student with a hand-entered feeDue and no enrollment/invoices), or it
   * would double count.
   */
  legacyNonMonthPaise?: number;
  /** Class/section actually applicable per period (promotions/transfers). */
  classByPeriod?: Record<string, { className: string; section?: string }>;
  openingBalancePaise?: number;
}

function isNonMonthInvoice(inv: { notes?: string; invoiceKind?: string }): boolean {
  if (inv.invoiceKind && inv.invoiceKind !== 'monthly') return true;
  const text = inv.notes || '';
  return text.includes('[ADJUSTMENT]') || text.includes('[OPENING_BALANCE]');
}

export function computeMonthlyFeeLedger(input: MonthlyFeeLedgerInput): MonthlyFeeLedger {
  const currentPeriod = assertValidPeriod(input.currentPeriod, 'currentPeriod');
  const joiningDate = input.joiningDate ? extractDateOnly(input.joiningDate) : undefined;
  const startPeriod = input.startPeriod
    ? assertValidPeriod(input.startPeriod, 'startPeriod')
    : joiningDate
      ? joiningDate.slice(0, 7)
      : currentPeriod;
  const endPeriod = input.endPeriod ? assertValidPeriod(input.endPeriod, 'endPeriod') : null;
  const lastPeriod = endPeriod && endPeriod < currentPeriod ? endPeriod : currentPeriod;
  const periods = listPeriodsBetween(startPeriod, lastPeriod);
  if (startPeriod > currentPeriod) {
    // Future joining: no month is due yet; never fabricate current row.
  }
  const periodSet = new Set(periods);
  const reconciliation: FeeReconciliationIssue[] = [];

  if (startPeriod > currentPeriod) reconciliation.push({ code: 'future_start_period', period: startPeriod, detail: 'Joining/start month is in the future; no month is due yet.' });
  if (joiningDate && startPeriod !== joiningDate.slice(0, 7)) {
    reconciliation.push({
      code: 'start_period_differs_from_joining_month',
      period: startPeriod,
      detail:
        'Start/pending-from month differs from the joining month; the recorded start month was used. Confirm which month governs for old students.',
    });
  }

  // Invoices grouped by period; adjustment/opening invoices are non-month.
  const invoicesByPeriod = new Map<string, NonNullable<MonthlyFeeLedgerInput['invoices']>>();
  let nonMonthOutstandingPaise = Math.max(0, Math.trunc(input.legacyNonMonthPaise || 0));
  if (nonMonthOutstandingPaise > 0) {
    reconciliation.push({
      code: 'legacy_lump_sum_without_month',
      detail:
        'Legacy lump-sum feeDue has no month allocation; carried as non-month balance pending admin mapping.',
      amountPaise: nonMonthOutstandingPaise,
    });
  }
  let hasOpeningInvoice = false;
  for (const inv of input.invoices || []) {
    if (inv.status === 'void') continue;
    if (!PERIOD_REGEX.test(inv.billingPeriod || '')) {
      reconciliation.push({
        code: 'invoice_invalid_period',
        detail: `Invoice ${inv.id} has invalid billing period "${inv.billingPeriod}"; excluded from month rows.`,
      });
      continue;
    }
    const nonMonth = isNonMonthInvoice(inv);
    if ((inv.notes || '').includes('[OPENING_BALANCE]')) hasOpeningInvoice = true;
    if (nonMonth || !periodSet.has(inv.billingPeriod)) {
      const outstanding = Math.max(
        0,
        Math.trunc(inv.amountDuePaise || 0) - Math.trunc(inv.amountPaidPaise || 0)
      );
      if (!nonMonth && inv.billingPeriod > currentPeriod) {
        reconciliation.push({
          code: 'future_invoice_not_yet_due',
          period: inv.billingPeriod,
          detail: 'Invoice exists for a future month; not counted as due yet.',
          amountPaise: outstanding,
        });
        continue;
      }
      nonMonthOutstandingPaise += outstanding;
      reconciliation.push({
        code: nonMonth ? 'non_month_invoice' : 'invoice_outside_ledger_range',
        period: inv.billingPeriod,
        detail: nonMonth
          ? 'Opening/adjustment invoice has no month allocation; carried as non-month balance.'
          : 'Invoice period is outside joining..current (or after the accrual end); carried as non-month balance pending review.',
        amountPaise: outstanding,
      });
      continue;
    }
    const list = invoicesByPeriod.get(inv.billingPeriod) || [];
    list.push(inv);
    invoicesByPeriod.set(inv.billingPeriod, list);
  }
  if ((input.openingBalancePaise || 0) > 0 && !hasOpeningInvoice) {
    reconciliation.push({
      code: 'opening_balance_without_month_allocation',
      detail:
        'Opening balance is recorded without a month allocation or opening invoice; not added to month dues (undecided).',
      amountPaise: Math.trunc(input.openingBalancePaise || 0),
    });
  }

  // Verified allocations, deduped by id, exact month only.
  const allocatedByPeriod = new Map<string, number>();
  const allocationRowsByPeriod = new Map<string, Array<{id:string;submissionId?:string;amountPaise:number;kind?:string}>>();
  const seenAllocationIds = new Set<string>();
  for (const alloc of input.allocations || []) {
    const amount = assertIntegerPaise(alloc.allocatedPaise, 'allocation.allocatedPaise');
    const dedupeKey = alloc.id
      ? `id:${alloc.id}`
      : `composite:${alloc.submissionId || ''}:${alloc.billingPeriod}:${amount}`;
    if (seenAllocationIds.has(dedupeKey)) {
      reconciliation.push({
        code: 'duplicate_allocation_ignored',
        period: alloc.billingPeriod,
        detail: `Duplicate allocation ${alloc.id || dedupeKey} counted once only.`,
        amountPaise: amount,
      });
      continue;
    }
    seenAllocationIds.add(dedupeKey);
    if (!periodSet.has(alloc.billingPeriod)) {
      reconciliation.push({
        code: 'allocation_outside_ledger_range',
        period: alloc.billingPeriod,
        detail:
          'Verified allocation targets a month outside joining..current; it does not clear any month in range.',
        amountPaise: amount,
      });
      continue;
    }
    const signed = alloc.allocationKind === 'reversal' || alloc.allocationKind === 'refund' ? -amount : amount;
    allocatedByPeriod.set(alloc.billingPeriod, (allocatedByPeriod.get(alloc.billingPeriod) || 0) + signed);
    const rowsFor = allocationRowsByPeriod.get(alloc.billingPeriod) || [];
    rowsFor.push({ id: alloc.id, submissionId: alloc.submissionId, amountPaise: signed, kind: alloc.allocationKind || 'payment' });
    allocationRowsByPeriod.set(alloc.billingPeriod, rowsFor);
  }

  // Submission-level ambiguity flags (never invent a month for these).
  const allocationSubmissionIds = new Set(
    (input.allocations || []).map((a) => a.submissionId).filter(Boolean)
  );
  const utrCounts = new Map<string, number>();
  for (const sub of input.submissions || []) {
    if (sub.status !== 'verified') continue;
    const utr = (sub.referenceUtr || '').trim().toUpperCase();
    if (utr) utrCounts.set(utr, (utrCounts.get(utr) || 0) + 1);
    if (!sub.selectedPeriods || sub.selectedPeriods.length === 0) {
      reconciliation.push({
        code: 'verified_payment_without_month',
        detail: `Verified submission ${sub.id} has no selected month; not allocated to any month.`,
        amountPaise: Math.trunc(sub.verifiedAmountPaise ?? sub.submittedAmountPaise ?? 0),
      });
    } else if (!allocationSubmissionIds.has(sub.id)) {
      reconciliation.push({
        code: 'verified_payment_without_allocation',
        detail: `Verified submission ${sub.id} has selected month(s) but no allocation rows; month dues were not reduced by it.`,
        amountPaise: Math.trunc(sub.verifiedAmountPaise ?? sub.submittedAmountPaise ?? 0),
      });
    }
  }
  for (const [utr, count] of utrCounts) {
    if (count > 1) {
      reconciliation.push({
        code: 'duplicate_verified_utr',
        detail: `UTR ${utr} appears on ${count} verified submissions; possible duplicate payment, review before relying on totals.`,
      });
    }
  }

  const rows: MonthlyFeeLedgerRow[] = [];
  let monthlyOutstandingPaise = 0;
  let totalFeePaise = 0;
  let totalAllocatedPaise = 0;
  let overAllocatedPaise = 0;
  const unknownFeePeriods: string[] = [];

  for (const period of periods) {
    const flags: string[] = [];
    const periodInvoices = (invoicesByPeriod.get(period) || []).sort((a, b) =>
      (a.createdAt || '').localeCompare(b.createdAt || '')
    );
    if (periodInvoices.length > 1) {
      flags.push('duplicate_invoice_for_period');
      reconciliation.push({
        code: 'duplicate_invoice_for_period',
        period,
        detail: `${periodInvoices.length} invoices exist for this month; the earliest base amount was used.`,
      });
    }
    const invoice = periodInvoices[0] || null;
    const discountPaise = invoice ? Math.max(0, Math.trunc(invoice.discountPaise || 0)) : 0;
    const lateFeePaise = invoice ? Math.max(0, Math.trunc(invoice.lateFeePaise || 0)) : 0;
    const invoicePaidPaise = invoice ? Math.max(0, Math.trunc(invoice.amountPaidPaise || 0)) : 0;
    const allocationPaise = allocatedByPeriod.get(period) || 0;
    const allocatedPaise = Math.max(0, allocationPaise); // invoice paid cache alone never invents a month allocation
    if (invoicePaidPaise > allocationPaise) {
      flags.push('invoice_paid_without_allocation');
      reconciliation.push({
        code: 'invoice_paid_without_allocation',
        period,
        detail:
          'Invoice paid cache exceeds verified allocations for this month; cache was NOT counted as allocated. Admin must create explicit allocation/reconciliation.',
        amountPaise: invoicePaidPaise - allocationPaise,
      });
    } else if (allocationPaise > invoicePaidPaise && invoice) {
      flags.push('allocation_exceeds_invoice_paid_cache');
      reconciliation.push({
        code: 'allocation_exceeds_invoice_paid_cache',
        period,
        detail: 'Verified allocations exceed the invoice paid cache for this month.',
        amountPaise: allocationPaise - invoicePaidPaise,
      });
    }

    const periodClass = input.classByPeriod?.[period];
    const resolved = resolveApplicableFeePaise({
      ...input,
      className: periodClass?.className ?? input.className,
      section: periodClass?.section ?? input.section,
      period,
      currentPeriod,
      invoiceBasePaise: invoice ? Math.max(0, Math.trunc(invoice.baseAmountPaise || 0)) : null,
    });
    if (
      invoice &&
      resolved.feePaise !== null &&
      resolved.source !== 'invoice_base' &&
      resolved.feePaise !== Math.trunc(invoice.baseAmountPaise || 0)
    ) {
      flags.push('invoice_base_differs_from_applicable_fee');
    }
    if (discountPaise > 0) flags.push('discount_applied');
    if (lateFeePaise > 0) flags.push('late_fee_applied');

    const dueDate =
      joiningDate && period === joiningDate.slice(0, 7) && period === startPeriod
        ? joiningDate
        : `${period}-01`;

    if (resolved.feePaise === null) {
      unknownFeePeriods.push(period);
      flags.push('unknown_historical_fee');
      reconciliation.push({
        code: 'unknown_historical_fee',
        period,
        detail:
          'No fee history and no invoice for this month; historical fee is unknown and was not priced at the current fee.',
        amountPaise: allocatedPaise,
      });
      rows.push({
        period,
        dueDate,
        feePaise: null,
        feeSource: 'unknown',
        discountPaise,
        lateFeePaise,
        payablePaise: null,
        allocatedPaise,
        allocationPaise,
        allocations: allocationRowsByPeriod.get(period) || [],
        invoicePaidPaise,
        outstandingPaise: null,
        overAllocatedPaise: 0,
        status: 'unknown_fee',
        invoiceId: invoice?.id || null,
        flags,
      });
      totalAllocatedPaise += allocatedPaise;
      continue;
    }

    const payablePaise = Math.max(0, resolved.feePaise - discountPaise + lateFeePaise);
    const outstandingPaise = Math.max(0, payablePaise - allocatedPaise);
    const rowOverAllocated = Math.max(0, allocatedPaise - payablePaise);
    if (rowOverAllocated > 0) flags.push('over_allocated_for_month');
    monthlyOutstandingPaise += outstandingPaise;
    totalFeePaise += resolved.feePaise;
    totalAllocatedPaise += allocatedPaise;
    overAllocatedPaise += rowOverAllocated;
    rows.push({
      period,
      dueDate,
      feePaise: resolved.feePaise,
      feeSource: resolved.source,
      discountPaise,
      lateFeePaise,
      payablePaise,
      allocatedPaise,
      allocationPaise,
      allocations: allocationRowsByPeriod.get(period) || [],
      invoicePaidPaise,
      outstandingPaise,
      overAllocatedPaise: rowOverAllocated,
      status:
        allocatedPaise >= payablePaise ? 'paid' : allocatedPaise > 0 ? 'partial' : 'unpaid',
      invoiceId: invoice?.id || null,
      flags,
    });
  }

  const signedNonMonth = nonMonthOutstandingPaise + Math.trunc(input.nonMonthAdjustmentPaise || 0);
  const nonMonthCreditPaise = Math.max(0, -signedNonMonth);
  const effectiveNonMonth = Math.max(0, signedNonMonth);
  if (nonMonthCreditPaise > 0) reconciliation.push({ code: 'non_month_credit_balance', detail: 'Credit adjustment exceeds non-month dues; excess is an identifiable credit, not applied to months automatically.', amountPaise: nonMonthCreditPaise });
  return {
    startPeriod,
    currentPeriod,
    endPeriod,
    rows,
    monthlyOutstandingPaise,
    nonMonthOutstandingPaise: effectiveNonMonth,
    nonMonthCreditPaise,
    totalOutstandingPaise: monthlyOutstandingPaise + effectiveNonMonth,
    totalFeePaise,
    totalAllocatedPaise,
    overAllocatedPaise,
    unknownFeePeriods,
    reconciliation,
  };
}

/**
 * Plans an exact-month allocation of one payment. Amounts must be stated
 * per month by the caller; any remainder stays unallocated (advance /
 * multi-month split is undecided) and is never auto-applied to another
 * month.
 */
export function planExactMonthAllocations(input: {
  paymentPaise: number;
  allocations: Array<{ period: string; amountPaise: number }>;
}): {
  allocations: Array<{ period: string; amountPaise: number }>;
  unallocatedPaise: number;
} {
  const paymentPaise = assertIntegerPaise(input.paymentPaise, 'paymentPaise');
  if (!input.allocations || input.allocations.length === 0) throw new Error('Explicit per-month allocation amounts are required.');
  if (input.allocations.length > 60) throw new Error('Too many allocation months (max 60).');
  const byPeriod = new Map<string, number>();
  let total = 0;
  for (const alloc of input.allocations || []) {
    const period = assertValidPeriod(alloc.period, 'allocation.period');
    const amount = assertIntegerPaise(alloc.amountPaise, 'allocation.amountPaise');
    if (amount <= 0) throw new Error('Allocation amount must be positive for each selected month.');
    byPeriod.set(period, (byPeriod.get(period) || 0) + amount);
    total += amount;
  }
  if (total > paymentPaise) {
    throw new Error('Exact-month allocations exceed the payment amount.');
  }
  return {
    allocations: Array.from(byPeriod.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, amountPaise]) => ({ period, amountPaise })),
    unallocatedPaise: paymentPaise - total,
  };
}

// =============================================================================
// Sections 6–9 Pure Helpers (zero Node deps)
// =============================================================================

export const SMS_UNCONFIGURED_ERROR =
  'SMS gateway provider is not configured (MSG91/Twilio/Fast2SMS/AWS SNS).';

const PHONE_ALLOWED_CHARS_RE = /^\+?[\d\s\-()]+$/;

function phoneDedupeKey(cleaned: string): string {
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

/**
 * Validates a guardian/contact phone number (10–15 digits, optional leading +,
 * spaces/hyphens/parentheses allowed; no letters or arbitrary symbols).
 */
export function isValidPhoneNumber(phone: string): boolean {
  if (typeof phone !== 'string') return false;
  const trimmed = phone.trim();
  if (!trimmed || !PHONE_ALLOWED_CHARS_RE.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

/**
 * Filters valid phone numbers, normalizes formatting (preserves leading +),
 * and deduplicates Indian (+91 / leading 0) and exact duplicates while keeping order.
 */
export function normalizeAndDedupePhones(phones: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of phones || []) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!isValidPhoneNumber(trimmed)) continue;
    const hasPlus = trimmed.startsWith('+');
    const digits = trimmed.replace(/\D/g, '');
    const normalized = hasPlus ? `+${digits}` : digits;
    const key = phoneDedupeKey(normalized);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
  }
  return result;
}

export interface NormalizedAcademicTable {
  tableColumns: string[];
  tableRows: string[][];
}

/**
 * Normalizes spreadsheet-style timetable / exam timetable data.
 * Drops columns that are completely blank (header and every row cell),
 * pads short rows to header length, truncates overflow cells, and drops blank rows.
 */
export function normalizeAcademicTable(
  columns?: string[],
  rows?: string[][]
): NormalizedAcademicTable {
  const rawCols = Array.isArray(columns) ? columns.map((c) => String(c ?? '').trim()) : [];
  const rawRows = Array.isArray(rows)
    ? rows.map((r) => (Array.isArray(r) ? r.map((cell) => String(cell ?? '').trim()) : []))
    : [];

  const maxRowLen = rawRows.reduce((max, r) => Math.max(max, r.length), 0);
  const colCount = Math.max(rawCols.length, maxRowLen);
  if (colCount === 0) {
    return { tableColumns: [], tableRows: [] };
  }

  const keepIndices: number[] = [];
  for (let i = 0; i < colCount; i += 1) {
    const header = rawCols[i] ?? '';
    const hasAnyCell = rawRows.some((r) => Boolean(r[i]));
    if (header || hasAnyCell) {
      keepIndices.push(i);
    }
  }

  if (keepIndices.length === 0) {
    return { tableColumns: [], tableRows: [] };
  }

  const tableColumns = keepIndices.map((idx) => rawCols[idx] ?? `Column ${idx + 1}`);
  const tableRows: string[][] = [];
  for (const r of rawRows) {
    const normalizedRow = keepIndices.map((idx) => r[idx] ?? '');
    if (normalizedRow.some((cell) => cell.length > 0)) {
      tableRows.push(normalizedRow);
    }
  }

  return { tableColumns, tableRows };
}

/**
 * Returns the default homework due date (`+1 day` after `fromIso` or IST today)
 * formatted as `YYYY-MM-DD`. Handles month/leap-year/year rollovers cleanly.
 */
export function defaultHomeworkDueDate(fromIso?: string): string {
  let baseDateOnly: string;
  if (fromIso && fromIso.trim()) {
    baseDateOnly = extractDateOnly(fromIso);
  } else {
    const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const y = ist.getUTCFullYear();
    const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
    const d = String(ist.getUTCDate()).padStart(2, '0');
    baseDateOnly = `${y}-${m}-${d}`;
  }

  const year = Number(baseDateOnly.slice(0, 4));
  const month = Number(baseDateOnly.slice(5, 7));
  const day = Number(baseDateOnly.slice(8, 10));
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const ny = next.getUTCFullYear();
  const nm = String(next.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(next.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

/**
 * Returns true if a homework item has a valid YYYY-MM-DD dueDate strictly before todayIso.
 * Past-due homework is NEVER auto-hidden or auto-deleted — this only flags it for display.
 */
export function isHomeworkPastDue(
  item: { kind?: string; dueDate?: string },
  todayIso?: string
): boolean {
  if (item.kind !== 'homework' || !item.dueDate) return false;
  let dueDateOnly: string;
  let todayDateOnly: string;
  try {
    dueDateOnly = extractDateOnly(item.dueDate);
    if (todayIso && todayIso.trim()) {
      todayDateOnly = extractDateOnly(todayIso);
    } else {
      const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
      todayDateOnly = `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${String(ist.getUTCDate()).padStart(2, '0')}`;
    }
  } catch {
    return false;
  }
  return dueDateOnly < todayDateOnly;
}

/**
 * Computes net opening balance and lump-sum adjustment total in signed integer paise
 * from immutable `fee_ledger_entries` rows (`entryType === 'adjustment'`).
 * Debit increases balance owed (+); credit decreases balance owed (-).
 */
export function computeOpeningAndAdjustmentBalancePaise(
  ledgerEntries: Pick<FeeLedgerEntry, 'entryType' | 'direction' | 'amountPaise'>[]
): number {
  let netPaise = 0;
  for (const entry of ledgerEntries || []) {
    if (entry.entryType !== 'adjustment') continue;
    const amount = Math.max(0, Math.trunc(entry.amountPaise || 0));
    netPaise += entry.direction === 'credit' ? -amount : amount;
  }
  return netPaise;
}

export interface SkippedSmsOutboxRecord {
  channel: 'sms';
  event_type: string;
  recipient: string;
  subject: string;
  status: 'skipped_unconfigured';
  attempts: number;
  last_error: string;
  payload: Record<string, unknown>;
}

/**
 * Builds an honest `notification_outbox` record for SMS reminders when no SMS gateway
 * provider (MSG91/Twilio/Fast2SMS/AWS SNS) is configured. Never fakes `'sent'`.
 */
export function buildSkippedSmsOutboxRecord(input: {
  recipient: string;
  studentId: string;
  studentName: string;
  message: string;
  periods: string[];
  outstandingPaise: number;
}): SkippedSmsOutboxRecord {
  return {
    channel: 'sms',
    event_type: 'billing.payment_reminder_sms',
    recipient: input.recipient,
    subject: 'Fee Payment Reminder (SMS)',
    status: 'skipped_unconfigured',
    attempts: 0,
    last_error: SMS_UNCONFIGURED_ERROR,
    payload: {
      studentId: input.studentId,
      studentName: input.studentName,
      message: input.message,
      periods: input.periods,
      outstandingPaise: input.outstandingPaise,
      providerConfigured: false,
    },
  };
}
