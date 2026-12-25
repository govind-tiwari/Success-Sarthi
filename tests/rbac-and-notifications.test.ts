import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ADMIN_EMAIL,
  buildNotificationDedupeKey,
  dispatchResendEmail,
  getAdminNotificationPolicy,
  getNewStaffInitialApprovalStatus,
  isProtectedAdminEmail,
  renderAdminUserEventEmail,
  resolveServerRole,
} from '../src/lib/server/policy';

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

test('new non-admin users always default to staff role', () => {
  const res = resolveServerRole({
    email: 'newteacher@example.com',
    emailVerified: true,
    existingRole: null,
  });
  assert.deepEqual(res, { role: 'staff', isProtectedAdmin: false });
});

test('verified primary admin email is always protected admin even if existingRole is staff', () => {
  withEnv({ ADMIN_NOTIFICATION_EMAIL: undefined }, () => {
    const res = resolveServerRole({
      email: 'Govindtiwari1998@gmail.com',
      emailVerified: true,
      existingRole: 'staff',
    });
    assert.deepEqual(res, { role: 'admin', isProtectedAdmin: true });
  });
});

test('unverified primary admin email cannot obtain admin privileges', () => {
  withEnv({ ADMIN_NOTIFICATION_EMAIL: undefined }, () => {
    const res = resolveServerRole({
      email: DEFAULT_ADMIN_EMAIL,
      emailVerified: false,
      existingRole: null,
    });
    assert.deepEqual(res, { role: 'staff', isProtectedAdmin: false });
  });
});

test('existing non-admin role assignments are preserved', () => {
  assert.deepEqual(
    resolveServerRole({ email: 'u@example.com', emailVerified: true, existingRole: 'admin' }),
    { role: 'admin', isProtectedAdmin: false }
  );
  assert.deepEqual(
    resolveServerRole({ email: 'u@example.com', emailVerified: true, existingRole: 'teacher' }),
    { role: 'teacher', isProtectedAdmin: false }
  );
});

test('existingProtected flag protects admin account against demotion', () => {
  assert.deepEqual(
    resolveServerRole({
      email: 'someone@example.com',
      emailVerified: true,
      existingRole: 'staff',
      existingProtected: true,
    }),
    { role: 'admin', isProtectedAdmin: true }
  );
});

test('notification login policy and new staff access policy respect env flags with safe defaults', () => {
  withEnv({ NOTIFICATION_LOGIN_POLICY: undefined, NEW_STAFF_ACCESS_POLICY: undefined }, () => {
    assert.equal(getAdminNotificationPolicy(), 'first_login');
    assert.equal(getNewStaffInitialApprovalStatus(), 'approved');
  });
  withEnv({ NOTIFICATION_LOGIN_POLICY: 'every_login', NEW_STAFF_ACCESS_POLICY: 'pending_review' }, () => {
    assert.equal(getAdminNotificationPolicy(), 'every_login');
    assert.equal(getNewStaffInitialApprovalStatus(), 'pending_review');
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
    role: 'staff',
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
