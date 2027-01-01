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

// --- Admin-change planner (backend notification overhaul) ---
import {
  changedSettingsLabels,
  planAdminChangeNotifications,
} from '../src/lib/notifications/adminChanges';

const directory = { profiles, students, staff, classes };
const MUTATION_AT = '2027-01-02T10:15:30.000Z';
const plan = (input: Parameters<typeof planAdminChangeNotifications>[0]) =>
  planAdminChangeNotifications({ mutationAt: MUTATION_AT, directory, ...input });
const recipientIds = (dispatches: ReturnType<typeof plan>) =>
  dispatches.flatMap((d) => d.recipients.map((r) => r.recipientId));

test('admin change: no-op update notifies nobody; meaningful update excludes actor and routes admins to audit', () => {
  const prev = { id: 'stu_1', name: 'Aarav', className: 'Class 10', section: 'A', guardianPhone: '9000000001', updatedAt: 'x' };
  assert.deepEqual(
    plan({ collection: 'students', record: { ...prev, updatedAt: 'y' }, previous: prev, actorId: 'u_owner', actorName: 'Owner Admin' }),
    []
  );
  const dispatches = plan({
    collection: 'students',
    record: { ...prev, guardianPhone: '9000000999' },
    previous: prev,
    actorId: 'u_owner',
    actorName: 'Owner Admin',
  });
  assert.ok(dispatches.length >= 1);
  assert.ok(!recipientIds(dispatches).includes('u_owner'), 'actor excluded');
  assert.ok(recipientIds(dispatches).includes('u_exec'), 'other admin notified');
  assert.ok(recipientIds(dispatches).includes('u_t1'), 'relevant class teacher notified');
  assert.ok(!recipientIds(dispatches).includes('u_t2'), 'unrelated teacher not notified');
  const adminCopy = dispatches.find((d) => d.actionRoute === 'audit');
  assert.ok(adminCopy);
  assert.match(adminCopy.body, /Owner Admin updated/);
  assert.match(adminCopy.body, /contact details/);
  assert.ok(!JSON.stringify(dispatches).includes('9000000999'), 'sensitive value never copied');
});

test('admin change: delete notifies other admins + relevant teacher, not the deleted student', () => {
  const record = { id: 'stu_1', name: 'Aarav', className: 'Class 10', section: 'A' };
  const dispatches = plan({
    collection: 'students', record, previous: record, deleted: true,
    actorId: 'u_exec', actorName: 'Principal Exec',
  });
  assert.ok(dispatches.some((d) => d.eventType === 'admin.record_deleted' && d.actionRoute === 'audit'));
  assert.ok(recipientIds(dispatches).includes('u_owner'));
  assert.ok(recipientIds(dispatches).includes('u_t1'));
  assert.ok(!recipientIds(dispatches).includes('u_exec'), 'actor excluded');
  assert.ok(!recipientIds(dispatches).includes('stu_1'), 'deleted student not notified');
});

test('admin change: notice publish/update/unpublish/delete transitions and draft silence', () => {
  const draft = { id: 'n1', title: 'Holiday', body: 'Closed', audience: 'class', targetValue: 'Class 10', channel: 'portal_push', status: 'scheduled', scheduledAt: '' };
  const sent = { ...draft, status: 'sent' };

  const draftCreate = plan({ collection: 'notices', record: draft, previous: null, actorId: 'u_owner', actorName: 'Owner Admin' });
  assert.ok(!recipientIds(draftCreate).includes('stu_1'), 'draft does not spam audience');
  assert.ok(recipientIds(draftCreate).includes('u_exec'));

  const publish = plan({ collection: 'notices', record: sent, previous: draft, actorId: 'u_owner', actorName: 'Owner Admin' });
  const audienceCopy = publish.find((d) => d.via === 'notice_dispatch');
  assert.ok(audienceCopy);
  assert.deepEqual(audienceCopy.recipients.map((r) => r.recipientId).sort(), ['stu_1', 'stu_2', 'u_t1']);
  assert.ok(publish.some((d) => d.actionRoute === 'audit' && d.recipients.some((r) => r.recipientId === 'u_exec')));

  const edit = plan({ collection: 'notices', record: { ...sent, body: 'Closed tomorrow' }, previous: sent, actorId: 'u_owner', actorName: 'Owner Admin' });
  assert.ok(edit.some((d) => d.eventType === 'notices.updated' && d.recipients.some((r) => r.recipientId === 'stu_1')));

  const unpublish = plan({ collection: 'notices', record: draft, previous: sent, actorId: 'u_owner', actorName: 'Owner Admin' });
  assert.ok(unpublish.some((d) => d.eventType === 'notices.unpublished'));

  const del = plan({ collection: 'notices', record: sent, previous: sent, deleted: true, actorId: 'u_owner', actorName: 'Owner Admin' });
  assert.ok(del.some((d) => d.eventType === 'notices.deleted' && d.recipients.some((r) => r.recipientId === 'stu_2')));

  // Everyone-audience publish: admins already in audience, no duplicate admin copy.
  const everyone = { ...sent, audience: 'everyone', targetValue: '' };
  const everyonePublish = plan({ collection: 'notices', record: everyone, previous: { ...everyone, status: 'scheduled' }, actorId: 'u_owner', actorName: 'Owner Admin' });
  assert.equal(everyonePublish.filter((d) => d.actionRoute === 'audit').length, 0);
});

