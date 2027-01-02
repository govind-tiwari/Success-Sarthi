import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { friendlyMonthLabel, validatePhoneValue } from '../src/components/ui/FormControls';

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');

test('screenshot phone: India only fixed +91 on web and Android, no dropdown', () => {
  const web = read('src/components/ui/FormControls.tsx');
  assert.doesNotMatch(web, /\+971|\+44|USA\/Canada|Country code/);
  assert.match(web, />\+91<\/span>/);
  assert.match(web, /block min-w-0 flex-1/);
  assert.equal(validatePhoneValue('+91 98765 43210'), null);
  assert.equal(validatePhoneValue('+44 7700 900123'), 'Only Indian +91 mobile numbers are supported');
  const android = read('android/app/src/main/java/com/successsarthi/app/ui/components/FormControls.kt');
  assert.doesNotMatch(android, /\+971|\+44|Change country code/);
  assert.match(android, /prefix = \{ Text\("\+91"\) \}/);
  assert.match(android, /Only Indian \+91 mobile numbers are supported/);
  assert.doesNotMatch(read('src/components/erp/PeopleClassesModule.tsx'), /\(alternate\)/);
});

test('screenshot date: month displays Jan 2027 and stores YYYY-MM on both platforms', () => {
  assert.equal(friendlyMonthLabel('2027-01'), 'Jan 2027');
  assert.equal(friendlyMonthLabel('2026-12'), 'Dec 2026');
  const web = read('src/components/ui/FormControls.tsx');
  assert.match(web, /MONTH_SHORT_NAMES/);
  assert.match(web, /Choose month/);
  assert.match(web, /This month/);
  assert.match(web, /parsedMaxDate\.add\(\{ months: 1 \}\)\.subtract\(\{ days: 1 \}\)/);
  const android = read('android/app/src/main/java/com/successsarthi/app/ui/components/FormControls.kt');
  assert.match(android, /fun friendlyMonthLabel/);
  assert.match(android, /value = friendly \?: value/);
  assert.match(android, /monthLastDayIso/);
});

test('screenshot logs: ordinary outbox/template log UI removed, backend preserved', () => {
  const web = read('src/components/erp/OperationsModule.tsx');
  assert.doesNotMatch(web, /Notification Outbox|Template:|opted-in/);
  assert.match(web, /Edit notice/);
  const android = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffErpModules.kt');
  assert.doesNotMatch(android, /Outbox \(|No Outbox Entries|Notifications \(.*to review/);
  assert.match(read('src/app/api/admin/notifications/retry/route.ts'), /notification_outbox|retry/i);
});

test('screenshot billing alignment: responsive allocation and payment mode', () => {
  const allocation = read('src/components/erp/FeeLedgerPanel.tsx');
  assert.match(allocation, /friendlyMonthLabel\(row\.period\)/);
  assert.match(allocation, /grid-cols-1/);
  assert.doesNotMatch(allocation, /w-36.*due|₹ for this month/);
  const billing = read('src/components/erp/BillingCounterModule.tsx');
  assert.match(billing, /min-\[420px\]:grid-cols-2 xl:grid-cols-4/);
  assert.match(billing, /<option value="razorpay">Razorpay<\/option>/);
  assert.doesNotMatch(billing, /Razorpay \(Manual Ref \/ Verify\)/);
});
