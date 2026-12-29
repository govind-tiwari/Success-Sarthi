import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ADMIN_EMAIL,
  DEFAULT_STUDENT_PASSWORD,
  DEFAULT_SUPER_ADMIN_EMAIL,
  buildNotificationDedupeKey,
  dispatchResendEmail,
  getAdminNotificationPolicy,
  getNewStaffInitialApprovalStatus,
  isProtectedAdminEmail,
  renderAdminUserEventEmail,
  resolveServerRole,
  validateNewStudentPassword,
} from '../src/lib/server/policy';
import {
  canAccessModule,
  canReadAdminConsole,
  canWriteCollection,
  normalizeRole,
} from '../src/lib/auth/permissions';

function withEnv(overrides: Record<string, string | undefined>, fn: () => void | Promise<void>) {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(overrides)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const restore = () => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  const result = fn();
  if (result && typeof (result as Promise<void>).then === 'function') {
    return (result as Promise<void>).finally(restore);
  }
  restore();
  return result;
}

test('protected admin email requires emailVerified=true and case-insensitive match', () => {
  withEnv({ ADMIN_NOTIFICATION_EMAIL: undefined }, () => {
    assert.equal(isProtectedAdminEmail(DEFAULT_ADMIN_EMAIL, true), true);
    assert.equal(isProtectedAdminEmail('GovindTiwari1998@gmail.com', true), true);
    assert.equal(isProtectedAdminEmail(DEFAULT_ADMIN_EMAIL, false), false);
    assert.equal(isProtectedAdminEmail('other@example.com', true), false);
    assert.equal(isProtectedAdminEmail(null, true), false);
  });
});

test('new unassigned non-owner users remain visitor until Owner assigns one of the 5 roles', () => {
  const res = resolveServerRole({
    email: 'newteacher@example.com',
    emailVerified: true,
    existingRole: null,
  });
  assert.deepEqual(res, { role: 'visitor', isProtectedAdmin: false });
});

test('verified primary super admin email resolves to protected super_admin even if existingRole is staff', () => {
  withEnv({ SUPER_ADMIN_EMAIL: undefined, ADMIN_NOTIFICATION_EMAIL: undefined }, () => {
    const res = resolveServerRole({
      email: 'Govindtiwari1998@gmail.com',
      emailVerified: true,
      existingRole: 'staff',
    });
    assert.deepEqual(res, { role: 'super_admin', isProtectedAdmin: true });
    assert.equal(DEFAULT_SUPER_ADMIN_EMAIL, 'govindtiwari1998@gmail.com');
  });
});

test('unverified primary owner email cannot obtain owner privileges', () => {
  withEnv({ ADMIN_NOTIFICATION_EMAIL: undefined }, () => {
    const res = resolveServerRole({
      email: DEFAULT_ADMIN_EMAIL,
      emailVerified: false,
      existingRole: null,
    });
    assert.deepEqual(res, { role: 'visitor', isProtectedAdmin: false });
  });
});

test('existing role assignments across the 5 roles are preserved', () => {
  assert.deepEqual(
    resolveServerRole({ email: 'u@example.com', emailVerified: true, existingRole: 'executive' }),
    { role: 'executive', isProtectedAdmin: false }
  );
  assert.deepEqual(
    resolveServerRole({ email: 'u@example.com', emailVerified: true, existingRole: 'teacher' }),
    { role: 'teacher', isProtectedAdmin: false }
  );
  assert.deepEqual(
    resolveServerRole({ email: 'u@example.com', emailVerified: true, existingRole: 'parent' }),
    { role: 'parent', isProtectedAdmin: false }
  );
});

test('existingProtected flag protects owner accounts and enforces Single Super Admin invariant', () => {
  assert.deepEqual(
    resolveServerRole({
      email: 'someone@example.com',
      emailVerified: true,
      existingRole: 'staff',
      existingProtected: true,
    }),
    { role: 'owner', isProtectedAdmin: true }
  );
  assert.deepEqual(
    resolveServerRole({
      email: 'someone@example.com',
      emailVerified: true,
      existingRole: 'super_admin',
      existingProtected: true,
    }),
    { role: 'owner', isProtectedAdmin: true }
  );
});

test('pending_review and suspended users are blocked from every portal module', () => {
  assert.equal(canAccessModule('staff', 'pending_review', 'overview'), false);
  assert.equal(canAccessModule('teacher', 'pending_review', 'academics'), false);
  assert.equal(canAccessModule('owner', 'suspended', 'settings'), false);
  assert.equal(canWriteCollection('staff', 'pending_review', 'students'), false);
  assert.equal(canReadAdminConsole('executive', 'pending_review'), false);
});