test('admin change: academic publish/unpublish and content visibility transitions', () => {
  const hw = { id: 'a1', kind: 'homework', className: 'Class 10', section: 'A', subject: 'Maths', title: 'Ex 5', dateOrSlot: '2027-01-03', teacherName: 'Anita Sharma', published: false };
  const published = { ...hw, published: true };
  const pub = plan({ collection: 'academics', record: published, previous: hw, actorId: 'u_t1', actorName: 'Anita Sharma' });
  assert.ok(pub.some((d) => d.eventType === 'academics.published' && d.recipients.some((r) => r.recipientId === 'stu_1')));
  assert.ok(!recipientIds(pub).includes('u_t1'), 'actor teacher excluded even as class teacher');
  assert.ok(pub.some((d) => d.actionRoute === 'audit'));

  const unpub = plan({ collection: 'academics', record: hw, previous: published, actorId: 'u_owner', actorName: 'Owner Admin' });
  assert.ok(unpub.some((d) => d.eventType === 'academics.unpublished' && d.recipients.some((r) => r.recipientId === 'stu_2')));

  const content = { id: 'c1', section: 'gallery', title: 'Sports Day', subtitle: '', category: 'gallery', mediaUrl: 'https://x/y.jpg', visible: false, sortOrder: 1 };
  const shown = plan({ collection: 'content', record: { ...content, visible: true }, previous: content, actorId: 'u_owner', actorName: 'Owner Admin' });
  assert.equal(shown.length, 1);
  assert.equal(shown[0].eventType, 'content.published');
  assert.equal(shown[0].actionRoute, 'audit');
  assert.deepEqual(shown[0].recipients.map((r) => r.recipientId), ['u_exec']);

  const hidden = plan({ collection: 'content', record: content, previous: { ...content, visible: true }, actorId: 'u_owner', actorName: 'Owner Admin' });
  assert.equal(hidden[0].eventType, 'content.unpublished');
});

test('admin change: dedupe bucket is stable for a retried mutation and changes for a new transition', () => {
  const prev = { id: 'c1', section: 'gallery', title: 'A', subtitle: '', category: 'g', mediaUrl: '', visible: false, sortOrder: 1 };
  const next = { ...prev, visible: true };
  const a = plan({ collection: 'content', record: next, previous: prev, actorId: 'u_owner', actorName: 'Owner Admin' });
  const b = plan({ collection: 'content', record: next, previous: prev, actorId: 'u_owner', actorName: 'Owner Admin' });
  assert.equal(a[0].bucket, b[0].bucket, 'same mutation retry dedupes');
  const later = planAdminChangeNotifications({
    collection: 'content', record: next, previous: prev, actorId: 'u_owner',
    actorName: 'Owner Admin', directory, mutationAt: '2027-01-02T11:15:30.000Z',
  });
  assert.notEqual(a[0].bucket, later[0].bucket, 're-publish in a later minute notifies again');
  const reverse = plan({ collection: 'content', record: prev, previous: next, actorId: 'u_owner', actorName: 'Owner Admin' });
  assert.notEqual(a[0].bucket, reverse[0].bucket);
});

