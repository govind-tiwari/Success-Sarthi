import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  allocateVerifiedPayment,
  buildSkippedSmsOutboxRecord,
  computeOpeningAndAdjustmentBalancePaise,
  defaultHomeworkDueDate,
  isHomeworkPastDue,
  isValidPhoneNumber,
  normalizeAcademicTable,
  normalizeAndDedupePhones,
  previousPeriod,
  SMS_UNCONFIGURED_ERROR,
} from '../src/lib/fees/engine';
import type { FeeLedgerEntry } from '../src/types/erp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

// =============================================================================
// 1. Phone validation & deduplication
// =============================================================================

test('phones: validates Indian and international phone formats and rejects invalid values', () => {
  assert.equal(isValidPhoneNumber('9876543210'), true);
  assert.equal(isValidPhoneNumber('+91 98765 43210'), true);
  assert.equal(isValidPhoneNumber('098765-43210'), true);
  assert.equal(isValidPhoneNumber('+1 (415) 555-2671'), true);
  assert.equal(isValidPhoneNumber('919876543210'), true);

  assert.equal(isValidPhoneNumber(''), false);
  assert.equal(isValidPhoneNumber('12345'), false);
  assert.equal(isValidPhoneNumber('9876543210123456'), false); // 16 digits
  assert.equal(isValidPhoneNumber('98765abc10'), false);
  assert.equal(isValidPhoneNumber('not-a-phone'), false);
  assert.equal(isValidPhoneNumber('+91-98765@43210'), false);
});

test('phones: normalizes formatting and deduplicates +91 / leading-0 / exact duplicates in order', () => {
  const result = normalizeAndDedupePhones([
    '  +91 98765-43210  ',
    '9876543210',
    '09876543210',
    'invalid',
    '(912) 345-6789',
    '9123456789',
    '+1 415 555 2671',
    '123',
  ]);

  assert.deepEqual(result, ['+919876543210', '9123456789', '+14155552671']);
});

test('phones: empty input returns empty array', () => {
  assert.deepEqual(normalizeAndDedupePhones([]), []);
  assert.deepEqual(normalizeAndDedupePhones(['', '   ', 'abc']), []);
});

// =============================================================================
// 2. Academic spreadsheet table normalization
// =============================================================================

test('academics: normalizes 3+ column timetable tables, pads short rows, drops blank rows and empty columns', () => {
  const normalized = normalizeAcademicTable(
    [' Day ', ' Time ', ' ', ' Subject ', ' Room '],
    [
      ['Mon', '09:00 AM', '', 'Mathematics', '101', 'extra-ignored-if-no-header'],
      ['   ', '   ', '', '   ', '   '],
      ['Tue', '10:00 AM', '', 'Science'],
    ]
  );

  // Column index 2 is blank everywhere -> dropped. Index 5 has cell data -> preserved cleanly.
  assert.deepEqual(normalized.tableColumns, ['Day', 'Time', 'Subject', 'Room', 'Column 6']);
  assert.deepEqual(normalized.tableRows, [
    ['Mon', '09:00 AM', 'Mathematics', '101', 'extra-ignored-if-no-header'],
    ['Tue', '10:00 AM', 'Science', '', ''],
  ]);
});

test('academics: empty or all-blank table normalizes cleanly to empty arrays', () => {
  assert.deepEqual(normalizeAcademicTable(undefined, undefined), {
    tableColumns: [],
    tableRows: [],
  });
  assert.deepEqual(normalizeAcademicTable([' ', ''], [['', ' ']]), {
    tableColumns: [],
    tableRows: [],
  });
});

test('academics: clean 3-column exam timetable preserves exact structure', () => {
  const normalized = normalizeAcademicTable(
    ['Date', 'Time', 'Subject'],
    [
      ['2027-03-10', '09:30 AM - 12:30 PM', 'Mathematics'],
      ['2027-03-12', '09:30 AM - 12:30 PM', 'English'],
    ]
  );
  assert.deepEqual(normalized.tableColumns, ['Date', 'Time', 'Subject']);
  assert.equal(normalized.tableRows.length, 2);
});

// =============================================================================
// 3. Homework default +1 day deadline & pastDue flag (never auto-hiding!)
// =============================================================================

