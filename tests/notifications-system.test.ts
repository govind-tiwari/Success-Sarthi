import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ANDROID_NOTIFICATION_CHANNELS,
  NOTIFICATION_EVENT_MATRIX,
  buildNotificationEventDedupeKey,
  classifyFcmError,
  dedupeAndFilterRecipients,
  getActiveStaffProfilesByRoles,
  isNotificationRouteAllowedForRole,
  resolveClassTeacherRecipients,
  resolveNoticeRecipients,
  sanitizePushData,
  type DirectoryUserProfile,
} from '../src/lib/notifications/eventMatrix';
import type { SchoolClass, StaffRecord, StudentRecord } from '../src/types/erp';

const profiles: DirectoryUserProfile[] = [
  { userId: 'u_owner', email: 'owner@school.in', displayName: 'Owner Admin', role: 'owner', approvalStatus: 'approved' },
  { userId: 'u_exec', email: 'exec@school.in', displayName: 'Principal Exec', role: 'executive', approvalStatus: 'approved' },
  { userId: 'u_staff', email: 'staff@school.in', displayName: 'Office Staff', role: 'staff', approvalStatus: 'approved' },
  { userId: 'u_t1', email: 'anita@school.in', displayName: 'Anita Sharma', role: 'teacher', approvalStatus: 'approved' },
  { userId: 'u_t2', email: 'raj@school.in', displayName: 'Raj Verma', role: 'teacher', approvalStatus: 'approved' },
  { userId: 'u_pending', email: 'new@school.in', displayName: 'New User', role: 'teacher', approvalStatus: 'pending_review' },
  { userId: 'u_suspended', email: 'bad@school.in', displayName: 'Suspended User', role: 'staff', approvalStatus: 'suspended' },
  { userId: 'u_parent', email: 'parent@school.in', displayName: 'Parent User', role: 'parent', approvalStatus: 'approved' },
];

const classes: SchoolClass[] = [
  {
    id: 'cls_10a',
    schoolId: 'success-sarthi',
    name: 'Class 10',
    section: 'A',
    capacity: 40,
    classTeacherId: 'stf_t1',
    teacherName: 'Anita Sharma',
    monthlyFee: 2500,
    studentCount: 2,
  },
  {
    id: 'cls_9b',
    schoolId: 'success-sarthi',
    name: 'Class 9',
    section: 'B',
    capacity: 40,
    classTeacherId: 'stf_t2',
    teacherName: 'Raj Verma',
    monthlyFee: 2200,
    studentCount: 1,
  },
];

const staff: StaffRecord[] = [
  {
    id: 'stf_t1',
    schoolId: 'success-sarthi',
    loginId: 'T-01',
    name: 'Anita Sharma',
    email: 'anita@school.in',
    role: 'teacher',
    department: 'Mathematics',
    cardCode: 'TC-1',
    phone: '9999999991',
    salary: 40000,
    leaveBalance: 10,
    assignedClasses: ['Class 10-A'],
    assignedSubjects: ['Mathematics'],
    modules: [],
    leaveRequests: [],
  },
  {
    id: 'stf_t2',
    schoolId: 'success-sarthi',
    loginId: 'T-02',
    name: 'Raj Verma',
    email: 'raj@school.in',
    role: 'teacher',
    department: 'Science',
    cardCode: 'TC-2',
    phone: '9999999992',
    salary: 38000,
    leaveBalance: 10,
    assignedClasses: ['Class 9-B'],
    assignedSubjects: ['Science'],
    modules: [],
    leaveRequests: [],
  },
];

