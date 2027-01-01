import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  isoDateSchema,
  isoMonthSchema,
  optionalNumberSchema,
  parseOptionalNumber,
  requiredNumberSchema,
  validateNumericDraft,
} from '../src/lib/forms/formValidation';
import { planAdminChangeNotifications } from '../src/lib/notifications/adminChanges';

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

function walk(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const rel = join(dir, name);
    return statSync(join(root, rel)).isDirectory() ? walk(rel) : [rel];
  });
}

test('empty, null and intentional zero stay distinct', () => {
  assert.equal(optionalNumberSchema.parse(''), null);
  assert.equal(optionalNumberSchema.parse(null), null);
  assert.equal(optionalNumberSchema.parse(undefined), null);
  assert.equal(optionalNumberSchema.parse('0'), 0);
  assert.equal(optionalNumberSchema.parse(0), 0);
  assert.equal(requiredNumberSchema.parse('0'), 0);
  assert.equal(requiredNumberSchema.safeParse('').success, false);
  assert.equal(parseOptionalNumber(''), null);
  assert.equal(parseOptionalNumber('0'), 0);
  assert.equal(validateNumericDraft('', { required: true, min: 0 }), 'This field is required');
  assert.equal(validateNumericDraft('0', { required: true, min: 0 }), null);
  assert.equal(validateNumericDraft('1.5', { required: true, allowDecimal: false }), 'Enter a whole number');
  assert.equal(validateNumericDraft('-1', { required: true, min: 0 }), 'Enter zero or a positive number');
});

test('date and month schemas reject impossible values', () => {
  assert.equal(isoDateSchema.safeParse('2027-02-29').success, false);
  assert.equal(isoDateSchema.safeParse('2028-02-29').success, true);
  assert.equal(isoMonthSchema.safeParse('2027-13').success, false);
  assert.equal(isoMonthSchema.safeParse('2027-12').success, true);
});

test('web uses shared premium date and number controls, not native date/number inputs', () => {
  const offenders = walk('src')
    .filter((file) => file.endsWith('.tsx') && !file.endsWith('src/components/ui/FormControls.tsx'))
    .filter((file) => /type="(?:date|datetime-local|month|number)"/.test(read(file)));
  assert.deepEqual(offenders, []);
  const controls = read('src/components/ui/FormControls.tsx');
  assert.match(controls, /react-aria-components/);
  assert.match(controls, /CalendarStateContext/);
  assert.match(controls, /h-11 w-11/);
  assert.match(controls, /No time is assumed/);
  assert.doesNotMatch(controls, /09:00/);
});

test('known automatic-default numeric conversions are removed from edited web forms', () => {
  const files = [
    'src/components/erp/CloudStorageSettings.tsx',
    'src/components/erp/FeeManagementSubTabs.tsx',
    'src/components/erp/OperationsModule.tsx',
    'src/components/erp/PeopleClassesModule.tsx',
  ];
  for (const file of files) {
    assert.doesNotMatch(read(file), /Number\(e\.target\.value\) \|\| (?:0|1|10|100)/, file);
  }
});

test('user-facing audit activity is removed while backend audit remains', () => {
  const portal = read('src/components/PortalWorkspace.tsx');
  const operations = read('src/components/erp/OperationsModule.tsx');
  assert.doesNotMatch(portal, /Recent Audit Activity/);
  assert.doesNotMatch(portal, /Users, Audit & Alerts/);
  assert.doesNotMatch(operations, /Users, Audit & Alerts/);
  assert.match(portal, /Users & Notifications/);
  assert.match(operations, /Users & Notifications/);
  // Internal audit creation/security surfaces are intentionally preserved.
  assert.match(read('src/app/api/uat/erp/route.ts'), /audit/i);
});

test('Android Student Directory actions cannot squeeze Reset Password', () => {
  const people = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffPeopleModule.kt');
  assert.match(people, /Column\(verticalArrangement = Arrangement\.spacedBy\(8\.dp\)\)/);
  assert.match(people, /Text\("Certificate", maxLines = 1, softWrap = false\)/);
  assert.match(people, /Text\("Reset Password", maxLines = 1, softWrap = false\)/);
  assert.match(people, /Modifier\.weight\(1f\)\.heightIn\(min = 48\.dp\)/);
});

test('admin change planner excludes actor, dedupes recipients and hides sensitive values', () => {
  const directory = {
    profiles: [
      { userId: 'admin-a', email: 'a@example.test', displayName: 'Admin A', role: 'owner', approvalStatus: 'approved' },
      { userId: 'admin-b', email: 'b@example.test', displayName: 'Admin B', role: 'executive', approvalStatus: 'approved' },
      { userId: 'admin-b', email: 'b@example.test', displayName: 'Admin B duplicate', role: 'executive', approvalStatus: 'approved' },
      { userId: 'teacher-a', email: 't@example.test', displayName: 'Teacher A', role: 'teacher', approvalStatus: 'approved' },
    ],
    students: [],
    staff: [],
    classes: [],
  } as never;
  const dispatches = planAdminChangeNotifications({
    collection: 'students',
    previous: { id: 'stu-1', name: 'Asha', className: 'Grade 5', guardianPhone: '9999999999' },
    record: { id: 'stu-1', name: 'Asha', className: 'Grade 6', guardianPhone: '8888888888' },
    actorId: 'admin-a',
    actorName: 'Admin A',
    directory,
    mutationAt: '2027-01-02T10:15:00.000Z',
  } as never);
  assert.ok(dispatches.length > 0);
  const recipientIds = dispatches.flatMap((dispatch) => dispatch.recipients.map((recipient) => recipient.recipientId));
  assert.equal(recipientIds.includes('admin-a'), false);
  assert.equal(new Set(recipientIds).size, recipientIds.length);
  const text = JSON.stringify(dispatches);
  assert.doesNotMatch(text, /9999999999|8888888888/);
  assert.match(text, /Admin A/);
});

test('responsive form standards are global and touch-safe', () => {
  const css = read('src/app/globals.css');
  assert.match(css, /Shared form and responsive standards/);
  assert.match(css, /min-height: 2\.75rem/);
  assert.match(css, /max-width: calc\(100vw - 1\.5rem\)/);
  assert.match(css, /font-size: 16px/);
});