test('admin change: staff salary edit labels only, staff member + other admins, no value leak', () => {
  const prev = { id: 'stf_t1', name: 'Anita Sharma', email: 'anita@school.in', role: 'teacher', department: 'Mathematics', salary: 40000, assignedClasses: ['Class 10-A'], assignedSubjects: ['Mathematics'], modules: [], leaveBalance: 10, loginId: 'T-01', phone: '9999999991', cardCode: 'TC-1', leaveRequests: [] };
  const dispatches = plan({
    collection: 'staff', record: { ...prev, salary: 45000 }, previous: prev,
    actorId: 'u_owner', actorName: 'Owner Admin',
  });
  assert.ok(recipientIds(dispatches).includes('u_t1'), 'staff member notified');
  assert.ok(recipientIds(dispatches).includes('u_exec'), 'other admin notified');
  assert.ok(!JSON.stringify(dispatches).includes('45000'));
  assert.ok(dispatches.some((d) => /pay details/.test(d.body)));
});

test('admin change: bill update/delete reach student + office staff + admins without duplicates', () => {
  const bill = { id: 'b1', billNumber: 'INV-1', studentId: 'stu_1', studentName: 'Aarav', className: 'Class 10', items: [], subtotal: 100, discount: 0, lateFee: 0, total: 100, paymentMode: 'cash', status: 'pending', dateKey: '2027-01-02' };
  const upd = plan({ collection: 'bills', record: { ...bill, discount: 10, total: 90 }, previous: bill, actorId: 'u_staff', actorName: 'Office Staff' });
  const ids = recipientIds(upd);
  assert.equal(new Set(ids).size, ids.length, 'no duplicate recipients across copies');
  assert.ok(ids.includes('stu_1') && ids.includes('u_owner'));
  assert.ok(!ids.includes('u_staff'), 'actor excluded');

  const del = plan({ collection: 'bills', record: bill, previous: bill, deleted: true, actorId: 'u_owner', actorName: 'Owner Admin' });
  assert.ok(del.some((d) => d.eventType === 'billing.bill_deleted' && d.recipients.some((r) => r.recipientId === 'stu_1')));
});

test('admin change: readers and holidays, attendance tap records stay with NFC path', () => {
  const reader = { id: 'r1', name: 'Gate 1', gate: 'Main', kind: 'nfc-reader', approved: false, deviceCode: 'DEV-SECRET-1', lastSeen: 'x' };
  const approved = plan({ collection: 'readers', record: { ...reader, approved: true }, previous: reader, actorId: 'u_owner', actorName: 'Owner Admin' });
  assert.deepEqual(recipientIds(approved), ['u_exec']);
  assert.ok(!JSON.stringify(approved).includes('DEV-SECRET-1'));

  const tap = { id: 'att1', personId: 'stu_1', personName: 'Aarav', personType: 'student', eventType: 'tap_in', dateKey: '2027-01-02', timestampMs: 1 };
  assert.deepEqual(plan({ collection: 'attendance', record: tap, previous: null, actorId: 'u_staff', actorName: 'Office Staff' }), []);

  const holiday = { id: 'h1', title: 'Winter Break', date: '2027-01-10', kind: 'holiday' };
  const holUpd = plan({ collection: 'holidays', record: { ...holiday, date: '2027-01-11' }, previous: holiday, actorId: 'u_owner', actorName: 'Owner Admin' });
  assert.ok(holUpd.some((d) => d.eventType === 'holidays.updated' && d.recipients.some((r) => r.recipientId === 'stu_3')));
  assert.ok(!recipientIds(holUpd).includes('stu_left'));
});

test('changedSettingsLabels: identical re-save is a no-op, labels only', () => {
  const labels = { cutoff_time: 'attendance cutoff', school_gstin: 'GSTIN', websiteConfig: 'website configuration' };
  const prev = { cutoff_time: '08:30', school_gstin: 'X', websiteConfig: { version: 2, updatedAt: 'a', primaryColor: '#111' } };
  assert.deepEqual(changedSettingsLabels(prev, { ...prev, websiteConfig: { version: 2, updatedAt: 'b', primaryColor: '#111' } }, labels), []);
  assert.deepEqual(
    changedSettingsLabels(prev, { ...prev, cutoff_time: '08:45' }, labels),
    ['attendance cutoff']
  );
});
