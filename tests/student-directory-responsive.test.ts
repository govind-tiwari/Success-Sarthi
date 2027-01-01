import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { mergeAuthoritativeRecord, reconcileEditingDraft } from '../src/lib/snapshotMerge';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const people = () => read('src/components/erp/PeopleClassesModule.tsx');

test('student directory layout is container-driven, not viewport-squeezed', () => {
  const src = people();
  // Side-by-side only at xl: at lg the 7/12 pane is ~406px with a sidebar.
  assert.match(src, /grid grid-cols-1 gap-6 xl:grid-cols-12/);
  assert.match(src, /@container min-w-0 space-y-4 no-print xl:col-span-7/);
  assert.match(src, /min-w-0 rounded-lg border border-slate-200 bg-white p-4 sm:p-6 xl:col-span-5/);
  // Enrol grid: 1 -> 2 -> 3 tracks only when a track fits a full date field.
  assert.match(src, /grid grid-cols-1 gap-3 @min-\[30rem\]:grid-cols-2 @min-\[44rem\]:grid-cols-3/);
  assert.doesNotMatch(src, /grid grid-cols-2 gap-3 sm:grid-cols-3/);
  // Header tabs scroll at 320px instead of overflowing.
  assert.match(src, /max-w-full overflow-x-auto overscroll-x-contain/);
  assert.match(src, /tabClassName="shrink-0"/);
});

