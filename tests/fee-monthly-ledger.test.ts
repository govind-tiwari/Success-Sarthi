import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  calculateFeeQuote,
  computeMonthlyFeeLedger,
  computeStudentFinancialSummary,
  planExactMonthAllocations,
  planMonthlyBillingCatchup,
  resolveApplicableFeePaise,
} from '../src/lib/fees/engine';
import type {
  ClassFeeHistoryEntry,
  FeeInvoice,
  StudentFeeEnrollment,
  StudentMonthFeeOverride,
  StudentSpecialFeeHistoryEntry,
} from '../src/types/erp';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = (rupees: number) => rupees * 100;

function classFee(overrides: Partial<ClassFeeHistoryEntry> = {}): ClassFeeHistoryEntry {
  return {
    id: 'cfh_1', schoolId: 'school-1', className: 'Class 10', section: 'A',
    monthlyFeePaise: R(2000), effectiveFromPeriod: '2026-01', effectiveToPeriod: null,
    createdBy: 'admin-1', createdAt: '2026-01-01T00:00:00.000Z', ...overrides,
  };
}
function specialFee(overrides: Partial<StudentSpecialFeeHistoryEntry> = {}): StudentSpecialFeeHistoryEntry {
  return {
    id: 'sfh_1', schoolId: 'school-1', studentId: 'stu_1',
    monthlyFeePaise: R(1500), effectiveFromPeriod: '2026-01', effectiveToPeriod: null,
    createdBy: 'admin-1', createdAt: '2026-01-01T00:00:00.000Z', ...overrides,
  };
}
function override(overrides: Partial<StudentMonthFeeOverride> = {}): StudentMonthFeeOverride {
  return {
    id: 'mfo_1', schoolId: 'school-1', studentId: 'stu_1', billingPeriod: '2026-02',
    monthlyFeePaise: R(1200), createdBy: 'admin-1', reason: 'Admin correction',
    createdAt: '2026-04-01T00:00:00.000Z', ...overrides,
  };
}
function invoice(overrides: Partial<FeeInvoice> = {}): FeeInvoice {
  return {
    id: 'inv_1', schoolId: 'school-1', studentId: 'stu_1', billingPeriod: '2026-01',
    dueDate: '2026-01-01', baseAmountPaise: R(2000), discountPaise: 0, lateFeePaise: 0,
    amountDuePaise: R(2000), amountPaidPaise: 0, status: 'unpaid',
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}
const alloc = (id: string, period: string, rupees: number) => ({
  id, submissionId: `pay_${id}`, billingPeriod: period, allocatedPaise: R(rupees),
});
const base = {
  studentId: 'stu_1', className: 'Class 10', section: 'A',
  classFeeHistory: [classFee()],
};

test('joining on the last day charges the full joining month; later months due on the 1st', () => {
  const ledger = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-31', currentPeriod: '2026-03',
  });
  assert.deepEqual(ledger.rows.map((r) => r.period), ['2026-01', '2026-02', '2026-03']);
  assert.equal(ledger.rows[0].feePaise, R(2000));
  assert.equal(ledger.rows[0].dueDate, '2026-01-31');
  assert.equal(ledger.rows[1].dueDate, '2026-02-01');
  assert.equal(ledger.rows[2].dueDate, '2026-03-01');
  assert.equal(ledger.totalOutstandingPaise, R(6000));
});

test('leap-year last day and Dec-Jan year transition', () => {
  const leap = computeMonthlyFeeLedger({
    ...base, joiningDate: '2028-02-29', currentPeriod: '2028-03',
    classFeeHistory: [classFee({ effectiveFromPeriod: '2028-01' })],
  });
  assert.deepEqual(leap.rows.map((r) => [r.period, r.feePaise]), [
    ['2028-02', R(2000)], ['2028-03', R(2000)],
  ]);
  const year = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-12-31', currentPeriod: '2027-01',
  });
  assert.deepEqual(year.rows.map((r) => r.period), ['2026-12', '2027-01']);
  assert.equal(year.totalOutstandingPaise, R(4000));
});

test('full payment clears only its month; multiple unpaid months stay due', () => {
  const ledger = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-10', currentPeriod: '2026-04',
    allocations: [alloc('a1', '2026-02', 2000)],
  });
  assert.deepEqual(ledger.rows.map((r) => r.status), ['unpaid', 'paid', 'unpaid', 'unpaid']);
  assert.equal(ledger.totalOutstandingPaise, R(6000));
});

