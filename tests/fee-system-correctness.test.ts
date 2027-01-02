import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  allocateVerifiedPayment, computeMonthlyFeeLedger, computeStudentFinancialSummary,
  currentPeriodAsiaKolkata, isValidCalendarDate, listPeriodsBetween,
  planExactMonthAllocations, resolveApplicableFeePaise,
} from '../src/lib/fees/engine';
import { buildFeeLedgerDto, feeReportRows, parseAllocationInputs, validateAllocationsAgainstLedger } from '../src/lib/fees/dto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = (n: number) => n * 100;
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const classFee = (o: Record<string, unknown> = {}) => ({
  id: 'cf1', schoolId: 's1', className: 'Class 10', section: 'A', monthlyFeePaise: R(2000),
  effectiveFromPeriod: '2026-01', effectiveToPeriod: null, createdBy: 'a', createdAt: '2026-01-01T00:00:00Z', ...o,
} as never);
const base = { studentId: 'stu1', className: 'Class 10', section: 'A', classFeeHistory: [classFee()] };
const alloc = (id: string, period: string, rupees: number, kind?: string) => ({
  id, submissionId: `pay_${id}`, billingPeriod: period, allocatedPaise: R(rupees), allocationKind: kind,
});
const ledger = (o: Record<string, unknown> = {}) => computeMonthlyFeeLedger({
  ...base, joiningDate: '2026-01-01', currentPeriod: '2026-03', ...o,
} as never);