test('homework: defaultHomeworkDueDate adds +1 calendar day across month, leap-year, and year rollovers', () => {
  assert.equal(defaultHomeworkDueDate('2026-11-10'), '2026-11-11');
  assert.equal(defaultHomeworkDueDate('2026-11-10T18:30:00.000Z'), '2026-11-11');
  assert.equal(defaultHomeworkDueDate('2026-01-31'), '2026-02-01');
  assert.equal(defaultHomeworkDueDate('2026-02-28'), '2026-03-01');
  assert.equal(defaultHomeworkDueDate('2028-02-28'), '2028-02-29'); // leap year
  assert.equal(defaultHomeworkDueDate('2028-02-29'), '2028-03-01');
  assert.equal(defaultHomeworkDueDate('2026-12-31'), '2027-01-01');
  assert.match(defaultHomeworkDueDate(), /^\d{4}-\d{2}-\d{2}$/);
});

test('homework: isHomeworkPastDue flags only past-due homework without affecting timetables or exams', () => {
  assert.equal(isHomeworkPastDue({ kind: 'homework', dueDate: '2026-11-09' }, '2026-11-10'), true);
  assert.equal(isHomeworkPastDue({ kind: 'homework', dueDate: '2026-11-10' }, '2026-11-10'), false);
  assert.equal(isHomeworkPastDue({ kind: 'homework', dueDate: '2026-11-11' }, '2026-11-10'), false);
  assert.equal(isHomeworkPastDue({ kind: 'homework' }, '2026-11-10'), false);
  assert.equal(isHomeworkPastDue({ kind: 'timetable', dueDate: '2026-01-01' }, '2026-11-10'), false);
  assert.equal(isHomeworkPastDue({ kind: 'exam', dueDate: '2026-01-01' }, '2026-11-10'), false);
});

// =============================================================================
// 4. Admission opening balance & lump-sum adjustment math
// =============================================================================

test('admission: previousPeriod steps backward cleanly across year boundary', () => {
  assert.equal(previousPeriod('2026-11'), '2026-10');
  assert.equal(previousPeriod('2026-01'), '2025-12');
  assert.equal(previousPeriod('2027-03'), '2027-02');
});

test('admission: computeOpeningAndAdjustmentBalancePaise computes signed integer adjustment total and ignores other entry types', () => {
  const entries: Pick<FeeLedgerEntry, 'entryType' | 'direction' | 'amountPaise'>[] = [
    { entryType: 'adjustment', direction: 'debit', amountPaise: 500000 }, // opening balance ₹5,000
    { entryType: 'invoice_charge', direction: 'debit', amountPaise: 200000 }, // ignored
    { entryType: 'payment_verified', direction: 'credit', amountPaise: 300000 }, // ignored
    { entryType: 'adjustment', direction: 'debit', amountPaise: 150050 }, // +₹1,500.50 adjustment
    { entryType: 'discount_applied', direction: 'credit', amountPaise: 10000 }, // ignored
    { entryType: 'adjustment', direction: 'credit', amountPaise: 50025 }, // -₹500.25 waiver
    { entryType: 'advance_credit', direction: 'credit', amountPaise: 25000 }, // ignored
  ];

  // 500000 + 150050 - 50025 = 600025 paise (₹6,000.25)
  assert.equal(computeOpeningAndAdjustmentBalancePaise(entries), 600025);
  assert.equal(computeOpeningAndAdjustmentBalancePaise([]), 0);
});

test('admission: opening balance invoice using previousPeriod settles chronologically before monthly invoices', () => {
  const result = allocateVerifiedPayment({
    verifiedAmountPaise: 600000, // ₹6,000 lump-sum payment
    invoices: [
      { id: 'inv_nov', billingPeriod: '2026-11', amountDuePaise: 200000, amountPaidPaise: 0, status: 'unpaid' },
      { id: 'inv_open', billingPeriod: previousPeriod('2026-11'), amountDuePaise: 500000, amountPaidPaise: 0, status: 'unpaid' },
    ],
  });

  assert.deepEqual(result.allocations, [
    { invoiceId: 'inv_open', billingPeriod: '2026-10', allocatedPaise: 500000 },
    { invoiceId: 'inv_nov', billingPeriod: '2026-11', allocatedPaise: 100000 },
  ]);
  assert.equal(result.advanceCreditPaise, 0);
  const openInv = result.updatedInvoices.find((i) => i.id === 'inv_open');
  const novInv = result.updatedInvoices.find((i) => i.id === 'inv_nov');
  assert.equal(openInv?.status, 'paid');
  assert.equal(novInv?.status, 'partial');
  assert.equal(novInv?.amountPaidPaise, 100000);
});