test('non-consecutive paid months: only the unpaid month in between is due', () => {
  const ledger = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-01', currentPeriod: '2026-03',
    allocations: [alloc('a1', '2026-01', 2000), alloc('a2', '2026-03', 2000)],
  });
  assert.deepEqual(ledger.rows.map((r) => r.outstandingPaise), [0, R(2000), 0]);
  assert.equal(ledger.totalOutstandingPaise, R(2000));
});

test('partial payment leaves exactly fee minus partial, not the full fee', () => {
  const ledger = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-01', currentPeriod: '2026-01',
    allocations: [alloc('a1', '2026-01', 750)],
  });
  assert.equal(ledger.rows[0].status, 'partial');
  assert.equal(ledger.rows[0].outstandingPaise, R(1250));
});

test('multiple partials in the same month sum once each; duplicate allocation id counted once', () => {
  const ledger = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-01', currentPeriod: '2026-02',
    allocations: [
      alloc('a1', '2026-01', 500), alloc('a2', '2026-01', 500),
      alloc('a3', '2026-01', 1000), alloc('a3', '2026-01', 1000),
    ],
  });
  assert.equal(ledger.rows[0].allocatedPaise, R(2000));
  assert.equal(ledger.rows[0].status, 'paid');
  assert.equal(ledger.rows[1].outstandingPaise, R(2000));
  assert.ok(ledger.reconciliation.some((i) => i.code === 'duplicate_allocation_ignored'));
});

test('over-allocation to one month never clears another month', () => {
  const ledger = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-01', currentPeriod: '2026-02',
    allocations: [alloc('a1', '2026-01', 3500)],
  });
  assert.equal(ledger.rows[0].outstandingPaise, 0);
  assert.equal(ledger.rows[0].overAllocatedPaise, R(1500));
  assert.equal(ledger.rows[1].outstandingPaise, R(2000));
  assert.equal(ledger.totalOutstandingPaise, R(2000));
  const plan = planExactMonthAllocations({
    paymentPaise: R(3500),
    allocations: [{ period: '2026-01', amountPaise: R(2000) }],
  });
  assert.equal(plan.unallocatedPaise, R(1500));
});

test('different historical fees: unpaid old months keep the old fee after a class rise', () => {
  const ledger = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-15', currentPeriod: '2026-05',
    classFeeHistory: [
      classFee({ id: 'cfh_old', monthlyFeePaise: R(1800), effectiveFromPeriod: '2026-01' }),
      classFee({ id: 'cfh_new', monthlyFeePaise: R(2200), effectiveFromPeriod: '2026-04', createdAt: '2026-03-20T00:00:00.000Z' }),
    ],
  });
  assert.deepEqual(ledger.rows.map((r) => r.feePaise), [R(1800), R(1800), R(1800), R(2200), R(2200)]);
  assert.equal(ledger.totalOutstandingPaise, R(1800 * 3 + 2200 * 2));
});

test('special student fee overrides class fee; month override overrides special', () => {
  const ledger = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-01', currentPeriod: '2026-03',
    specialFeeHistory: [specialFee()],
    monthOverrides: [override({ billingPeriod: '2026-02', monthlyFeePaise: R(1200) })],
  });
  assert.deepEqual(ledger.rows.map((r) => [r.feePaise, r.feeSource]), [
    [R(1500), 'special_fee'], [R(1200), 'month_override'], [R(1500), 'special_fee'],
  ]);
});

test('different classes price from their own class history', () => {
  const history = [
    classFee({ id: 'c10', className: 'Class 10', monthlyFeePaise: R(2000) }),
    classFee({ id: 'c5', className: 'Class 5', monthlyFeePaise: R(1200) }),
  ];
  const c10 = computeMonthlyFeeLedger({
    studentId: 's1', className: 'Class 10', section: 'A', classFeeHistory: history,
    joiningDate: '2026-01-01', currentPeriod: '2026-02',
  });
  const c5 = computeMonthlyFeeLedger({
    studentId: 's2', className: 'Class 5', section: 'A', classFeeHistory: history,
    joiningDate: '2026-01-01', currentPeriod: '2026-02',
  });
  assert.equal(c10.totalOutstandingPaise, R(4000));
  assert.equal(c5.totalOutstandingPaise, R(2400));
});

