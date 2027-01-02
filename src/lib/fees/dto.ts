import { planExactMonthAllocations } from './engine';
import type {
  FeeAllocationInput, FeeInvoice, FeeLedgerEntry, FeePaymentAllocation,
  FeePaymentSubmission, FeeReceipt, FeeReconciliationIssue, MonthlyFeeLedger,
  StudentFinancialSummary,
} from '../../types/erp';

/**
 * Central fee DTO — the ONLY shape web portals, admin, reports and the
 * Android app render. All money integer paise. Rows/allocations/
 * reconciliation/advance come from the authoritative server ledger;
 * clients never recompute dues from invoices or legacy feeDue.
 */
export interface FeeLedgerDto {
  version: 2;
  currency: 'INR';
  currentPeriod: string;
  monthlyLedger: MonthlyFeeLedger | null;
  summary: StudentFinancialSummary;
  allocations: FeePaymentAllocation[];
  submissions: FeePaymentSubmission[];
  invoices: FeeInvoice[];
  receipts: FeeReceipt[];
  ledgerEntries: FeeLedgerEntry[];
  reconciliation: FeeReconciliationIssue[];
  advance: { unallocatedPaise: number; sources: Array<{ submissionId: string; amountPaise: number; receiptId?: string | null }> };
  totalsIncomplete: boolean;
}

export function buildFeeLedgerDto(input: {
  currentPeriod: string;
  monthlyLedger: MonthlyFeeLedger | null;
  summary: StudentFinancialSummary;
  allocations?: FeePaymentAllocation[];
  submissions?: FeePaymentSubmission[];
  invoices?: FeeInvoice[];
  receipts?: FeeReceipt[];
  ledgerEntries?: FeeLedgerEntry[];
  reconciliation?: FeeReconciliationIssue[];
}): FeeLedgerDto {
  const submissions = input.submissions || [];
  const allocations = input.allocations || [];
  const allocatedBySub = new Map<string, number>();
  for (const a of allocations) {
    const signed = a.allocationKind === 'reversal' || a.allocationKind === 'refund' ? -a.allocatedPaise : a.allocatedPaise;
    allocatedBySub.set(a.submissionId, (allocatedBySub.get(a.submissionId) || 0) + signed);
  }
  const sources: FeeLedgerDto['advance']['sources'] = [];
  for (const sub of submissions) {
    if (sub.status !== 'verified' && sub.status !== 'partially_refunded') continue;
    const verified = sub.verifiedAmountPaise ?? sub.submittedAmountPaise;
    const unallocated = Math.max(0, verified - (allocatedBySub.get(sub.id) || 0) - (sub.refundedPaise || 0) - (sub.reversedPaise || 0));
    if (unallocated > 0) sources.push({ submissionId: sub.id, amountPaise: unallocated, receiptId: (input.receipts || []).find((r) => r.submissionId === sub.id)?.id || null });
  }
  const unallocatedPaise = sources.reduce((s, x) => s + x.amountPaise, 0);
  return {
    version: 2, currency: 'INR', currentPeriod: input.currentPeriod,
    monthlyLedger: input.monthlyLedger,
    summary: { ...input.summary, unallocatedAdvancePaise: unallocatedPaise, advanceBalancePaise: unallocatedPaise, totalsIncomplete: Boolean(input.monthlyLedger?.unknownFeePeriods.length) },
    allocations, submissions, invoices: input.invoices || [], receipts: input.receipts || [],
    ledgerEntries: input.ledgerEntries || [], reconciliation: input.reconciliation || input.monthlyLedger?.reconciliation || [],
    advance: { unallocatedPaise, sources },
    totalsIncomplete: Boolean(input.monthlyLedger?.unknownFeePeriods.length),
  };
}

/** Parse explicit per-month allocations from any client (web/APK/counter). */
export function parseAllocationInputs(raw: unknown): FeeAllocationInput[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 60) return null;
  const out: FeeAllocationInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const r = item as Record<string, unknown>;
    const period = String(r.period ?? r.billingPeriod ?? '').trim();
    const amountPaise = r.amountPaise ?? r.allocatedPaise;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return null;
    if (typeof amountPaise !== 'number' || !Number.isInteger(amountPaise) || amountPaise <= 0) return null;
    out.push({ period, amountPaise });
  }
  // Merge duplicates via engine (throws on overflow vs a huge payment cap here).
  return planExactMonthAllocations({ paymentPaise: Number.MAX_SAFE_INTEGER, allocations: out }).allocations;
}

export function validateAllocationsAgainstLedger(
  allocations: FeeAllocationInput[],
  ledger: MonthlyFeeLedger | null,
  opts: { allowFuture?: boolean; currentPeriod: string; startPeriod?: string | null; outstandingByPeriod?: Record<string, number | null> },
): string | null {
  for (const a of allocations) {
    if (opts.startPeriod && a.period < opts.startPeriod) return `Allocation month ${a.period} is before joining/start month ${opts.startPeriod}.`;
    if (!opts.allowFuture && a.period > opts.currentPeriod) return `Allocation month ${a.period} is in the future; explicit advance allocation is required for future months.`;
    const row = ledger?.rows.find((r) => r.period === a.period);
    const outstanding = row ? row.outstandingPaise : opts.outstandingByPeriod?.[a.period];
    if (outstanding === null) return `Historical fee for ${a.period} is unknown; admin reconciliation is required before allocating to that month.`;
    if (outstanding !== undefined && a.amountPaise > outstanding) {
      return `Allocation for ${a.period} exceeds that month's outstanding; excess must stay unallocated/advance, not over-allocate a month.`;
    }
  }
  return null;
}

/** Report rows derived only from DTO (portal/month included, never invoice-only). */
export function feeReportRows(dto: FeeLedgerDto, student: { id: string; name: string; className?: string }) {
  return (dto.monthlyLedger?.rows || []).map((row) => ({
    studentId: student.id, studentName: student.name, className: student.className || '',
    period: row.period, dueDate: row.dueDate, feePaise: row.feePaise, feeSource: row.feeSource,
    discountPaise: row.discountPaise, lateFeePaise: row.lateFeePaise, payablePaise: row.payablePaise,
    allocatedPaise: row.allocatedPaise, outstandingPaise: row.outstandingPaise, status: row.status,
    unallocatedAdvancePaise: dto.advance.unallocatedPaise,
    nonMonthOutstandingPaise: dto.monthlyLedger?.nonMonthOutstandingPaise || 0,
    reconciliationCodes: dto.reconciliation.filter((i) => !i.period || i.period === row.period).map((i) => i.code),
  }));
}
