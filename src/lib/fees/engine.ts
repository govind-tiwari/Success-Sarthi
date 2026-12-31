import type {
  FeeInvoice,
  FeeInvoiceStatus,
  FeeLedgerEntry,
  FeeOffer,
  FeePaymentSubmission,
  FeeQuote,
  FeeQuoteLineItem,
  StudentFeeEnrollment,
  StudentFinancialSummary,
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
  return `${match[1]}-${match[2]}-${match[3]}`;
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
    const hasExistingDue =
      input.existingDueByPeriod !== undefined &&
      Object.prototype.hasOwnProperty.call(input.existingDueByPeriod, period);
    const rawAmount = hasExistingDue ? input.existingDueByPeriod![period] : monthlyFeePaise;
    const amountPaise = assertIntegerPaise(rawAmount, `due[${period}]`);
    lineItems.push({
      period,
      label: hasExistingDue ? `Due for ${period}` : `Monthly Fee (${period})`,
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
 * Allocates a verified integer-paise payment chronologically across selected invoices.
 * Any leftover paise after settling all invoices is returned as `advanceCreditPaise`.
 */
export function allocateVerifiedPayment(input: {
  verifiedAmountPaise: number;
  invoices: AllocatableInvoice[];
}): AllocateVerifiedPaymentResult {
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
 * Computes a student's authoritative integer-paise financial summary from invoices,
 * payment submissions, and immutable ledger entries.
 */
export function computeStudentFinancialSummary(input: {
  invoices: Pick<FeeInvoice, 'amountDuePaise' | 'amountPaidPaise' | 'status'>[];
  submissions: Pick<FeePaymentSubmission, 'status' | 'submittedAmountPaise' | 'verifiedAmountPaise'>[];
  ledgerEntries: Pick<FeeLedgerEntry, 'entryType' | 'amountPaise'>[];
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
    if (sub.status === 'verified') {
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

  for (const entry of input.ledgerEntries || []) {
    const amount = Math.max(0, Math.trunc(entry.amountPaise || 0));
    if (entry.entryType === 'advance_credit') {
      advanceCreditTotal += amount;
    } else if (entry.entryType === 'advance_applied') {
      advanceAppliedTotal += amount;
    }
  }

  return {
    totalGeneratedPaise,
    totalVerifiedPaise,
    outstandingPaise,
    pendingVerificationPaise,
    advanceBalancePaise: Math.max(0, advanceCreditTotal - advanceAppliedTotal),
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
}): PlannedMonthlyInvoice[] {
  const target = assertValidPeriod(input.targetPeriod, 'targetPeriod');
  const existingSet =
    input.existingInvoiceKeys instanceof Set
      ? input.existingInvoiceKeys
      : new Set(input.existingInvoiceKeys);

  const planned: PlannedMonthlyInvoice[] = [];

  for (const enrollment of input.enrollments || []) {
    if (!enrollment.isActive || enrollment.status !== 'active') continue;
    const feePaise = Math.max(0, Math.trunc(enrollment.monthlyFeePaise || 0));
    if (feePaise <= 0) continue;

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