test('admin historical change affects only the intended month and preserves payments', () => {
  const payments = [alloc('a1', '2026-01', 2000), alloc('a2', '2026-02', 500)];
  const before = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-01', currentPeriod: '2026-03', allocations: payments,
  });
  const after = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-01', currentPeriod: '2026-03', allocations: payments,
    monthOverrides: [override({ billingPeriod: '2026-02', monthlyFeePaise: R(1200) })],
  });
  assert.equal(before.totalOutstandingPaise, R(3500));
  assert.equal(after.rows[0].outstandingPaise, 0);
  assert.equal(after.rows[1].outstandingPaise, R(700)); // 1200 - 500 partial preserved
  assert.equal(after.rows[2].outstandingPaise, R(2000));
  assert.equal(after.totalOutstandingPaise, R(2700));
  assert.equal(before.totalOutstandingPaise - after.totalOutstandingPaise, R(800));
});

test('admin future change leaves current and historical months unchanged', () => {
  const ledger = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-01', currentPeriod: '2026-03',
    specialFeeHistory: [
      specialFee({ id: 'sfh_future', monthlyFeePaise: R(2500), effectiveFromPeriod: '2026-06' }),
    ],
  });
  assert.deepEqual(ledger.rows.map((r) => r.feePaise), [R(2000), R(2000), R(2000)]);
  const future = resolveApplicableFeePaise({
    ...base, period: '2026-06', currentPeriod: '2026-03',
    specialFeeHistory: [
      specialFee({ id: 'sfh_future', monthlyFeePaise: R(2500), effectiveFromPeriod: '2026-06' }),
    ],
  });
  assert.deepEqual(future, { feePaise: R(2500), source: 'special_fee' });
  const may = resolveApplicableFeePaise({
    ...base, period: '2026-05', currentPeriod: '2026-03',
    specialFeeHistory: [
      specialFee({ id: 'sfh_future', monthlyFeePaise: R(2500), effectiveFromPeriod: '2026-06' }),
    ],
  });
  assert.deepEqual(may, { feePaise: R(2000), source: 'class_fee' });
});

test('admin current-month change recalculates current month only', () => {
  const ledger = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-01', currentPeriod: '2026-03',
    monthOverrides: [override({ billingPeriod: '2026-03', monthlyFeePaise: R(2600) })],
  });
  assert.deepEqual(ledger.rows.map((r) => r.feePaise), [R(2000), R(2000), R(2600)]);
});

test('missing invoice month is still due; invoice base preserves historical fee', () => {
  const ledger = computeMonthlyFeeLedger({
    studentId: 'stu_1', className: 'Class 10', section: 'A',
    joiningDate: '2026-01-01', currentPeriod: '2026-03',
    currentFeePaise: R(3000),
    invoices: [invoice({ billingPeriod: '2026-01', baseAmountPaise: R(1800), amountDuePaise: R(1800) })],
  });
  assert.equal(ledger.rows[0].feePaise, R(1800));
  assert.equal(ledger.rows[0].feeSource, 'invoice_base');
  // Feb has neither history nor invoice: unknown, never priced at today's 3000.
  assert.equal(ledger.rows[1].status, 'unknown_fee');
  assert.equal(ledger.rows[1].feePaise, null);
  assert.deepEqual(ledger.unknownFeePeriods, ['2026-02']);
  // Current month uses the current fee.
  assert.equal(ledger.rows[2].feePaise, R(3000));
  assert.equal(ledger.totalOutstandingPaise, R(4800));
});

test('quote refuses an unknown historical month instead of pricing it at today fee', () => {
  assert.throws(
    () => calculateFeeQuote({
      monthlyFeePaise: R(3000), selectedPeriods: ['2026-02'],
      outstandingByPeriod: { '2026-02': null }, todayIso: '2026-03-10',
    }),
    /unknown/
  );
  const quote = calculateFeeQuote({
    monthlyFeePaise: R(3000), selectedPeriods: ['2026-01', '2026-03'],
    outstandingByPeriod: { '2026-01': R(1800), '2026-03': R(1250) },
    todayIso: '2026-03-10',
  });
  assert.equal(quote.payablePaise, R(3050));
});

test('inactive/withdrawn accrual stops at end month; prior unpaid months remain due', () => {
  const ledger = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-01', currentPeriod: '2026-06', endPeriod: '2026-03',
    allocations: [alloc('a1', '2026-01', 2000)],
  });
  assert.deepEqual(ledger.rows.map((r) => r.period), ['2026-01', '2026-02', '2026-03']);
  assert.equal(ledger.totalOutstandingPaise, R(4000));
});

