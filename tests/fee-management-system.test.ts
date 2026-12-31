import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  rupeesToPaise,
  paiseToRupees,
  formatPaiseInr,
  periodFromDate,
  nextPeriod,
  listPeriodsBetween,
  computeEnrollmentInitialPeriod,
  isOfferEligible,
  calculateFeeQuote,
  allocateVerifiedPayment,
  computeStudentFinancialSummary,
  planMonthlyBillingCatchup,
} from '../src/lib/fees/engine';
import type {
  FeeInvoice,
  FeeLedgerEntry,
  FeeOffer,
  FeePaymentSubmission,
  StudentFeeEnrollment,
} from '../src/types/erp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function makeEnrollment(overrides: Partial<StudentFeeEnrollment> = {}): StudentFeeEnrollment {
  return {
    id: 'sfe_1',
    schoolId: 'school-1',
    studentId: 'stu_1',
    studentName: 'Aarav Sharma',
    className: 'Class 10',
    section: 'A',
    monthlyFeePaise: 200000, // ₹2,000
    enrollmentDate: '2026-11-01',
    startPeriod: '2026-11',
    endPeriod: null,
    status: 'active',
    isActive: true,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeOffer(overrides: Partial<FeeOffer> = {}): FeeOffer {
  return {
    id: 'ofr_1',
    schoolId: 'school-1',
    code: 'SAVE100',
    title: 'Flat ₹100 Off',
    offerType: 'fixed',
    scope: 'global',
    isPublic: true,
    targetClassNames: [],
    targetStudentIds: [],
    discountPaise: 10000,
    discountBps: 0,
    bundleMonths: 0,
    bundleTotalPaise: 0,
    applicablePeriods: [],
    minMonths: 1,
    startDate: '2026-01-01',
    expiryDate: '2027-12-31',
    maxRedemptions: null,
    redemptionsCount: 0,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeInvoice(overrides: Partial<FeeInvoice> = {}): FeeInvoice {
  return {
    id: 'inv_1',
    schoolId: 'school-1',
    studentId: 'stu_1',
    billingPeriod: '2026-11',
    dueDate: '2026-11-10',
    baseAmountPaise: 200000,
    discountPaise: 0,
    lateFeePaise: 0,
    amountDuePaise: 200000,
    amountPaidPaise: 0,
    status: 'unpaid',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeSubmission(overrides: Partial<FeePaymentSubmission> = {}): FeePaymentSubmission {
  return {
    id: 'pay_1',
    schoolId: 'school-1',
    studentId: 'stu_1',
    idempotencyKey: 'idem_1',
    selectedInvoiceIds: ['inv_1'],
    selectedPeriods: ['2026-11'],
    quotedBasePaise: 200000,
    quotedDiscountPaise: 0,
    submittedAmountPaise: 200000,
    verifiedAmountPaise: null,
    paymentMode: 'upi',
    status: 'pending_verification',
    submittedAt: '2026-11-05T10:00:00.000Z',
    updatedAt: '2026-11-05T10:00:00.000Z',
    ...overrides,
  };
}

// =============================================================================
// 1. Enrollment billing tests (full-month, no proration, idempotency)
// =============================================================================

test('enrollment: enrolled on 1st of month charges full month with startPeriod = that month', () => {
  const startPeriod = computeEnrollmentInitialPeriod('2026-11-01');
  assert.equal(startPeriod, '2026-11');

  const planned = planMonthlyBillingCatchup({
    enrollments: [
      makeEnrollment({
        enrollmentDate: '2026-11-01',
        startPeriod,
        monthlyFeePaise: 200000,
      }),
    ],
    existingInvoiceKeys: new Set<string>(),
    targetPeriod: '2026-11',
  });

  assert.equal(planned.length, 1);
  assert.equal(planned[0].billingPeriod, '2026-11');
  assert.equal(planned[0].baseAmountPaise, 200000);
  assert.equal(planned[0].amountDuePaise, 200000);
  assert.equal(planned[0].key, 'school-1:stu_1:2026-11');
});

test('enrollment: enrolled on 15th of month charges full month (no proration)', () => {
  const startPeriod = computeEnrollmentInitialPeriod('2026-11-15');
  assert.equal(startPeriod, '2026-11');

  const planned = planMonthlyBillingCatchup({
    enrollments: [
      makeEnrollment({
        enrollmentDate: '2026-11-15',
        startPeriod,
        monthlyFeePaise: 250000,
      }),
    ],
    existingInvoiceKeys: [],
    targetPeriod: '2026-11',
  });

  assert.equal(planned.length, 1);
  assert.equal(planned[0].amountDuePaise, 250000);
});

test('enrollment: enrolled on 31st / last day of month charges full month (no proration)', () => {
  assert.equal(computeEnrollmentInitialPeriod('2026-10-31'), '2026-10');
  assert.equal(computeEnrollmentInitialPeriod('2026-02-28T23:59:59.000Z'), '2026-02');
  assert.equal(computeEnrollmentInitialPeriod('2028-02-29'), '2028-02');

  const planned = planMonthlyBillingCatchup({
    enrollments: [
      makeEnrollment({
        enrollmentDate: '2026-10-31',
        startPeriod: computeEnrollmentInitialPeriod('2026-10-31'),
        monthlyFeePaise: 199999,
      }),
    ],
    existingInvoiceKeys: [],
    targetPeriod: '2026-10',
  });

  assert.equal(planned.length, 1);
  assert.equal(planned[0].billingPeriod, '2026-10');
  assert.equal(planned[0].amountDuePaise, 199999);
});

test('enrollment: duplicate enrollment billing prevented by idempotency key', () => {
  const enrollment = makeEnrollment({ startPeriod: '2026-11', monthlyFeePaise: 200000 });
  const existingKeys = new Set<string>(['school-1:stu_1:2026-11']);

  const planned = planMonthlyBillingCatchup({
    enrollments: [enrollment],
    existingInvoiceKeys: existingKeys,
    targetPeriod: '2026-11',
  });

  assert.deepEqual(planned, []);
});

// =============================================================================
// 2. Monthly billing tests (idempotency, status gating, year rollover catchup)
// =============================================================================

test('monthly billing: generates fee for target period and never duplicates existing periods', () => {
  const enrollment = makeEnrollment({ startPeriod: '2026-09', monthlyFeePaise: 200000 });

  const firstRun = planMonthlyBillingCatchup({
    enrollments: [enrollment],
    existingInvoiceKeys: ['school-1:stu_1:2026-09'],
    targetPeriod: '2026-11',
  });
  assert.deepEqual(
    firstRun.map((p) => p.billingPeriod),
    ['2026-10', '2026-11']
  );

  // Re-running with all keys recorded yields zero invoices
  const existingAfterRun = new Set<string>([
    'school-1:stu_1:2026-09',
    ...firstRun.map((p) => p.key),
  ]);
  const secondRun = planMonthlyBillingCatchup({
    enrollments: [enrollment],
    existingInvoiceKeys: existingAfterRun,
    targetPeriod: '2026-11',
  });
  assert.deepEqual(secondRun, []);
});

test('monthly billing: periods before student startPeriod are never charged', () => {
  const enrollment = makeEnrollment({
    enrollmentDate: '2027-01-10',
    startPeriod: '2027-01',
  });

  assert.deepEqual(
    planMonthlyBillingCatchup({
      enrollments: [enrollment],
      existingInvoiceKeys: [],
      targetPeriod: '2026-12',
    }),
    []
  );

  const inJan = planMonthlyBillingCatchup({
    enrollments: [enrollment],
    existingInvoiceKeys: [],
    targetPeriod: '2027-01',
  });
  assert.deepEqual(
    inJan.map((p) => p.billingPeriod),
    ['2027-01']
  );
});

test('monthly billing: inactive, paused, withdrawn, and zero-fee enrollments are not charged', () => {
  const enrollments: StudentFeeEnrollment[] = [
    makeEnrollment({ id: 'e1', studentId: 's_inactive', isActive: false, status: 'active' }),
    makeEnrollment({ id: 'e2', studentId: 's_withdrawn', isActive: true, status: 'withdrawn' }),
    makeEnrollment({ id: 'e3', studentId: 's_paused', isActive: true, status: 'paused' }),
    makeEnrollment({ id: 'e4', studentId: 's_zero', monthlyFeePaise: 0 }),
    makeEnrollment({ id: 'e5', studentId: 's_ended', startPeriod: '2026-10', endPeriod: '2026-11' }),
    makeEnrollment({ id: 'e6', studentId: 's_active', startPeriod: '2026-12' }),
  ];

  const planned = planMonthlyBillingCatchup({
    enrollments,
    existingInvoiceKeys: ['school-1:s_ended:2026-10', 'school-1:s_ended:2026-11'],
    targetPeriod: '2026-12',
  });

  assert.deepEqual(
    planned.map((p) => p.key),
    ['school-1:s_active:2026-12']
  );
});

test('monthly billing: missed 3-month execution recovers cleanly across year rollover (2026-11 -> 2027-02)', () => {
  assert.equal(nextPeriod('2026-12'), '2027-01');
  assert.deepEqual(listPeriodsBetween('2026-11', '2027-02'), [
    '2026-11',
    '2026-12',
    '2027-01',
    '2027-02',
  ]);
  assert.deepEqual(listPeriodsBetween('2027-03', '2027-01'), []);

  const planned = planMonthlyBillingCatchup({
    enrollments: [makeEnrollment({ startPeriod: '2026-11', monthlyFeePaise: 200000 })],
    existingInvoiceKeys: [],
    targetPeriod: '2027-02',
  });

  assert.deepEqual(
    planned.map((p) => p.billingPeriod),
    ['2026-11', '2026-12', '2027-01', '2027-02']
  );
  assert.equal(
    planned.reduce((sum, p) => sum + p.amountDuePaise, 0),
    800000
  );
});

// =============================================================================
// 3. Payment & allocation tests (pending, verified, rejected, partial, advance)
// =============================================================================

test('payments: pending_verification submission does NOT reduce outstandingPaise', () => {
  const invoices = [
    makeInvoice({ id: 'inv_1', billingPeriod: '2026-11', amountDuePaise: 200000, amountPaidPaise: 0, status: 'unpaid' }),
  ];
  const submissions = [
    makeSubmission({ status: 'pending_verification', submittedAmountPaise: 200000, verifiedAmountPaise: null }),
  ];

  const summary = computeStudentFinancialSummary({ invoices, submissions, ledgerEntries: [] });
  assert.equal(summary.totalGeneratedPaise, 200000);
  assert.equal(summary.totalVerifiedPaise, 0);
  assert.equal(summary.outstandingPaise, 200000);
  assert.equal(summary.pendingVerificationPaise, 200000);
  assert.equal(summary.advanceBalancePaise, 0);
});

test('payments: rejected submission leaves dues outstanding', () => {
  const invoices = [
    makeInvoice({ id: 'inv_1', amountDuePaise: 200000, amountPaidPaise: 0, status: 'unpaid' }),
  ];
  const submissions = [
    makeSubmission({
      status: 'rejected',
      submittedAmountPaise: 200000,
      verifiedAmountPaise: null,
      rejectionReason: 'UTR mismatch',
    }),
  ];

  const summary = computeStudentFinancialSummary({ invoices, submissions, ledgerEntries: [] });
  assert.equal(summary.totalGeneratedPaise, 200000);
  assert.equal(summary.totalVerifiedPaise, 0);
  assert.equal(summary.outstandingPaise, 200000);
  assert.equal(summary.pendingVerificationPaise, 0);
});

test('payments: verified payment allocates exact integer paise chronologically across invoices', () => {
  // Deliberately unsorted input invoices
  const result = allocateVerifiedPayment({
    verifiedAmountPaise: 400000,
    invoices: [
      { id: 'inv_dec', billingPeriod: '2026-12', amountDuePaise: 200000, amountPaidPaise: 0, status: 'unpaid' },
      { id: 'inv_nov', billingPeriod: '2026-11', amountDuePaise: 200000, amountPaidPaise: 0, status: 'unpaid' },
    ],
  });

  assert.equal(result.advanceCreditPaise, 0);
  assert.deepEqual(result.allocations, [
    { invoiceId: 'inv_nov', billingPeriod: '2026-11', allocatedPaise: 200000 },
    { invoiceId: 'inv_dec', billingPeriod: '2026-12', allocatedPaise: 200000 },
  ]);
  assert.ok(result.updatedInvoices.every((inv) => inv.status === 'paid' && inv.amountPaidPaise === 200000));
});

test('payments: partial payment marks invoice partial with exact remaining due', () => {
  const result = allocateVerifiedPayment({
    verifiedAmountPaise: 75050, // ₹750.50
    invoices: [
      { id: 'inv_1', billingPeriod: '2026-11', amountDuePaise: 200000, amountPaidPaise: 0, status: 'unpaid' },
    ],
  });

  assert.equal(result.advanceCreditPaise, 0);
  assert.equal(result.updatedInvoices[0].amountPaidPaise, 75050);
  assert.equal(result.updatedInvoices[0].status, 'partial');

  const summary = computeStudentFinancialSummary({
    invoices: result.updatedInvoices,
    submissions: [
      makeSubmission({ status: 'verified', submittedAmountPaise: 75050, verifiedAmountPaise: 75050 }),
    ],
    ledgerEntries: [],
  });
  assert.equal(summary.totalVerifiedPaise, 75050);
  assert.equal(summary.outstandingPaise, 124950);
});

test('payments: advance overpayment credits advanceBalancePaise with zero float drift', () => {
  const result = allocateVerifiedPayment({
    verifiedAmountPaise: 300033, // odd paise: ₹3,000.33
    invoices: [
      { id: 'inv_1', billingPeriod: '2026-11', amountDuePaise: 199999, amountPaidPaise: 0, status: 'unpaid' },
      { id: 'inv_void', billingPeriod: '2026-12', amountDuePaise: 200000, amountPaidPaise: 0, status: 'void' },
    ],
  });

  assert.equal(result.updatedInvoices[0].status, 'paid');
  assert.equal(result.updatedInvoices[0].amountPaidPaise, 199999);
  assert.equal(result.advanceCreditPaise, 100034); // 300033 - 199999 exactly

  const ledgerEntries: Pick<FeeLedgerEntry, 'entryType' | 'amountPaise'>[] = [
    { entryType: 'advance_credit', amountPaise: 100034 },
    { entryType: 'advance_applied', amountPaise: 34 },
  ];
  const summary = computeStudentFinancialSummary({
    invoices: result.updatedInvoices,
    submissions: [
      makeSubmission({ status: 'verified', submittedAmountPaise: 300033, verifiedAmountPaise: 300033 }),
    ],
    ledgerEntries,
  });
  assert.equal(summary.outstandingPaise, 0);
  assert.equal(summary.advanceBalancePaise, 100000);
});

test('currency helpers: rupeesToPaise / paiseToRupees / formatPaiseInr accuracy', () => {
  assert.equal(rupeesToPaise(0), 0);
  assert.equal(rupeesToPaise(19.99), 1999);
  assert.equal(rupeesToPaise(2000), 200000);
  assert.equal(paiseToRupees(1999), 19.99);
  assert.equal(paiseToRupees(200000), 2000);
  assert.equal(formatPaiseInr(0), '₹0');
  assert.equal(formatPaiseInr(200000), '₹2,000');
  assert.equal(formatPaiseInr(200050), '₹2,000.50');
  assert.equal(formatPaiseInr(123456789), '₹12,34,567.89');
  assert.equal(formatPaiseInr(-50005), '-₹500.05');
  assert.equal(periodFromDate('2026-11-30T23:59:59Z'), '2026-11');
  assert.throws(() => rupeesToPaise(-1));
  assert.throws(() => paiseToRupees(10.5));
});

// =============================================================================
// 4. Offer & bundle tests
// =============================================================================

test('offers: fixed amount discount is capped at base amount and never produces negative payable', () => {
  const offer = makeOffer({ offerType: 'fixed', discountPaise: 500000 }); // ₹5,000 off
  const quote = calculateFeeQuote({
    monthlyFeePaise: 200000, // ₹2,000
    selectedPeriods: ['2026-11'],
    offer,
    todayIso: '2026-11-05',
  });

  assert.equal(quote.basePaise, 200000);
  assert.equal(quote.discountPaise, 200000);
  assert.equal(quote.payablePaise, 0);
  assert.equal(quote.appliedOffer?.id, offer.id);
  assert.equal(quote.rejectionReason, null);
});

test('offers: percentage discount uses basis points (bps) with integer floor rounding', () => {
  const offer = makeOffer({
    offerType: 'percentage',
    discountBps: 1250, // 12.50%
    discountPaise: 0,
  });
  const quote = calculateFeeQuote({
    monthlyFeePaise: 199999, // odd paise
    selectedPeriods: ['2026-11'],
    offer,
    todayIso: '2026-11-05',
  });

  // floor(199999 * 1250 / 10000) = floor(24999.875) = 24999
  assert.equal(quote.discountPaise, 24999);
  assert.equal(quote.payablePaise, 175000);
});

test('offers: student-specific offer eligible ONLY for target student and excluded when publicOnly', () => {
  const offer = makeOffer({
    scope: 'student',
    isPublic: false,
    targetStudentIds: ['stu_special'],
  });

  assert.equal(
    isOfferEligible(offer, {
      todayIso: '2026-11-05',
      selectedPeriods: ['2026-11'],
      studentId: 'stu_special',
    }).eligible,
    true
  );

  assert.equal(
    isOfferEligible(offer, {
      todayIso: '2026-11-05',
      selectedPeriods: ['2026-11'],
      studentId: 'stu_other',
    }).eligible,
    false
  );

  assert.equal(
    isOfferEligible(offer, {
      todayIso: '2026-11-05',
      selectedPeriods: ['2026-11'],
      studentId: 'stu_special',
      publicOnly: true,
    }).eligible,
    false
  );
});

test('offers: class-specific offer eligible ONLY for target class(es)', () => {
  const offer = makeOffer({
    scope: 'class',
    targetClassNames: ['Class 10', 'Class 12'],
  });

  assert.equal(
    isOfferEligible(offer, {
      todayIso: '2026-11-05',
      selectedPeriods: ['2026-11'],
      className: ' class 10 ',
    }).eligible,
    true
  );

  assert.equal(
    isOfferEligible(offer, {
      todayIso: '2026-11-05',
      selectedPeriods: ['2026-11'],
      className: 'Class 9',
    }).eligible,
    false
  );
});

test('offers: expired, inactive, not-yet-started, and redemption-limit offers are rejected', () => {
  const baseCtx = { todayIso: '2026-11-05', selectedPeriods: ['2026-11'] };

  assert.equal(isOfferEligible(makeOffer({ isActive: false }), baseCtx).eligible, false);
  assert.equal(isOfferEligible(makeOffer({ expiryDate: '2026-11-04' }), baseCtx).eligible, false);
  assert.equal(isOfferEligible(makeOffer({ startDate: '2026-11-06' }), baseCtx).eligible, false);
  assert.equal(
    isOfferEligible(makeOffer({ maxRedemptions: 5, redemptionsCount: 5 }), baseCtx).eligible,
    false
  );
  assert.equal(
    isOfferEligible(makeOffer({ maxRedemptions: 5, redemptionsCount: 4 }), baseCtx).eligible,
    true
  );
});

test('offers: bundle discounts (3mo ₹6,000->₹5,500; 6mo ₹12,000->₹10,500; 12mo ₹24,000->₹20,000)', () => {
  const bundle3 = makeOffer({
    id: 'b3',
    code: 'BUNDLE3',
    offerType: 'bundle',
    bundleMonths: 3,
    bundleTotalPaise: 550000,
    discountPaise: 0,
  });
  const q3 = calculateFeeQuote({
    monthlyFeePaise: 200000,
    selectedPeriods: ['2026-11', '2026-12', '2027-01'],
    offer: bundle3,
    todayIso: '2026-11-01',
  });
  assert.equal(q3.basePaise, 600000);
  assert.equal(q3.discountPaise, 50000);
  assert.equal(q3.payablePaise, 550000);

  const bundle6 = makeOffer({
    id: 'b6',
    code: 'BUNDLE6',
    offerType: 'bundle',
    bundleMonths: 6,
    bundleTotalPaise: 1050000,
    discountPaise: 0,
  });
  const q6 = calculateFeeQuote({
    monthlyFeePaise: 200000,
    selectedPeriods: listPeriodsBetween('2026-11', '2027-04'),
    offer: bundle6,
    todayIso: '2026-11-01',
  });
  assert.equal(q6.basePaise, 1200000);
  assert.equal(q6.discountPaise, 150000);
  assert.equal(q6.payablePaise, 1050000);

  const bundle12 = makeOffer({
    id: 'b12',
    code: 'BUNDLE12',
    offerType: 'bundle',
    bundleMonths: 12,
    bundleTotalPaise: 2000000,
    discountPaise: 0,
  });
  const q12 = calculateFeeQuote({
    monthlyFeePaise: 200000,
    selectedPeriods: listPeriodsBetween('2026-11', '2027-10'),
    offer: bundle12,
    todayIso: '2026-11-01',
  });
  assert.equal(q12.basePaise, 2400000);
  assert.equal(q12.discountPaise, 400000);
  assert.equal(q12.payablePaise, 2000000);

  // Fewer months than bundleMonths -> rejected with no discount
  const qShort = calculateFeeQuote({
    monthlyFeePaise: 200000,
    selectedPeriods: ['2026-11', '2026-12'],
    offer: bundle3,
    todayIso: '2026-11-01',
  });
  assert.equal(qShort.appliedOffer, null);
  assert.equal(qShort.discountPaise, 0);
  assert.equal(qShort.payablePaise, 400000);
  assert.ok(qShort.rejectionReason);
});

test('offers: duplicate offer redemption prevented via alreadyRedeemedOfferIds', () => {
  const offer = makeOffer({ id: 'ofr_once' });

  const withArray = isOfferEligible(offer, {
    todayIso: '2026-11-05',
    selectedPeriods: ['2026-11'],
    alreadyRedeemedOfferIds: ['ofr_once'],
  });
  assert.equal(withArray.eligible, false);

  const withSet = calculateFeeQuote({
    monthlyFeePaise: 200000,
    selectedPeriods: ['2026-11'],
    offer,
    todayIso: '2026-11-05',
    alreadyRedeemedOfferIds: new Set(['ofr_once']),
  });
  assert.equal(withSet.appliedOffer, null);
  assert.equal(withSet.discountPaise, 0);
  assert.equal(withSet.payablePaise, 200000);
  assert.match(withSet.rejectionReason || '', /already been redeemed/i);
});

// =============================================================================
// 5. Migration & API contract sanity checks
// =============================================================================

test('migration 0012: defines all tables, RLS, bigint money columns, unique constraints, append-only triggers, and SECURITY DEFINER RPCs', () => {
  const sqlPath = path.join(REPO_ROOT, 'supabase', 'migrations', '0012_fee_management_system.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  const requiredTables = [
    'billing_settings',
    'student_fee_enrollments',
    'fee_offers',
    'fee_invoices',
    'fee_payment_submissions',
    'fee_payment_allocations',
    'fee_receipts',
    'fee_offer_redemptions',
    'fee_ledger_entries',
    'billing_audit_logs',
  ];
  for (const table of requiredTables) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}\\b`), `missing table ${table}`);
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security;`), `missing RLS on ${table}`);
  }

  // Integer bigint money columns with non-negative checks
  for (const col of [
    'late_fee_paise bigint not null default 0 check \\(late_fee_paise >= 0\\)',
    'monthly_fee_paise bigint not null default 0 check \\(monthly_fee_paise >= 0\\)',
    'discount_paise bigint not null default 0 check \\(discount_paise >= 0\\)',
    'amount_due_paise bigint not null default 0 check \\(amount_due_paise >= 0\\)',
    'amount_paid_paise bigint not null default 0 check \\(amount_paid_paise >= 0\\)',
    'submitted_amount_paise bigint not null default 0 check \\(submitted_amount_paise >= 0\\)',
    'allocated_paise bigint not null default 0 check \\(allocated_paise >= 0\\)',
    'amount_paise bigint not null default 0 check \\(amount_paise >= 0\\)',
    'bundle_total_paise bigint not null default 0 check \\(bundle_total_paise >= 0\\)',
  ]) {
    assert.match(sql, new RegExp(col), `missing bigint money constraint: ${col}`);
  }

  // Key unique constraints
  for (const uniq of [
    'unique \\(school_id, student_id\\)',
    'unique \\(school_id, code\\)',
    'unique \\(school_id, student_id, billing_period\\)',
    'unique \\(school_id, idempotency_key\\)',
    'unique \\(submission_id, invoice_id\\)',
    'unique \\(school_id, receipt_number\\)',
    'unique \\(submission_id\\)',
    'unique \\(offer_id, submission_id\\)',
  ]) {
    assert.match(sql, new RegExp(uniq), `missing unique constraint: ${uniq}`);
  }

  // Append-only triggers
  assert.match(sql, /trg_prevent_fee_ledger_mutation/);
  assert.match(sql, /trg_prevent_billing_audit_mutation/);

  // SECURITY DEFINER RPCs locked to service_role with pinned search_path
  for (const fn of [
    'next_receipt_number',
    'generate_monthly_invoices',
    'verify_payment_submission',
    'reject_payment_submission',
  ]) {
    assert.match(sql, new RegExp(`create or replace function public\\.${fn}\\(`), `missing RPC ${fn}`);
    assert.match(sql, new RegExp(`revoke execute on function public\\.${fn}\\([^)]*\\) from public, anon, authenticated;`), `missing revoke on ${fn}`);
    assert.match(sql, new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to service_role;`), `missing grant on ${fn}`);
  }
  assert.match(sql, /security definer/);
  assert.match(sql, /set search_path = public, pg_temp/);
});

test('vercel.json: configures monthly billing cron schedule', () => {
  const vercelPath = path.join(REPO_ROOT, 'vercel.json');
  const parsed = JSON.parse(fs.readFileSync(vercelPath, 'utf8')) as {
    crons?: { path: string; schedule: string }[];
  };
  assert.ok(Array.isArray(parsed.crons), 'vercel.json must define crons array');
  const billingCron = parsed.crons!.find((c) => c.path === '/api/cron/monthly-billing');
  assert.ok(billingCron, 'missing /api/cron/monthly-billing cron entry');
  assert.equal(billingCron!.schedule, '0 0 1 * *');
});
