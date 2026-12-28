import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areSectionsEnabled,
  computeToppers,
  formatClassKey,
  formatClassLabel,
  splitClassTag,
} from '../src/lib/erpHelpers';
import { resolveNoticeRecipients } from '../src/lib/notifications/eventMatrix';
import type { SchoolClass, StaffRecord, StudentRecord } from '../src/types/erp';

function makeStudent(overrides: Partial<StudentRecord>): StudentRecord {
  return {
    id: overrides.id || 'stu-1',
    schoolId: 'school-1',
    loginId: overrides.loginId || 'SS-001',
    name: overrides.name || 'Student',
    className: overrides.className || 'Grade 5',
    section: overrides.section ?? 'A',
    rollNo: overrides.rollNo || '1',
    cardCode: overrides.cardCode || 'NTAG-1',
    guardianName: 'Parent',
    guardianPhone: '9800000000',
    parentalConsent: overrides.parentalConsent ?? true,
    status: overrides.status || 'active',
    feeDue: 0,
    attendancePct: 100,
    lastRemarks: '',
    achievements: [],
    marks: overrides.marks || [],
  };
}

test('areSectionsEnabled defaults to true and disables only when explicitly false', () => {
  assert.equal(areSectionsEnabled(undefined), true);
  assert.equal(areSectionsEnabled(null), true);
  assert.equal(areSectionsEnabled({}), true);
  assert.equal(areSectionsEnabled({ sectionsEnabled: true }), true);
  assert.equal(areSectionsEnabled({ sectionsEnabled: false }), false);
});

test('formatClassLabel and formatClassKey omit section and trailing dash when disabled or blank', () => {
  assert.equal(formatClassLabel('Grade 5', 'A', true), 'Grade 5-A');
  assert.equal(formatClassLabel('Grade 5', '', true), 'Grade 5');
  assert.equal(formatClassLabel('Grade 5', 'A', false), 'Grade 5');
  assert.equal(formatClassLabel('Grade 5', 'B', false), 'Grade 5');
  assert.equal(formatClassLabel('', 'A', false), '');
  assert.equal(formatClassLabel('', 'A', true), 'A');

  assert.equal(formatClassKey('Grade 5', 'A', true), 'grade 5-a');
  assert.equal(formatClassKey('Grade 5', 'A', false), 'grade 5');
  assert.equal(formatClassKey('Grade 5', 'B', false), 'grade 5');
});

test('splitClassTag cleanly handles sectionless and legacy hyphenated tags', () => {
  assert.deepEqual(splitClassTag('Grade 5-A', true), { className: 'Grade 5', section: 'A' });
  assert.deepEqual(splitClassTag('Grade 5', true), { className: 'Grade 5', section: '' });
  assert.deepEqual(splitClassTag('Grade 5-A', false), { className: 'Grade 5', section: '' });
  assert.deepEqual(splitClassTag('Pre-Nursery', false), { className: 'Pre-Nursery', section: '' });
  assert.deepEqual(splitClassTag('Pre-Nursery', true), { className: 'Pre', section: 'Nursery' });
  assert.deepEqual(splitClassTag('', false), { className: '', section: '' });
});

test('computeToppers groups by class only when sectionsEnabled is false', () => {
  const students: StudentRecord[] = [
    makeStudent({
      id: 's1',
      name: 'Aarav',
      className: 'Grade 5',
      section: 'A',
      marks: [{ subject: 'Math', score: 88, maxScore: 100 }],
    }),
    makeStudent({
      id: 's2',
      name: 'Diya',
      className: 'Grade 5',
      section: 'B',
      marks: [{ subject: 'Math', score: 96, maxScore: 100 }],
    }),
    makeStudent({
      id: 's3',
      name: 'Kabir',
      className: 'Grade 6',
      section: '',
      marks: [{ subject: 'Math', score: 90, maxScore: 100 }],
    }),
  ];

  const withSections = computeToppers(students, { sectionsEnabled: true });
  assert.equal(withSections.byClass.length, 3);
  assert.equal(withSections.overall?.name, 'Diya');
  assert.equal(withSections.overall?.section, 'B');

  const withoutSections = computeToppers(students, { sectionsEnabled: false });
  assert.equal(withoutSections.byClass.length, 2);
  assert.equal(withoutSections.byClass[0].className, 'Grade 5');
  assert.equal(withoutSections.byClass[0].name, 'Diya');
  assert.equal(withoutSections.byClass[0].section, '');
  assert.equal(withoutSections.byClass[1].className, 'Grade 6');
  assert.equal(withoutSections.byClass[1].section, '');
});

test('computeToppers publicOnly masking omits section when sectionsEnabled is false', () => {
  const students: StudentRecord[] = [
    makeStudent({
      id: 's1',
      name: 'Hidden Student',
      className: 'Grade 5',
      section: 'A',
      parentalConsent: false,
      marks: [{ subject: 'Math', score: 95, maxScore: 100 }],
    }),
  ];

  const masked = computeToppers(students, { publicOnly: true, sectionsEnabled: false });
  assert.equal(masked.overall?.name, 'Grade 5 Topper');
  assert.equal(masked.overall?.section, '');
});

test('resolveNoticeRecipients supports sectionless class and legacy section targets', () => {
  const students: StudentRecord[] = [
    makeStudent({ id: 's1', name: 'Riya', className: 'Grade 5', section: '' }),
    makeStudent({ id: 's2', name: 'Ansh', className: 'Grade 5', section: 'A' }),
    makeStudent({ id: 's3', name: 'Meera', className: 'Grade 6', section: '' }),
  ];
  const classes: SchoolClass[] = [
    {
      id: 'c1',
      schoolId: 'school-1',
      name: 'Grade 5',
      section: '',
      classTeacherId: 'stf-1',
      teacherName: 'Priya Maam',
      monthlyFee: 1000,
    },
  ];
  const staff: StaffRecord[] = [
    {
      id: 'stf-1',
      schoolId: 'school-1',
      loginId: 'EMP-1',
      name: 'Priya Maam',
      role: 'teacher',
      phone: '9800000001',
      email: 'priya@school.test',
      cardCode: 'EMP-CARD-1',
      status: 'active',
    },
  ];
  const profiles = [
    {
      userId: 'usr-priya',
      email: 'priya@school.test',
      displayName: 'Priya Maam',
      role: 'teacher' as const,
      approvalStatus: 'approved' as const,
    },
  ];

  const classTargets = resolveNoticeRecipients({
    audience: 'class',
    targetValue: 'Grade 5',
    students,
    classes,
    staff,
    profiles,
  });
  assert.deepEqual(
    classTargets.filter((r) => r.recipientType === 'student').map((r) => r.recipientId),
    ['s1', 's2']
  );
  assert.ok(classTargets.some((r) => r.recipientType === 'staff' && r.recipientId === 'usr-priya'));

  const legacySectionTarget = resolveNoticeRecipients({
    audience: 'section',
    targetValue: 'Grade 5',
    students,
    classes,
    staff,
    profiles,
  });
  assert.deepEqual(
    legacySectionTarget.filter((r) => r.recipientType === 'student').map((r) => r.recipientId),
    ['s1', 's2']
  );
  assert.ok(legacySectionTarget.some((r) => r.recipientType === 'staff' && r.recipientId === 'usr-priya'));
});