test('joining date and pending month get equal wide tracks', () => {
  const src = people();
  assert.match(src, /grid grid-cols-1 gap-3 @min-\[34rem\]:grid-cols-2/);
  assert.doesNotMatch(src, /sm:grid-cols-2 lg:grid-cols-4/);
  // Edit modal (max-w-2xl) must not use 3 tracks for date/month either.
  assert.match(src, /grid grid-cols-1 gap-3 sm:grid-cols-2/);
  assert.doesNotMatch(src, /grid grid-cols-1 gap-2\.5 sm:grid-cols-3/);
  // Labels reserve equal height so inputs align across the row.
  assert.match(src, /htmlFor="enroll-billing-date" className="flex min-h-8 items-end/);
  assert.match(src, /htmlFor="enroll-pending-month" className="flex min-h-8 items-end/);
});

test('premium date segments never wrap and icon buttons are 44px', () => {
  const controls = read('src/components/ui/FormControls.tsx');
  const css = read('src/app/globals.css');
  assert.match(controls, /premium-date-group/);
  assert.match(controls, /premium-date-segments/);
  assert.match(controls, /premium-date-segment/);
  assert.match(controls, /premium-date-icon-button/);
  assert.doesNotMatch(controls, /h-9 w-9 shrink-0 items-center justify-center rounded-full bg-\[#0F2942\]\/5/);
  assert.match(css, /\.premium-date-group \{[^}]*flex-wrap: nowrap/);
  assert.match(css, /\.premium-date-segments \{[^}]*white-space: nowrap/);
  assert.match(css, /\.premium-date-icon-button \{[^}]*width: 2\.75rem;[^}]*height: 2\.75rem/);
});

test('directory actions and search are 44px at every width', () => {
  const src = people();
  // No sub-44 overrides remain in the student directory / edit modal scope.
  assert.doesNotMatch(src, /min-h-\[36px\]/);
  assert.match(src, /min-h-\[44px\] w-full shrink-0 items-center justify-center gap-1\.5 whitespace-nowrap rounded-md bg-\[#0F2942\]/);
  for (const token of [
    'Import CSV',
    'Add Student',
    'Search students by name, ID, card, or parent',
    'ID Card & Certificate PDF',
    'Reset Password',
  ]) assert.ok(src.includes(token), token);
  assert.match(src, /inline-flex min-h-\[44px\] shrink-0 cursor-pointer items-center justify-center gap-1\.5 whitespace-nowrap[^"]*">\s*<Upload/);
  assert.match(src, /min-h-\[44px\] w-full min-w-0 rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3/);
  assert.match(src, /aria-label=\{`Certificate and ID card for \$\{s\.name\}`\}/);
  assert.match(src, /min-h-\[44px\] shrink-0 items-center justify-center gap-1\.5 whitespace-nowrap rounded border border-amber-300/);
  // Guardian phone is a tel field on a full track, not half of 320px.
  assert.match(src, /type="tel"\s+inputMode="tel"\s+autoComplete="tel"\s+aria-label="Primary Guardian Mobile Number"/);
  assert.match(src, /grid grid-cols-1 gap-2 @min-\[42rem\]:grid-cols-2/);
});

test('settings merge keeps unsaved fields and takes authoritative others', () => {
  const last = { schoolName: 'Old', studentIdNextSeq: 10, websiteDraft: { v: 1 } };
  // Poll with no remote change must not revert typing.
  assert.deepEqual(
    mergeAuthoritativeRecord(last, { ...last, schoolName: 'Typed' }, { ...last }),
    { ...last, schoolName: 'Typed' },
  );
  // Remote seq advance applies while the typed name is preserved.
  assert.deepEqual(
    mergeAuthoritativeRecord(last, { ...last, schoolName: 'Typed' }, { ...last, studentIdNextSeq: 11 }),
    { schoolName: 'Typed', studentIdNextSeq: 11, websiteDraft: { v: 1 } },
  );
  // Clean local state is exactly the incoming snapshot.
  assert.deepEqual(mergeAuthoritativeRecord(last, { ...last }, { ...last, schoolName: 'New' }), {
    ...last,
    schoolName: 'New',
  });
  assert.deepEqual(mergeAuthoritativeRecord(null, { a: 1 }, { a: 2 }), { a: 2 });
});

test('editing draft reconciliation: delete closes, clean refreshes, dirty is flagged', () => {
  const base = { id: 's1', name: 'Asha', feeDue: 100 };
  const args = {
    baseAuthoritativeJson: JSON.stringify(base),
    baseDraftJson: JSON.stringify(base),
  };
  assert.equal(reconcileEditingDraft({ ...args, authoritative: null, draft: base }), 'close-deleted');
  assert.equal(reconcileEditingDraft({ ...args, authoritative: base, draft: { ...base, name: 'Edited' } }), 'keep');
  assert.equal(
    reconcileEditingDraft({ ...args, authoritative: { ...base, feeDue: 200 }, draft: base }),
    'refresh',
  );
  assert.equal(
    reconcileEditingDraft({
      ...args,
      authoritative: { ...base, feeDue: 200 },
      draft: { ...base, name: 'Edited' },
    }),
    'keep-dirty-changed',
  );
});

test('read-only selections derive from authoritative lists by id', () => {
  const src = people();
  assert.match(src, /selectedStudentId/);
  assert.match(src, /students\.find\(\(s\) => s\.id === selectedStudentId\)/);
  assert.doesNotMatch(src, /const \[selectedStudent, setSelectedStudent\]/);
  assert.match(src, /staff\.find\(\(s\) => s\.id === payslipStaffId\)/);
  const billing = read('src/components/erp/BillingCounterModule.tsx');
  assert.match(billing, /bills\.find\(\(b\) => b\.id === activeReceiptId\)/);
  const superAdmin = read('src/components/erp/SuperAdminDashboard.tsx');
  assert.match(superAdmin, /users\.find\(\(u\) => u\.id === inspectedUserKey\?\.id/);
});

test('snapshot polls do not overwrite manual fee or tuition edits', () => {
  const src = people();
  assert.match(src, /enrollFeeClassKeyRef/);
  const billing = read('src/components/erp/BillingCounterModule.tsx');
  assert.match(billing, /tuitionSuggestionStudentRef/);
  assert.doesNotMatch(billing, /\[matchedStudent\?\.id, suggestedTuition\]/);
  const app = read('src/App.tsx');
  assert.match(app, /mergeAuthoritativeRecord\(/);
  assert.match(app, /lastAuthoritativeSettingsRef/);
});

test('deleted-record dialogs close across modules', () => {
  for (const [path, token] of [
    ['src/components/erp/PeopleClassesModule.tsx', 'close-deleted'],
    ['src/components/erp/OperationsModule.tsx', 'removed in another session, so the edit dialog was closed'],
    ['src/components/erp/NfcAttendanceModule.tsx', 'removed in another session, so the edit dialog was closed'],
  ] as const) assert.ok(read(path).includes(token), path);
});