const students: StudentRecord[] = [
  {
    id: 'stu_1',
    schoolId: 'success-sarthi',
    loginId: 'SS-2026-001',
    name: 'Aarav',
    className: 'Class 10',
    section: 'A',
    rollNo: '1',
    cardCode: 'CARD-1',
    guardianName: 'G1',
    guardianPhone: '9000000001',
    parentalConsent: true,
    status: 'active',
    feeDue: 0,
    attendancePct: 95,
    lastRemarks: '',
    achievements: [],
    marks: [],
  },
  {
    id: 'stu_2',
    schoolId: 'success-sarthi',
    loginId: 'SS-2026-002',
    name: 'Diya',
    className: 'Class 10',
    section: 'A',
    rollNo: '2',
    cardCode: 'CARD-2',
    guardianName: 'G2',
    guardianPhone: '9000000002',
    parentalConsent: true,
    status: 'active',
    feeDue: 0,
    attendancePct: 92,
    lastRemarks: '',
    achievements: [],
    marks: [],
  },
  {
    id: 'stu_3',
    schoolId: 'success-sarthi',
    loginId: 'SS-2026-003',
    name: 'Kabir',
    className: 'Class 9',
    section: 'B',
    rollNo: '1',
    cardCode: 'CARD-3',
    guardianName: 'G3',
    guardianPhone: '9000000003',
    parentalConsent: true,
    status: 'active',
    feeDue: 0,
    attendancePct: 88,
    lastRemarks: '',
    achievements: [],
    marks: [],
  },
  {
    id: 'stu_left',
    schoolId: 'success-sarthi',
    loginId: 'SS-2026-004',
    name: 'Former Student',
    className: 'Class 10',
    section: 'A',
    rollNo: '9',
    cardCode: 'CARD-4',
    guardianName: 'G4',
    guardianPhone: '9000000004',
    parentalConsent: false,
    status: 'transferred',
    feeDue: 0,
    attendancePct: 50,
    lastRemarks: '',
    achievements: [],
    marks: [],
  },
];

test('notification event matrix references only declared Android channels', () => {
  const validChannels = new Set(ANDROID_NOTIFICATION_CHANNELS.map((c) => c.id));
  const entries = Object.values(NOTIFICATION_EVENT_MATRIX);
  assert.ok(entries.length >= 25);
  for (const spec of entries) {
    assert.ok(validChannels.has(spec.androidChannelId), `Invalid channel for ${spec.eventType}: ${spec.androidChannelId}`);
    assert.ok(['normal', 'high'].includes(spec.priority));
    assert.ok(['in_app', 'push', 'both'].includes(spec.deliveryChannel));
    assert.ok(spec.defaultActionRoute.length > 0);
  }
});

test('sanitizePushData strips sensitive keys and enforces FCM string caps', () => {
  const clean = sanitizePushData({
    studentId: 'stu_1',
    password: 'secret-password',
    idToken: 'eyJ...',
    authorization: 'Bearer abc',
    cookie: 'ss_student_session=xyz',
    serviceAccount: '{}',
    credential: 'raw-secret',
    longText: 'a'.repeat(500),
    count: 3,
    ok: true,
  });
  assert.equal(clean.studentId, 'stu_1');
  assert.equal(clean.count, '3');
  assert.equal(clean.ok, 'true');
  assert.equal(clean.longText.length, 240);
  assert.equal('password' in clean, false);
  assert.equal('idToken' in clean, false);
  assert.equal('authorization' in clean, false);
  assert.equal('cookie' in clean, false);
  assert.equal('serviceAccount' in clean, false);
  assert.equal('credential' in clean, false);
});

test('dedupeAndFilterRecipients removes duplicates and blocks self-notifications unless allowed', () => {
  const list = [
    { recipientType: 'staff' as const, recipientId: 'u_owner', recipientRole: 'owner' as const },
    { recipientType: 'staff' as const, recipientId: 'u_owner', recipientRole: 'owner' as const },
    { recipientType: 'staff' as const, recipientId: 'u_exec', recipientRole: 'executive' as const },
  ];
  const noSelf = dedupeAndFilterRecipients(list, 'u_owner', false);
  assert.deepEqual(
    noSelf.map((r) => r.recipientId),
    ['u_exec']
  );

  const allowSelf = dedupeAndFilterRecipients(list, 'u_owner', true);
  assert.deepEqual(
    allowSelf.map((r) => r.recipientId),
    ['u_owner', 'u_exec']
  );
});

test('getActiveStaffProfilesByRoles excludes pending_review and suspended users', () => {
  const staffRecipients = getActiveStaffProfilesByRoles(profiles, ['owner', 'executive', 'staff', 'teacher']);
  const ids = staffRecipients.map((r) => r.recipientId).sort();
  assert.deepEqual(ids, ['u_exec', 'u_owner', 'u_staff', 'u_t1', 'u_t2']);
});

test('resolveClassTeacherRecipients targets only the exact assigned class teacher', () => {
  const t10a = resolveClassTeacherRecipients({
    className: 'Class 10',
    section: 'A',
    classes,
    staff,
    profiles,
  });
  assert.deepEqual(
    t10a.map((r) => r.recipientId),
    ['u_t1']
  );

  const t9b = resolveClassTeacherRecipients({
    className: 'Class 9',
    section: 'B',
    classes,
    staff,
    profiles,
  });
  assert.deepEqual(
    t9b.map((r) => r.recipientId),
    ['u_t2']
  );
});