test('5-role page access and collection write authorization matrix enforces boundaries', () => {
  // Legacy alias normalization
  assert.equal(normalizeRole('admin'), 'owner');
  assert.equal(normalizeRole('office_staff'), 'staff');
  assert.equal(normalizeRole('student_parent'), 'parent');

  // Owner has full access
  assert.equal(canAccessModule('owner', 'approved', 'settings'), true);
  assert.equal(canAccessModule('owner', 'approved', 'cms'), true);
  assert.equal(canWriteCollection('owner', 'approved', 'settings'), true);
  assert.equal(canWriteCollection('owner', 'approved', 'users'), false); // only via /api/admin/users

  // Executive has leadership & audit access but no settings/CMS/staff writes
  assert.equal(canAccessModule('executive', 'approved', 'audit'), true);
  assert.equal(canAccessModule('executive', 'approved', 'settings'), false);
  assert.equal(canWriteCollection('executive', 'approved', 'classes'), true);
  assert.equal(canWriteCollection('executive', 'approved', 'staff'), false);
  assert.equal(canReadAdminConsole('executive', 'approved'), true);

  // Staff handles operations/billing/people but not settings/CMS/audit
  assert.equal(canAccessModule('staff', 'approved', 'billing'), true);
  assert.equal(canAccessModule('staff', 'approved', 'people'), true);
  assert.equal(canAccessModule('staff', 'approved', 'audit'), false);
  assert.equal(canWriteCollection('staff', 'approved', 'students'), true);
  assert.equal(canWriteCollection('staff', 'approved', 'settings'), false);

  // Teacher accesses attendance/academics/notices only
  assert.equal(canAccessModule('teacher', 'approved', 'academics'), true);
  assert.equal(canAccessModule('teacher', 'approved', 'billing'), false);
  assert.equal(canWriteCollection('teacher', 'approved', 'attendance'), true);
  assert.equal(canWriteCollection('teacher', 'approved', 'bills'), false);

  // Parent/Student accesses portal overview, academics, notices — zero ERP writes
  assert.equal(canAccessModule('parent', 'approved', 'overview'), true);
  assert.equal(canAccessModule('parent', 'approved', 'academics'), true);
  assert.equal(canAccessModule('parent', 'approved', 'people'), false);
  assert.equal(canWriteCollection('parent', 'approved', 'students'), false);
});

test('validateNewStudentPassword enforces length and rejects default password or Student ID', () => {
  assert.notEqual(validateNewStudentPassword('short', 'SS-2026-101'), null);
  assert.notEqual(validateNewStudentPassword(DEFAULT_STUDENT_PASSWORD, 'SS-2026-101'), null);
  assert.notEqual(validateNewStudentPassword('SS-2026-101', 'SS-2026-101'), null);
  assert.equal(validateNewStudentPassword('MyNewSecure@99', 'SS-2026-101'), null);
});

test('notification login policy and new staff access policy respect env flags with safe defaults', () => {
  withEnv({ NOTIFICATION_LOGIN_POLICY: undefined, NEW_STAFF_ACCESS_POLICY: undefined }, () => {
    assert.equal(getAdminNotificationPolicy(), 'first_login');
    assert.equal(getNewStaffInitialApprovalStatus(), 'pending_review');
  });
  withEnv({ NOTIFICATION_LOGIN_POLICY: 'every_login', NEW_STAFF_ACCESS_POLICY: 'immediate' }, () => {
    assert.equal(getAdminNotificationPolicy(), 'every_login');
    assert.equal(getNewStaffInitialApprovalStatus(), 'approved');
  });
});

test('notification dedupe key distinguishes school, channel, event, user, and bucket', () => {
  const k1 = buildNotificationDedupeKey({
    schoolId: 'success-sarthi',
    channel: 'email_resend',
    eventType: 'first_authenticated',
    targetUid: 'uid-1',
    bucket: 'first',
  });
  const k2 = buildNotificationDedupeKey({
    schoolId: 'success-sarthi',
    channel: 'push_fcm',
    eventType: 'first_authenticated',
    targetUid: 'uid-1',
    bucket: 'first',
  });
  assert.equal(k1, 'success-sarthi:email_resend:first_authenticated:uid-1:first');
  assert.notEqual(k1, k2);
});

test('admin event email template escapes HTML and blocks non-http(s) URLs', () => {
  const rendered = renderAdminUserEventEmail({
    schoolId: 'success-sarthi',
    eventType: 'first_authenticated',
    userName: '<script>alert(1)</script>Asha',
    userEmail: 'asha@example.com',
    authProvider: 'firebase',
    role: 'Pending role assignment',
    timestampIso: '2026-12-25T10:00:00.000Z',
    adminPortalUrl: 'javascript:alert(1)',
  });

  assert.equal(rendered.html.includes('<script>'), false);
  assert.equal(rendered.html.includes('&lt;script&gt;'), true);
  assert.equal(rendered.html.includes('href="#"'), true);
  assert.equal(rendered.text.includes('javascript:alert(1)'), false);
});

test('dispatchResendEmail returns skipped_unconfigured when API key or sender missing', async () => {
  await withEnv({ RESEND_API_KEY: undefined, RESEND_FROM_EMAIL: undefined }, async () => {
    const res = await dispatchResendEmail({
      to: DEFAULT_ADMIN_EMAIL,
      subject: 'Test',
      html: '<p>Test</p>',
      text: 'Test',
    });
    assert.equal(res.status, 'skipped_unconfigured');
  });
});
