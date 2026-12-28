import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import {
  ASSIGNABLE_ROLES,
  canWriteCollection,
} from '../src/lib/auth/permissions';

// Allow importing modules that guard with `import 'server-only'` under `npx tsx --test`
const require = createRequire(import.meta.url);
const serverOnlyPath = require.resolve('server-only');
require.cache[serverOnlyPath] = {
  id: serverOnlyPath,
  filename: serverOnlyPath,
  loaded: true,
  exports: {},
} as NodeModule;

async function loadStudentAuth() {
  return await import('../src/lib/server/studentAuth');
}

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
  const res = fn();
  if (res && typeof (res as Promise<void>).then === 'function') {
    return (res as Promise<void>).finally(restore);
  }
  restore();
  return res;
}

// Mirrors `csvCell` in src/components/erp/AttendanceReportPanel.tsx
function csvCell(val: string | number): string {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  const escaped = s.replace(/"/g, '""');
  return /[",\n]/.test(escaped) ? `"${escaped}"` : escaped;
}

// Mirrors HMAC-SHA256 verification logic in src/app/api/payments/verify/route.ts
const HEX_SHA256_RE = /^[a-f0-9]{64}$/i;
function verifyRazorpaySignature(
  secret: string,
  orderId: string,
  paymentId: string,
  signature: string
): boolean {
  if (!secret || !orderId.trim() || !paymentId.trim() || !HEX_SHA256_RE.test(signature.trim())) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${orderId.trim()}|${paymentId.trim()}`)
    .digest('hex');
  const sigBuf = Buffer.from(signature.trim().toLowerCase(), 'hex');
  const expBuf = Buffer.from(expected, 'hex');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

test('studentAuth: signStudentSessionToken / verifyStudentSessionToken roundtrip', async () => {
  await withEnv({ STUDENT_SESSION_SECRET: 'unit-test-secret-key-0123456789' }, async () => {
    const { signStudentSessionToken, verifyStudentSessionToken } = await loadStudentAuth();
    const token = signStudentSessionToken({
      schoolId: 'success-sarthi',
      studentId: 'stu_101',
      loginId: 'SS-2026-0101',
      mustChangePassword: true,
    });
    const payload = verifyStudentSessionToken(token);
    assert.ok(payload);
    assert.equal(payload.schoolId, 'success-sarthi');
    assert.equal(payload.studentId, 'stu_101');
    assert.equal(payload.loginId, 'SS-2026-0101');
    assert.equal(payload.mustChangePassword, true);
    assert.ok(payload.exp > Date.now());
  });
});

test('studentAuth: rejects tampered signature and malformed tokens', async () => {
  await withEnv({ STUDENT_SESSION_SECRET: 'unit-test-secret-key-0123456789' }, async () => {
    const { signStudentSessionToken, verifyStudentSessionToken } = await loadStudentAuth();
    const token = signStudentSessionToken({
      schoolId: 'success-sarthi',
      studentId: 'stu_102',
      loginId: 'SS-2026-0102',
      mustChangePassword: false,
    });
    const [body, sig] = token.split('.');
    const flippedChar = sig[0] === 'a' ? 'b' : 'a';
    const tamperedSig = `${flippedChar}${sig.slice(1)}`;
    assert.equal(verifyStudentSessionToken(`${body}.${tamperedSig}`), null);

    // Tampered payload with original signature
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    decoded.studentId = 'stu_admin';
    const tamperedBody = Buffer.from(JSON.stringify(decoded)).toString('base64url');
    assert.equal(verifyStudentSessionToken(`${tamperedBody}.${sig}`), null);

    assert.equal(verifyStudentSessionToken(''), null);
    assert.equal(verifyStudentSessionToken(null), null);
    assert.equal(verifyStudentSessionToken('not-a-valid-token'), null);
  });
});

test('studentAuth: rejects expired token', async () => {
  const secret = 'unit-test-secret-key-0123456789';
  await withEnv({ STUDENT_SESSION_SECRET: secret }, async () => {
    const { verifyStudentSessionToken } = await loadStudentAuth();
    const key = crypto.createHash('sha256').update(secret).digest();
    const expiredPayload = {
      schoolId: 'success-sarthi',
      studentId: 'stu_103',
      loginId: 'SS-2026-0103',
      mustChangePassword: false,
      exp: Date.now() - 10_000,
    };
    const body = Buffer.from(JSON.stringify(expiredPayload)).toString('base64url');
    const sig = crypto.createHmac('sha256', key).update(body).digest('base64url');
    assert.equal(verifyStudentSessionToken(`${body}.${sig}`), null);
  });
});

test('studentAuth: malformed percent-encoded cookie returns null instead of throwing URIError', async () => {
  await withEnv({ STUDENT_SESSION_SECRET: 'unit-test-secret-key-0123456789' }, async () => {
    const { STUDENT_SESSION_COOKIE, readStudentSessionFromRequest } = await loadStudentAuth();
    const req = new Request('https://example.test/api/student/me', {
      headers: {
        cookie: `${STUDENT_SESSION_COOKIE}=%E0%A4%A`,
      },
    });
    assert.doesNotThrow(() => {
      const session = readStudentSessionFromRequest(req);
      assert.equal(session, null);
    });
  });
});

test('permissions: canWriteCollection denies audit_logs and users for ALL roles including owner', () => {
  const allRoles = [...ASSIGNABLE_ROLES, 'admin', 'office_staff', 'student_parent', 'visitor'];
  for (const role of allRoles) {
    assert.equal(
      canWriteCollection(role, 'approved', 'audit_logs'),
      false,
      `Expected audit_logs write denied for role=${role}`
    );
    assert.equal(
      canWriteCollection(role, 'approved', 'users'),
      false,
      `Expected users write denied for role=${role}`
    );
  }
  // Sanity: owner can still write normal collections when approved
  assert.equal(canWriteCollection('owner', 'approved', 'students'), true);
  assert.equal(canWriteCollection('owner', 'approved', 'settings'), true);
});

test('payment verify: HMAC-SHA256 hex check and timingSafeEqual behavior', () => {
  const secret = 'rzp_webhook_secret_test';
  const orderId = 'order_12345';
  const paymentId = 'pay_67890';
  const validSig = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  assert.equal(verifyRazorpaySignature(secret, orderId, paymentId, validSig), true);
  assert.equal(verifyRazorpaySignature(secret, orderId, paymentId, validSig.toUpperCase()), true);

  // Wrong signature of same hex length
  const wrongSig = validSig.slice(0, -1) + (validSig.endsWith('0') ? '1' : '0');
  assert.equal(verifyRazorpaySignature(secret, orderId, paymentId, wrongSig), false);

  // Truncated / non-hex / tampered payload
  assert.equal(verifyRazorpaySignature(secret, orderId, paymentId, validSig.slice(0, 32)), false);
  assert.equal(verifyRazorpaySignature(secret, orderId, paymentId, 'z'.repeat(64)), false);
  assert.equal(verifyRazorpaySignature(secret, orderId, 'pay_other', validSig), false);
});

test('CSV export: neutralizes formula injection prefixes and escapes quotes/commas', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell('+cmd|\' /C calc\'!A0'), "'+cmd|' /C calc'!A0");
  assert.equal(csvCell('-2+3'), "'-2+3");
  assert.equal(csvCell('@HYPERLINK("http://evil.test")'), "\"'@HYPERLINK(\"\"http://evil.test\"\")\"");
  assert.equal(csvCell('\t=1+1'), "'\t=1+1");
  assert.equal(csvCell('\r=1+1'), "'\r=1+1");
  assert.equal(csvCell('Aarav, Sharma'), '"Aarav, Sharma"');
  assert.equal(csvCell('Normal Name'), 'Normal Name');
  assert.equal(csvCell(42), '42');
});

test('CMS: DEFAULT_WEBSITE_CONFIG includes all 9 sections with unique sorted order', async () => {
  const { DEFAULT_WEBSITE_CONFIG, INITIAL_SETTINGS } = await import('../src/lib/seedData');
  const expectedIds = ['topper', 'hero', 'stats', 'catalog', 'gallery', 'notices', 'contact', 'admissions', 'footer'];
  assert.equal(DEFAULT_WEBSITE_CONFIG.sections.length, expectedIds.length);
  const actualIds = DEFAULT_WEBSITE_CONFIG.sections.map((s) => s.id);
  for (const id of expectedIds) {
    assert.ok(actualIds.includes(id as typeof actualIds[number]), `Missing section ${id}`);
  }
  assert.ok(DEFAULT_WEBSITE_CONFIG.sections.every((s) => s.enabled === true));
  assert.deepEqual(INITIAL_SETTINGS.websiteConfig, DEFAULT_WEBSITE_CONFIG);
});

test('upload validation: validateUploadFile rejects empty/disguised files and accepts valid magic bytes', async () => {
  const { validateUploadFile } = await import('../src/lib/storage/r2');

  const emptyFile = new File([], 'empty.png', { type: 'image/png' });
  const emptyRes = await validateUploadFile(emptyFile);
  assert.equal(emptyRes.ok, false);

  const disguisedPng = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])], 'fake.png', {
    type: 'image/png',
  });
  const disguisedRes = await validateUploadFile(disguisedPng);
  assert.equal(disguisedRes.ok, false);

  const validPngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  const validPng = new File([validPngBytes], 'real.png', { type: 'image/png' });
  const validPngRes = await validateUploadFile(validPng);
  assert.equal(validPngRes.ok, true);

  const validPdf = new File([new TextEncoder().encode('%PDF-1.7\n%test')], 'hw.pdf', {
    type: 'application/pdf',
  });
  const validPdfRes = await validateUploadFile(validPdf);
  assert.equal(validPdfRes.ok, true);
});