test('01 joining last day charges full joining month', () => {
  const l = ledger({ joiningDate: '2026-01-31', currentPeriod: '2026-01' });
  assert.equal(l.rows[0].feePaise, R(2000)); assert.equal(l.rows[0].dueDate, '2026-01-31');
});
test('02 Dec-Jan transition and Asia/Kolkata current period', () => {
  assert.deepEqual(listPeriodsBetween('2026-12', '2027-01'), ['2026-12', '2027-01']);
  assert.equal(currentPeriodAsiaKolkata(Date.parse('2026-12-31T19:00:00Z')), '2027-01');
});
test('03 missing invoice month remains unpaid', () => {
  const l = ledger({ invoices: [] });
  assert.deepEqual(l.rows.map((r) => r.status), ['unpaid', 'unpaid', 'unpaid']);
});
test('04 partial leaves exact balance', () => {
  const l = ledger({ currentPeriod: '2026-01', allocations: [alloc('a', '2026-01', 750)] });
  assert.equal(l.rows[0].outstandingPaise, R(1250));
});
test('05 multiple partials same month sum once each', () => {
  const l = ledger({ currentPeriod: '2026-01', allocations: [alloc('a', '2026-01', 500), alloc('b', '2026-01', 1500)] });
  assert.equal(l.rows[0].status, 'paid');
});
test('06 duplicate allocation id counted once', () => {
  const l = ledger({ currentPeriod: '2026-01', allocations: [alloc('a', '2026-01', 2000), alloc('a', '2026-01', 2000)] });
  assert.equal(l.rows[0].allocatedPaise, R(2000));
});
test('07 over-allocation never clears another month', () => {
  const l = ledger({ currentPeriod: '2026-02', allocations: [alloc('a', '2026-01', 3500)] });
  assert.equal(l.rows[1].outstandingPaise, R(2000));
});
test('08 historical class fee preserved after rise', () => {
  const l = ledger({ classFeeHistory: [classFee({ monthlyFeePaise: R(1800) }), classFee({ id: 'cf2', monthlyFeePaise: R(2200), effectiveFromPeriod: '2026-03', createdAt: '2026-02-01T00:00:00Z' })] });
  assert.deepEqual(l.rows.map((r) => r.feePaise), [R(1800), R(1800), R(2200)]);
});
test('09 special overrides class', () => {
  const l = ledger({ currentPeriod: '2026-01', specialFeeHistory: [{ id: 'sf', schoolId: 's1', studentId: 'stu1', monthlyFeePaise: R(1500), effectiveFromPeriod: '2026-01', effectiveToPeriod: null, createdBy: 'a', createdAt: '2026-01-01T00:00:00Z' }] });
  assert.equal(l.rows[0].feeSource, 'special_fee'); assert.equal(l.rows[0].feePaise, R(1500));
});
test('10 month override overrides special only that month', () => {
  const l = ledger({ specialFeeHistory: [{ id: 'sf', schoolId: 's1', studentId: 'stu1', monthlyFeePaise: R(1500), effectiveFromPeriod: '2026-01', effectiveToPeriod: null, createdBy: 'a', createdAt: '2026-01-01T00:00:00Z' }], monthOverrides: [{ id: 'mo', schoolId: 's1', studentId: 'stu1', billingPeriod: '2026-02', monthlyFeePaise: R(1200), createdBy: 'a', reason: 'fix', createdAt: '2026-03-01T00:00:00Z' }] });
  assert.deepEqual(l.rows.map((r) => r.feePaise), [R(1500), R(1200), R(1500)]);
});
test('11 section-specific beats blank-section class fee', () => {
  const r = resolveApplicableFeePaise({ ...base, period: '2026-02', currentPeriod: '2026-03', classFeeHistory: [classFee({ id: 'blank', section: '', monthlyFeePaise: R(1800) }), classFee({ id: 'sec', monthlyFeePaise: R(2100) })] } as never);
  assert.equal(r.feePaise, R(2100));
});
test('12 empty class matches no class history', () => {
  const r = resolveApplicableFeePaise({ studentId: 'stu1', className: '', section: 'A', classFeeHistory: [classFee()], period: '2026-01', currentPeriod: '2026-03' } as never);
  assert.equal(r.feePaise, null);
});
test('13 expired special does not use stale enrollment current fee', () => {
  const r = resolveApplicableFeePaise({ studentId: 'stu1', className: 'Class 10', section: 'A', classFeeHistory: [], currentFeePaise: R(1500), currentFeeSource: 'enrollment_current', specialFeeHistory: [{ id: 'sf', schoolId: 's1', studentId: 'stu1', monthlyFeePaise: R(1500), effectiveFromPeriod: '2026-01', effectiveToPeriod: '2026-02', createdBy: 'a', createdAt: '2026-01-01T00:00:00Z' }], period: '2026-03', currentPeriod: '2026-03' } as never);
  assert.equal(r.feePaise, null);
});
test('14 unknown historical fee excluded and totals incomplete', () => {
  const l = computeMonthlyFeeLedger({ studentId: 'stu1', className: 'Class 10', section: 'A', joiningDate: '2026-01-01', currentPeriod: '2026-02', classFeeHistory: [classFee({ effectiveFromPeriod: '2026-02' })] } as never);
  assert.deepEqual(l.unknownFeePeriods, ['2026-01']);
  const s = computeStudentFinancialSummary({ invoices: [], submissions: [], ledgerEntries: [], monthlyLedger: l });
  assert.equal(s.totalsIncomplete, true); assert.equal(s.outstandingPaise, R(2000));
});
test('15 invoice paid cache does not invent allocation', () => {
  const l = ledger({ currentPeriod: '2026-01', invoices: [{ id: 'inv1', billingPeriod: '2026-01', baseAmountPaise: R(2000), discountPaise: 0, lateFeePaise: 0, amountDuePaise: R(2000), amountPaidPaise: R(2000), status: 'paid', notes: '', createdAt: '2026-01-01T00:00:00Z', invoiceKind: 'monthly' }] });
  assert.equal(l.rows[0].allocatedPaise, 0); assert.equal(l.rows[0].outstandingPaise, R(2000));
});
test('16 discount and late fee payable calculation', () => {
  const l = ledger({ currentPeriod: '2026-01', invoices: [{ id: 'inv1', billingPeriod: '2026-01', baseAmountPaise: R(2000), discountPaise: R(300), lateFeePaise: R(100), amountDuePaise: R(1800), amountPaidPaise: 0, status: 'unpaid', notes: '', createdAt: '2026-01-01T00:00:00Z', invoiceKind: 'monthly' }] });
  assert.equal(l.rows[0].payablePaise, R(1800));
});
test('17 future start produces no due row', () => {
  const l = ledger({ joiningDate: '2026-05-01', currentPeriod: '2026-03' });
  assert.equal(l.rows.length, 0); assert.ok(l.reconciliation.some((i) => i.code === 'future_start_period'));
});
test('18 invalid calendar date rejected', () => {
  assert.equal(isValidCalendarDate('2026-02-31'), false); assert.equal(isValidCalendarDate('2028-02-29'), true);
});
test('19 explicit allocation required; empty and negative rejected', () => {
  assert.throws(() => allocateVerifiedPayment({ verifiedAmountPaise: R(100), invoices: [] }), /Explicit/);
  assert.throws(() => planExactMonthAllocations({ paymentPaise: R(100), allocations: [] }));
  assert.equal(parseAllocationInputs([{ period: '2026-01', amountPaise: -100 }]), null);
});
test('20 allocation exceeding month outstanding rejected by DTO validator', () => {
  const err = validateAllocationsAgainstLedger([{ period: '2026-01', amountPaise: R(2500) }], ledger(), { currentPeriod: '2026-03', startPeriod: '2026-01' });
  assert.match(String(err), /exceeds/);
});
test('21 excess is identifiable unallocated advance in DTO and report', () => {
  const l = ledger({ currentPeriod: '2026-01', allocations: [alloc('a', '2026-01', 2000)] });
  const summary = computeStudentFinancialSummary({ invoices: [], submissions: [], ledgerEntries: [], monthlyLedger: l });
  const dto = buildFeeLedgerDto({ currentPeriod: '2026-01', monthlyLedger: l, summary,
    allocations: [{ id: 'a', schoolId: 's1', submissionId: 'pay_a', invoiceId: 'inv1', billingPeriod: '2026-01', allocatedPaise: R(2000), allocationKind: 'payment' }] as never,
    submissions: [{ id: 'pay_a', status: 'verified', submittedAmountPaise: R(3500), verifiedAmountPaise: R(3500) }] as never });
  assert.equal(dto.advance.unallocatedPaise, R(1500));
  assert.equal(feeReportRows(dto, { id: 'stu1', name: 'Test' })[0].unallocatedAdvancePaise, R(1500));
});
test('22 reversal allocation reduces month allocated amount', () => {
  const l = ledger({ currentPeriod: '2026-01', allocations: [alloc('a', '2026-01', 2000), alloc('r', '2026-01', 500, 'reversal')] });
  assert.equal(l.rows[0].allocatedPaise, R(1500)); assert.equal(l.rows[0].outstandingPaise, R(500));
});
test('23 refund tracked in summary without deleting original', () => {
  const s = computeStudentFinancialSummary({ invoices: [], submissions: [{ status: 'partially_refunded', submittedAmountPaise: R(2000), verifiedAmountPaise: R(2000) }] as never,
    ledgerEntries: [{ entryType: 'refund', amountPaise: R(500) }] as never, monthlyLedger: ledger({ currentPeriod: '2026-01' }) });
  assert.equal(s.totalVerifiedPaise, R(2000)); assert.equal(s.refundedPaise, R(500));
});
test('24 non-month credit does not auto-apply to months', () => {
  const l = ledger({ currentPeriod: '2026-01', nonMonthAdjustmentPaise: -R(500) });
  assert.equal(l.rows[0].outstandingPaise, R(2000)); assert.ok((l.nonMonthCreditPaise || 0) >= R(500) || l.nonMonthOutstandingPaise === 0);
});
test('25 class-at-period historical resolution', () => {
  const l = ledger({ currentPeriod: '2026-02', classFeeHistory: [classFee({ className: 'Class 9', monthlyFeePaise: R(1600) }), classFee({ id: 'cf10' })],
    classByPeriod: { '2026-01': { className: 'Class 9', section: 'A' }, '2026-02': { className: 'Class 10', section: 'A' } } });
  assert.deepEqual(l.rows.map((r) => r.feePaise), [R(1600), R(2000)]);
});
test('26 migration 0018 v2 RPCs tenant triggers partial unique reconciliation rollback', () => {
  const sql = read('supabase/migrations/0018_fee_system_correctness.sql');
  for (const needle of ['verify_payment_submission_v2', 'apply_advance_payment', 'reverse_or_refund_payment',
    'apply_fee_change_v2', 'record_counter_payment_v2', 'record_fee_adjustment_v2', 'fee_operations',
    "invoice_kind = 'monthly'", 'fee_reconciliation_issues', 'append-only', 'materialise_monthly_invoice_v2']) {
    assert.ok(sql.includes(needle), needle);
  }
  assert.match(sql, /raise exception 'verify_payment_submission is retired/);
  assert.ok(read('migrations/20270101000018_fee_system_correctness.sql').includes('verify_payment_submission_v2'));
  assert.match(read('docs/fee-0018-rollback.sql'), /do NOT delete/);
});
test('27 routes and web/Android guards use explicit allocation DTO correction', () => {
  const verify = read('src/app/api/fees/admin/submissions/[id]/verify/route.ts');
  const submit = read('src/app/api/fees/submissions/route.ts');
  const remind = read('src/app/api/fees/admin/remind/route.ts');
  const counter = read('src/app/api/fees/admin/counter/route.ts');
  const webPanel = read('src/components/erp/FeeLedgerPanel.tsx');
  const androidPanel = read('android/app/src/main/java/com/successsarthi/app/ui/screens/FeeLedgerPanel.kt');
  const androidModels = read('android/app/src/main/java/com/successsarthi/app/data/model/FeeModels.kt');
  assert.match(verify, /verify_payment_submission_v2/);
  assert.match(submit, /Empty selection never auto-selects/);
  assert.match(remind, /Custom amount|custom amount|amountPaise/);
  assert.match(counter, /record_counter_payment_v2/);
  for (const src of [webPanel, androidPanel]) {
    assert.match(src, /Correct Fee|Correct fee|correction/i);
    assert.match(src, /advance/i); assert.match(src, /reversal|Reverse/i);
  }
  assert.match(androidModels, /FeeLedgerDto/); assert.match(androidModels, /requestedAllocations/);
});
