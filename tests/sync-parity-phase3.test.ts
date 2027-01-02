import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

// Allow importing modules that guard with `import 'server-only'` under tsx --test.
// This is a test-only stub; no production behaviour is changed.
const require = createRequire(import.meta.url);
const serverOnlyPath = require.resolve('server-only');
require.cache[serverOnlyPath] = {
  id: serverOnlyPath,
  filename: serverOnlyPath,
  loaded: true,
  exports: {},
} as NodeModule;

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

test('notice channel plan respects portal_push, whatsapp, both and unknown defaults', async () => {
  const { planNoticeChannels } = await import('../src/lib/server/noticeDispatch');
  assert.deepEqual(planNoticeChannels('portal_push'), { push: true, whatsapp: false });
  assert.deepEqual(planNoticeChannels('whatsapp'), { push: false, whatsapp: true });
  assert.deepEqual(planNoticeChannels('both'), { push: true, whatsapp: true });
  assert.deepEqual(planNoticeChannels(''), { push: true, whatsapp: false });
  assert.deepEqual(planNoticeChannels(undefined), { push: true, whatsapp: false });
  assert.deepEqual(planNoticeChannels('something-else'), { push: true, whatsapp: false });
});

test('notice schedule parsing treats naive wall clock as Asia/Kolkata and honours offsets', async () => {
  const { parseNoticeScheduleMs, isNoticeDue } = await import('../src/lib/server/noticeDispatch');
  // 2027-01-02 09:00 IST == 2027-01-02T03:30:00Z
  assert.equal(parseNoticeScheduleMs('2027-01-02 09:00'), Date.parse('2027-01-02T03:30:00Z'));
  assert.equal(parseNoticeScheduleMs('2027-01-02T09:00:00+05:30'), Date.parse('2027-01-02T03:30:00Z'));
  assert.equal(parseNoticeScheduleMs('2027-01-02T03:30:00Z'), Date.parse('2027-01-02T03:30:00Z'));
  assert.equal(parseNoticeScheduleMs(''), null);
  assert.equal(parseNoticeScheduleMs('not-a-date'), null);

  const dueMs = Date.parse('2027-01-02T03:30:00Z');
  assert.equal(isNoticeDue({ status: 'scheduled', scheduledAt: '2027-01-02 09:00' }, dueMs), true);
  assert.equal(isNoticeDue({ status: 'scheduled', scheduledAt: '2027-01-02 09:00' }, dueMs - 1), false);
  assert.equal(isNoticeDue({ status: 'sent', scheduledAt: '2027-01-02 09:00' }, dueMs + 1000), false);
});

test('due notice claim is guarded so only the claim winner dispatches (source contract)', () => {
  const dispatch = read('src/lib/server/noticeDispatch.ts');
  assert.match(dispatch, /\.eq\('data->>status', item\.kind === 'due' \? 'scheduled' : 'sent'\)/);
  assert.match(dispatch, /claimedRows\.length === 0/);
  assert.match(dispatch, /status: 'skipped_unconfigured'/);
  assert.match(dispatch, /notice:\$\{notice\.id\}:whatsapp:/);
  assert.doesNotMatch(dispatch, /status: 'sent'[\s\S]{0,200}whatsapp/i);
  const cron = read('src/app/api/cron/notices/route.ts');
  assert.match(cron, /CRON_SECRET/);
  assert.match(cron, /processDueScheduledNotices/);
  const migration = read('supabase/migrations/0015_whatsapp_outbox_channel.sql');
  assert.match(migration, /whatsapp/);
  assert.match(migration, /notification_outbox_channel_check/);
});

test('web gateway verification is pending-first, authenticated and Razorpay-only', () => {
  const billing = read('src/components/erp/BillingCounterModule.tsx');
  assert.match(billing, /eventId: paymentId/);
  assert.match(billing, /Authorization: `Bearer \$\{token\}`/);
  assert.match(billing, /Cashfree verification is not configured/);
  assert.match(billing, /manual_ref_/);
  const verify = read('src/app/api/payments/verify/route.ts');
  assert.match(verify, /canWriteCollection\(.*'bills'\)/s);
  assert.match(verify, /eventId.*paymentId|paymentId.*eventId/s);
  assert.match(verify, /409/);
});

test('android billing counter adjusts feeDue and stock with transition guards', () => {
  const vm = read('android/app/src/main/java/com/successsarthi/app/ui/state/SarthiViewModel.kt');
  assert.match(vm, /fun createCounterBill\(/);
  assert.match(vm, /inventoryEnabled/);
  assert.match(vm, /feeDue/);
  assert.match(vm, /pending.*paid|\"pending\" -> \"paid\"/s);
  assert.match(vm, /fun deleteBill\(/);
  assert.match(vm, /val billId = \"bill_\" \+ idempotencyKey/);
  const ui = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffErpModules.kt');
  assert.match(ui, /Discount/);
  assert.match(ui, /Late Fee|Late fee/);
  assert.match(ui, /Share \/ Print|Share\/Print|CSV/);
});

test('snapshot bounds, ETag and compare-and-swap are backward compatible', () => {
  const route = read('src/app/api/uat/erp/route.ts');
  assert.match(route, /snapshotMeta/);
  assert.match(route, /truncated/);
  assert.match(route, /If-None-Match|if-none-match/i);
  assert.match(route, /304/);
  assert.match(route, /baseRevisions/);
  assert.match(route, /409/);
  assert.match(route, /_revision/);
  const adapter = read('src/lib/backend/providers/supabase/adapter.ts');
  assert.match(adapter, /If-None-Match|if-none-match/i);
  assert.match(adapter, /baseRevisions/);
});

test('admission and gallery duplicate hardening uses deterministic ids', () => {
  const route = read('src/app/api/uat/erp/route.ts');
  assert.match(route, /adm_\$\{/);
  assert.match(route, /duplicate: true/);
  const cms = read('src/components/erp/CmsManagerModule.tsx');
  assert.match(cms, /cnt_gallery_/);
  const vm = read('android/app/src/main/java/com/successsarthi/app/ui/state/SarthiViewModel.kt');
  assert.match(vm, /cms_gallery_/);
});

test('android admin users, backend retry API, role preview, CSV import and certificates', () => {
  const modules = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffErpModules.kt');
  assert.doesNotMatch(modules, /Outbox \(|No Outbox Entries/);
  assert.match(modules, /Users \(\$\{adminConsole\.users\.size\}\)/);
  assert.match(modules, /Suspend/);
  const repo = read('android/app/src/main/java/com/successsarthi/app/data/repository/UatApiRepository.kt');
  assert.match(repo, /\/api\/admin\/notifications\/retry/);
  const screen = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffErpScreen.kt');
  assert.match(screen, /Preview as/);
  assert.match(screen, /isReadOnlyPreview/);
  assert.match(screen, /Exit role preview/);
  const vm = read('android/app/src/main/java/com/successsarthi/app/ui/state/SarthiViewModel.kt');
  assert.match(vm, /fun importStudentsCsv\(/);
  assert.match(vm, /CSV import aborted \(no IDs consumed\)/);
  assert.match(vm, /BULK_IMPORT_STUDENTS/);
  const people = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffPeopleModule.kt');
  assert.match(people, /Import CSV/);
  assert.match(people, /Import Students from CSV\?/);
  assert.match(people, /Bonafide/);
  assert.match(people, /Share \/ Print/);
});