// =============================================================================
// 5. Honest SMS unconfigured status
// =============================================================================

test('reminders: buildSkippedSmsOutboxRecord never fakes sent and records honest skipped_unconfigured details', () => {
  const row = buildSkippedSmsOutboxRecord({
    recipient: '+919876543210',
    studentId: 'stu_42',
    studentName: 'Aarav Sharma',
    message: 'Custom reminder: please pay ₹2,000.',
    periods: ['2026-11'],
    outstandingPaise: 200000,
  });

  assert.equal(row.channel, 'sms');
  assert.equal(row.status, 'skipped_unconfigured');
  assert.notEqual(row.status, 'sent' as string);
  assert.equal(row.attempts, 0);
  assert.equal(row.recipient, '+919876543210');
  assert.equal(row.last_error, SMS_UNCONFIGURED_ERROR);
  assert.match(row.last_error, /MSG91|Twilio|Fast2SMS|SNS/i);
  assert.equal(row.payload.message, 'Custom reminder: please pay ₹2,000.');
  assert.equal(row.payload.providerConfigured, false);
  assert.equal(row.payload.outstandingPaise, 200000);
});

// =============================================================================
// 6. Static DB constraint & route contract checks
// =============================================================================

test('migration 0014: expands notification_outbox channel check safely to include sms', () => {
  for (const rel of [
    path.join('supabase', 'migrations', '0014_sms_outbox_channel.sql'),
    path.join('migrations', '20270101000014_sms_outbox_channel.sql'),
  ]) {
    const sql = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
    const sqlWithoutComments = sql.replace(/--.*$/gm, '');
    assert.match(sqlWithoutComments, /notification_outbox_channel_check/);
    assert.match(sqlWithoutComments, /'email_resend',\s*'push_fcm',\s*'sms'/);
    assert.doesNotMatch(sqlWithoutComments, /\bdrop\s+table\b|\btruncate\b/i);
  }
});

test('routes contract: enroll uses YYYY-MM period (never OPENING), student PATCH is admin-gated & protects paid invoices, remind stays honest, student/me keeps past-due homework', () => {
  const enrollSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src', 'app', 'api', 'fees', 'admin', 'enroll', 'route.ts'),
    'utf8'
  );
  assert.match(enrollSrc, /record_fee_adjustment_v2/); // opening balance is non-month, no fake period
  assert.match(enrollSrc, /admissionType/);
  assert.match(enrollSrc, /openingBalancePaise/);
  assert.match(enrollSrc, /p_kind: 'opening_balance'/);
  assert.doesNotMatch(enrollSrc, /billing_period:\s*'OPENING'/);

  const studentAdminSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src', 'app', 'api', 'fees', 'admin', 'students', '[studentId]', 'route.ts'),
    'utf8'
  );
  assert.match(studentAdminSrc, /export async function PATCH/);
  assert.match(studentAdminSrc, /requireFeeAdmin/);
  assert.match(studentAdminSrc, /non-empty reason is required/i);
  assert.match(studentAdminSrc, /record_fee_adjustment_v2/); // adjustment never voids/resurrects an invoice

  const remindSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src', 'app', 'api', 'fees', 'admin', 'remind', 'route.ts'),
    'utf8'
  );
  assert.match(remindSrc, /dispatchSmsWithOutbox/);
  assert.match(remindSrc, /dispatchResendEmail/);
  assert.match(remindSrc, /escapeHtml/);
  assert.match(remindSrc, /skipped_unconfigured/);
  assert.match(remindSrc, /normalizeAndDedupePhones/);

  const studentMeSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src', 'app', 'api', 'auth', 'student', 'me', 'route.ts'),
    'utf8'
  );
  assert.match(studentMeSrc, /ac\.published !== false/);
  assert.match(studentMeSrc, /isHomeworkPastDue/);
  assert.match(studentMeSrc, /pastDue:/);
});
