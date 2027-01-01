import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLEARABLE_FIELDS_BY_COLLECTION, mergePreservingUnknownFields, newRecordId } from '../src/lib/erpHelpers';

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

test('newRecordId is collision-resistant and keeps prefix', () => {
  const ids = new Set(Array.from({ length: 1000 }, () => newRecordId('ntc')));
  assert.equal(ids.size, 1000);
  for (const id of ids) assert.match(id, /^ntc-[0-9a-f-]{36}$/);
  assert.match(newRecordId(''), /^rec-/);
});

test('mergePreservingUnknownFields keeps unknown fields, incoming wins incl null', () => {
  const prev = { id: 'x', title: 'Old', futureWebField: { a: 1 }, photoUrl: 'u' };
  const merged = mergePreservingUnknownFields(prev, { id: 'x', title: 'New', photoUrl: null });
  assert.equal(merged.title, 'New');
  assert.deepEqual((merged as Record<string, unknown>).futureWebField, { a: 1 });
  assert.equal(merged.photoUrl, null);
  assert.deepEqual(mergePreservingUnknownFields(null, { id: 'y' }), { id: 'y' });
});

test('server upsert merges unknown fields for every collection', () => {
  const route = read('src/app/api/uat/erp/route.ts');
  assert.match(route, /mergePreservingUnknownFields\(\s*previousById\.get\(String\(rec\.id\)\)/);
  assert.doesNotMatch(route, /includes\(body\.collection\)\) \{\s*\n\s*const prevRes/);
});

test('web billing counter respects inventoryEnabled toggle', () => {
  const billing = read('src/components/erp/BillingCounterModule.tsx');
  assert.match(billing, /inventoryEnabled = false/);
  assert.match(billing, /const sellableItems = !inventoryEnabled\s*\? \[\]/);
  assert.match(billing, /\{inventoryEnabled && \(/);
  assert.match(billing, /inventoryEnabled \? selectedSkus\.map/);
  const portal = read('src/components/PortalWorkspace.tsx');
  assert.match(portal, /inventoryEnabled=\{props\.settings\.websiteConfig\?\.inventoryEnabled === true\}/);
});

test('android notices support edit, channel and schedule', () => {
  const vm = read('android/app/src/main/java/com/successsarthi/app/ui/state/SarthiViewModel.kt');
  assert.match(vm, /channel: String = "portal_push"/);
  assert.match(vm, /existingId: String\? = null/);
  assert.match(vm, /Scheduled time must be in the future/);
  assert.match(vm, /id = existing\?\.id \?: newRecordId\("ntc"\)/);
  const ui = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffErpModules.kt');
  assert.match(ui, /Delivery Channel/);
  assert.match(ui, /Save Notice Changes/);
  assert.match(ui, /tenantIdLockedForProduction/);
});

test('android admissions document open, class capacity and staff parity fields', () => {
  const people = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffPeopleModule.kt');
  assert.match(people, /View Document:/);
  assert.match(people, /presignDownloadUrl\(docKey\)/);
  assert.match(people, /Capacity \(blank = Unlimited\)/);
  assert.match(people, /Co-teachers \/ Managers/);
  assert.match(people, /Monthly Salary/);
  assert.match(people, /Granted ERP Modules/);
  assert.match(people, /Staff Leave Requests/);
  assert.match(people, /Salary Payslip/);
});

test('android builder has colour presets and live preview', () => {
  const cms = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffCmsModule.kt');
  assert.match(cms, /Theme Colours & Preview/);
  assert.match(cms, /BuilderColourPresets/);
  assert.match(cms, /primaryColor = hex/);
  assert.match(cms, /accentColor = hex/);
});

test('client record ids no longer use bare millisecond timestamps on key creates', () => {
  for (const rel of [
    'src/components/erp/PeopleClassesModule.tsx',
    'src/components/erp/OperationsModule.tsx',
    'src/components/erp/CmsManagerModule.tsx',
    'src/components/erp/BillingCounterModule.tsx',
  ]) {
    assert.doesNotMatch(read(rel), /id: `[a-z]+-\$\{Date\.now\(\)\}`/, rel);
  }
  const vm = read('android/app/src/main/java/com/successsarthi/app/ui/state/SarthiViewModel.kt');
  assert.doesNotMatch(vm, /id = "[a-z]+_\$\{System\.currentTimeMillis\(\)\}"/);
});

test('clearable fields are not resurrected, tenant id locked, fee reminders deterministic', () => {
  const merged = mergePreservingUnknownFields(
    { id: 's1', photoUrl: 'old', futureField: 1 },
    { id: 's1' },
    CLEARABLE_FIELDS_BY_COLLECTION.students
  ) as Record<string, unknown>;
  assert.equal('photoUrl' in merged, false);
  assert.equal(merged.futureField, 1);
  const settings = read('src/components/erp/CloudStorageSettings.tsx');
  assert.doesNotMatch(settings, /Unlock ID Edit/);
  assert.match(settings, /Tenant School ID is fixed/);
  const ops = read('src/components/erp/OperationsModule.tsx');
  assert.match(ops, /id: `nt-fee-\$\{stu\.id\}-\$\{period\}`/);
  const route = read('src/app/api/uat/erp/route.ts');
  assert.match(route, /Could not load existing records for safe update/);
});
