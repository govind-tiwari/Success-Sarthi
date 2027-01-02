import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildAttendanceClassOptions,
  studentsForAttendanceClass,
} from '../src/lib/attendance/classGroups';
import { formatPhoneValue, friendlyMonthLabel, splitPhoneValue, todayIstIso, validatePhoneValue } from '../src/components/ui/FormControls';

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');

test('attendance class selector covers every configured and student-derived class', () => {
  const students = [
    { id: '1', name: 'A', className: 'Class 10', section: 'A' },
    { id: '2', name: 'B', className: 'Class 2', section: 'B' },
    { id: '3', name: 'C', className: 'Nursery', section: '' },
  ];
  const options = buildAttendanceClassOptions(students, [
    { name: 'Class 1', section: 'A' },
    { name: 'Class 10', section: 'A' },
    { name: 'Empty Class', section: '' },
  ], true);
  assert.deepEqual(options.map((option) => option.label), ['Class 1 - A', 'Class 2 - B', 'Class 10 - A', 'Empty Class', 'Nursery']);
  assert.deepEqual(studentsForAttendanceClass(students, options[1].key, true).map((student) => student.id), ['2']);
  assert.deepEqual(studentsForAttendanceClass(students, options[3].key, true), []);

  const merged = buildAttendanceClassOptions(students, [], false);
  assert.equal(merged.length, 3);
  assert.equal(merged.find((option) => option.label === 'Class 2')?.studentCount, 1);
});

test('new attendance is Tap In only and Attendance Done only follows success', () => {
  const server = read('src/lib/server/nfcAttendance.ts');
  assert.doesNotMatch(server, /eventType:\s*['"]tap_out['"]/);
  assert.match(server, /ALREADY_MARKED/);
  assert.match(server, /Attendance Done/);
  const web = read('src/components/erp/NfcAttendanceModule.tsx');
  assert.match(web, /Quick Tap Link Cards/);
  assert.match(web, /Manual Attendance Correction/);
  assert.match(web, /Attendance Done/);
  assert.doesNotMatch(web, /<option value="tap_out">/);
  const android = read('android/app/src/main/java/com/successsarthi/app/ui/screens/AttendanceReadersSection.kt');
  assert.match(android, /Quick Tap Link Cards/);
  assert.match(android, /MANUAL ATTENDANCE CORRECTION/);
  assert.match(android, /attendanceClassOptions/);
  const processor = read('android/app/src/main/java/com/successsarthi/app/attendance/AttendanceProcessor.kt');
  assert.match(processor, /"Attendance Done"/);
  assert.doesNotMatch(processor, /Tapped Out/);
});

test('phone split is India only and repairs duplicate +91 prefixes', () => {
  assert.deepEqual(splitPhoneValue('98765 43210'), { countryCode: '+91', national: '9876543210', unsupported: false });
  assert.deepEqual(splitPhoneValue('+91 98765 43210'), { countryCode: '+91', national: '9876543210', unsupported: false });
  assert.deepEqual(splitPhoneValue('+91 91 98765 43210'), { countryCode: '+91', national: '9876543210', unsupported: false });
  assert.deepEqual(splitPhoneValue('919876543210'), { countryCode: '+91', national: '9876543210', unsupported: false });
  assert.deepEqual(splitPhoneValue('09876543210'), { countryCode: '+91', national: '9876543210', unsupported: false });
  assert.deepEqual(splitPhoneValue('+971 50 123 4567'), { countryCode: '+91', national: '', unsupported: true });
  assert.equal(validatePhoneValue('+971 50 123 4567'), 'Only Indian +91 mobile numbers are supported');
  assert.equal(friendlyMonthLabel('2027-01'), 'Jan 2027');
  assert.equal(formatPhoneValue('+91', '9876543210'), '+91 98765 43210');
});

test('every phone field uses shared India-only controls on web and Android', () => {
  for (const path of [
    'src/components/erp/CloudStorageSettings.tsx',
    'src/components/erp/FeeManagementSubTabs.tsx',
    'src/components/erp/PeopleClassesModule.tsx',
    'src/components/erp/SuperAdminDashboard.tsx',
    'src/components/PublicWebsite.tsx',
  ]) {
    assert.doesNotMatch(read(path), /type="tel"/, path);
    assert.match(read(path), /PhoneInput/, path);
  }
  for (const path of [
    'android/app/src/main/java/com/successsarthi/app/ui/screens/StaffBillingExtensions.kt',
    'android/app/src/main/java/com/successsarthi/app/ui/screens/StaffErpModules.kt',
    'android/app/src/main/java/com/successsarthi/app/ui/screens/StaffPeopleModule.kt',
  ]) {
    assert.doesNotMatch(read(path), /KeyboardType\.Phone/, path);
    assert.match(read(path), /SarthiPhoneField/, path);
  }
});

test('date Today is Asia/Kolkata and month pickers exist with parity', () => {
  assert.equal(todayIstIso(new Date('2027-01-01T19:00:00Z')), '2027-01-02');
  const web = read('src/components/ui/FormControls.tsx');
  assert.match(web, /Asia\/Kolkata/);
  assert.match(web, /premium-month-group/);
  const android = read('android/app/src/main/java/com/successsarthi/app/ui/components/FormControls.kt');
  assert.match(android, /fun SarthiMonthField/);
  assert.match(android, /Asia\/Kolkata/);
  assert.match(read('src/components/erp/FeeLedgerPanel.tsx'), /mode="month"/);
  assert.match(read('android/app/src/main/java/com/successsarthi/app/ui/screens/FeeLedgerPanel.kt'), /SarthiMonthField/);
});

test('design normalisation is in utilities layer so it actually applies', () => {
  const css = read('src/app/globals.css');
  assert.match(css, /@layer utilities \{\n  \.portal-shell \[class\*="text-\[9px\]"\]/);
  assert.match(css, /This must live in utilities/);
});