test('opening/adjustment lump sums stay non-month and are flagged, not allocated', () => {
  const ledger = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-02-01', currentPeriod: '2026-02',
    invoices: [invoice({
      id: 'inv_open', billingPeriod: '2026-01', baseAmountPaise: R(5000),
      amountDuePaise: R(5000), notes: 'Opening balance [OPENING_BALANCE]',
    })],
    openingBalancePaise: R(5000),
  });
  assert.equal(ledger.monthlyOutstandingPaise, R(2000));
  assert.equal(ledger.nonMonthOutstandingPaise, R(5000));
  assert.equal(ledger.totalOutstandingPaise, R(7000));
  assert.ok(ledger.reconciliation.some((i) => i.code === 'non_month_invoice'));
});

test('verified payment without month/allocation and duplicate UTR are flagged, not allocated', () => {
  const ledger = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-01', currentPeriod: '2026-01',
    submissions: [
      { id: 'pay_1', status: 'verified', selectedPeriods: [], referenceUtr: 'UTR1', verifiedAmountPaise: R(2000), submittedAmountPaise: R(2000) },
      { id: 'pay_2', status: 'verified', selectedPeriods: ['2026-01'], referenceUtr: 'UTR1', verifiedAmountPaise: R(2000), submittedAmountPaise: R(2000) },
    ],
  });
  assert.equal(ledger.totalOutstandingPaise, R(2000));
  const codes = ledger.reconciliation.map((i) => i.code);
  assert.ok(codes.includes('verified_payment_without_month'));
  assert.ok(codes.includes('verified_payment_without_allocation'));
  assert.ok(codes.includes('duplicate_verified_utr'));
});

test('summary, dashboard legacy total and month rows are identical by construction', () => {
  const ledger = computeMonthlyFeeLedger({
    ...base, joiningDate: '2026-01-31', currentPeriod: '2026-03',
    allocations: [alloc('a1', '2026-01', 2000), alloc('a2', '2026-02', 500)],
  });
  const summary = computeStudentFinancialSummary({
    invoices: [], submissions: [], ledgerEntries: [], monthlyLedger: ledger,
  });
  assert.equal(summary.outstandingPaise, ledger.totalOutstandingPaise);
  assert.equal(summary.monthlyDuePaise, R(3500));
  assert.equal(summary.lumpSumDuePaise, 0);
  assert.equal(
    ledger.rows.reduce((sum, r) => sum + (r.outstandingPaise || 0), 0),
    summary.outstandingPaise
  );
});

test('catch-up planning with history prices each month then, skips unknown history', () => {
  const enrollment: StudentFeeEnrollment = {
    id: 'sfe_1', schoolId: 'school-1', studentId: 'stu_1', className: 'Class 10',
    section: 'A', monthlyFeePaise: R(3000), enrollmentDate: '2026-01-31',
    startPeriod: '2026-01', endPeriod: null, status: 'active', isActive: true,
    createdAt: '', updatedAt: '',
  };
  const planned = planMonthlyBillingCatchup({
    enrollments: [enrollment], existingInvoiceKeys: [], targetPeriod: '2026-03',
    currentPeriod: '2026-03',
    classFeeHistory: [classFee({ monthlyFeePaise: R(1800), effectiveFromPeriod: '2026-02' })],
    specialFeeHistory: [], monthOverrides: [],
  });
  // Jan unknown (history starts Feb, no invoice) is skipped, not priced at 3000.
  assert.deepEqual(planned.map((p) => [p.billingPeriod, p.baseAmountPaise]), [
    ['2026-02', R(1800)], ['2026-03', R(1800)],
  ]);
});

test('migration 0017 is additive, append-only and not a data rewrite', () => {
  const sql = fs.readFileSync(
    path.join(REPO_ROOT, 'supabase/migrations/0017_fee_monthly_ledger_history.sql'), 'utf8'
  );
  for (const table of ['class_fee_history', 'student_special_fee_history', 'student_month_fee_overrides']) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}`));
  }
  assert.match(sql, /append-only/);
  assert.match(sql, /fee_reconciliation_issues/);
  assert.doesNotMatch(sql, /^\s*(drop table|truncate|delete from public\.fee_payment|update public\.fee_payment)/im);
  const generated = fs.readFileSync(
    path.join(REPO_ROOT, 'migrations/20270101000017_fee_monthly_ledger_history.sql'), 'utf8'
  );
  assert.match(generated, /current_jwt_role/);
});