test('resolveNoticeRecipients enforces strict audience scoping with zero cross-class leakage', () => {
  const everyone = resolveNoticeRecipients({
    audience: 'everyone',
    targetValue: '',
    students,
    classes,
    staff,
    profiles,
  });
  assert.ok(!everyone.some((r) => r.recipientId === 'stu_left'));
  assert.ok(!everyone.some((r) => r.recipientId === 'u_pending'));
  assert.ok(!everyone.some((r) => r.recipientId === 'u_suspended'));
  assert.ok(everyone.some((r) => r.recipientId === 'stu_1'));
  assert.ok(everyone.some((r) => r.recipientId === 'u_t1'));

  const class10 = resolveNoticeRecipients({
    audience: 'class',
    targetValue: 'Class 10',
    students,
    classes,
    staff,
    profiles,
  });
  assert.deepEqual(
    class10.map((r) => r.recipientId).sort(),
    ['stu_1', 'stu_2', 'u_t1']
  );

  const sec9b = resolveNoticeRecipients({
    audience: 'section',
    targetValue: 'Class 9-B',
    students,
    classes,
    staff,
    profiles,
  });
  assert.deepEqual(
    sec9b.map((r) => r.recipientId).sort(),
    ['stu_3', 'u_t2']
  );

  const single = resolveNoticeRecipients({
    audience: 'student',
    targetValue: 'SS-2026-002',
    students,
    classes,
    staff,
    profiles,
  });
  assert.deepEqual(
    single.map((r) => r.recipientId),
    ['stu_2']
  );
});

test('buildNotificationEventDedupeKey is deterministic and isolated by recipient', () => {
  const k1 = buildNotificationEventDedupeKey({
    schoolId: 'success-sarthi',
    eventType: 'attendance.tap_in_present',
    entityId: 'att_1',
    recipientType: 'student',
    recipientId: 'stu_1',
    bucket: '2026-12-27',
  });
  const k2 = buildNotificationEventDedupeKey({
    schoolId: 'success-sarthi',
    eventType: 'attendance.tap_in_present',
    entityId: 'att_1',
    recipientType: 'student',
    recipientId: 'stu_2',
    bucket: '2026-12-27',
  });
  assert.equal(k1, buildNotificationEventDedupeKey({
    schoolId: 'success-sarthi',
    eventType: 'attendance.tap_in_present',
    entityId: 'att_1',
    recipientType: 'student',
    recipientId: 'stu_1',
    bucket: '2026-12-27',
  }));
  assert.notEqual(k1, k2);
});

test('classifyFcmError handles invalid tokens, transient retries, and terminal payload errors', () => {
  assert.deepEqual(
    classifyFcmError(404, 'UNREGISTERED', 'Requested entity was not found.'),
    { retryable: false, invalidToken: true, reason: 'Requested entity was not found.' }
  );
  assert.equal(
    classifyFcmError(400, 'INVALID_ARGUMENT', 'The registration token is not a valid FCM registration token').invalidToken,
    true
  );
  assert.equal(classifyFcmError(429, 'QUOTA_EXCEEDED', 'Too many requests').retryable, true);
  assert.equal(classifyFcmError(503, 'UNAVAILABLE', 'Backend unavailable').retryable, true);
  assert.deepEqual(
    classifyFcmError(400, 'INVALID_ARGUMENT', 'Malformed notification title'),
    { retryable: false, invalidToken: false, reason: 'Malformed notification title' }
  );
});

test('isNotificationRouteAllowedForRole prevents unauthorized deep-link navigation', () => {
  assert.equal(isNotificationRouteAllowedForRole('parent', 'marks'), true);
  assert.equal(isNotificationRouteAllowedForRole('parent', 'attendance'), true);
  assert.equal(isNotificationRouteAllowedForRole('parent', 'audit'), false);
  assert.equal(isNotificationRouteAllowedForRole('parent', 'cms'), false);
  assert.equal(isNotificationRouteAllowedForRole('parent', 'settings'), false);
  assert.equal(isNotificationRouteAllowedForRole('teacher', 'academics'), true);
  assert.equal(isNotificationRouteAllowedForRole('teacher', 'billing'), false);
  assert.equal(isNotificationRouteAllowedForRole('executive', 'audit'), true);
  assert.equal(isNotificationRouteAllowedForRole('owner', 'settings'), true);
});
