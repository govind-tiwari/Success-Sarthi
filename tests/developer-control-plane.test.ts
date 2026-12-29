import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_SUPER_ADMIN_EMAIL,
  resolveServerRole,
} from '../src/lib/server/policy';
import {
  redactSensitiveObject,
  redactSensitiveString,
} from '../src/lib/server/devRedaction';

// Allow importing modules that guard with `import 'server-only'` under `npx tsx --test`
const require = createRequire(import.meta.url);
const serverOnlyPath = require.resolve('server-only');
require.cache[serverOnlyPath] = {
  id: serverOnlyPath,
  filename: serverOnlyPath,
  loaded: true,
  exports: {},
} as NodeModule;

const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));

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

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function decodeBase32ForTest(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    assert.notEqual(idx, -1, `Invalid base32 char: ${cleaned[i]}`);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotpForTest(secretBase32: string, stepOffset = 0): string {
  const key = decodeBase32ForTest(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / 30) + stepOffset;
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

async function loadDevCrypto() {
  return await import('../src/lib/server/devCrypto');
}

async function loadErrorTracker() {
  return await import('../src/lib/server/errorTracker');
}

async function loadDevAudit() {
  return await import('../src/lib/server/devAudit');
}

// ---------------------------------------------------------------------------
// 1. Single Super Admin invariant
// ---------------------------------------------------------------------------

test('single super admin invariant: verified primary email resolves to super_admin', () => {
  withEnv({ SUPER_ADMIN_EMAIL: undefined, ADMIN_NOTIFICATION_EMAIL: undefined }, () => {
    assert.deepEqual(
      resolveServerRole({
        email: DEFAULT_SUPER_ADMIN_EMAIL,
        emailVerified: true,
        existingRole: null,
      }),
      { role: 'super_admin', isProtectedAdmin: true }
    );
    assert.deepEqual(
      resolveServerRole({
        email: 'GovindTiwari1998@GMAIL.COM',
        emailVerified: true,
        existingRole: 'teacher',
      }),
      { role: 'super_admin', isProtectedAdmin: true }
    );
  });
});

test('single super admin invariant: second verified email with super_admin + existingProtected resolves strictly to owner', () => {
  withEnv({ SUPER_ADMIN_EMAIL: undefined, ADMIN_NOTIFICATION_EMAIL: undefined }, () => {
    const res = resolveServerRole({
      email: 'second-admin@example.com',
      emailVerified: true,
      existingRole: 'super_admin',
      existingProtected: true,
    });
    assert.deepEqual(res, { role: 'owner', isProtectedAdmin: true });
    assert.notEqual(res.role, 'super_admin');
  });
});

test('single super admin invariant: unverified email resolves to visitor', () => {
  withEnv({ SUPER_ADMIN_EMAIL: undefined, ADMIN_NOTIFICATION_EMAIL: undefined }, () => {
    assert.deepEqual(
      resolveServerRole({
        email: DEFAULT_SUPER_ADMIN_EMAIL,
        emailVerified: false,
        existingRole: 'super_admin',
        existingProtected: false,
      }),
      { role: 'visitor', isProtectedAdmin: false }
    );
    assert.deepEqual(
      resolveServerRole({
        email: 'unverified@example.com',
        emailVerified: false,
        existingRole: 'super_admin',
      }),
      { role: 'visitor', isProtectedAdmin: false }
    );
  });
});

// ---------------------------------------------------------------------------
// 2. AES-256-GCM encryption & masking (devCrypto.ts)
// ---------------------------------------------------------------------------

test('devCrypto: encryptSecret -> decryptSecret roundtrip and unique IVs per encryption', async () => {
  await withEnv(
    { DEVELOPER_CONFIG_MASTER_KEY: 'unit-test-master-key-for-aes-256-gcm-roundtrip-01' },
    async () => {
      const { encryptSecret, decryptSecret, getConfigMasterKeyInfo } = await loadDevCrypto();

      const keyInfo = getConfigMasterKeyInfo();
      assert.equal(keyInfo.source, 'dedicated');
      assert.equal(keyInfo.isPersistent, true);

      const plaintext = 'cfut_example_secret_value_1234567890';
      const a = encryptSecret(plaintext);
      const b = encryptSecret(plaintext);

      assert.notEqual(a.iv, b.iv, 'Identical plaintexts must use distinct random IVs');
      assert.notEqual(a.ciphertext, b.ciphertext, 'Distinct IVs must produce distinct ciphertexts');
      assert.equal(decryptSecret(a), plaintext);
      assert.equal(decryptSecret(b), plaintext);
    }
  );
});

test('devCrypto: decryptSecret throws on tampered authTag', async () => {
  await withEnv(
    { DEVELOPER_CONFIG_MASTER_KEY: 'unit-test-master-key-for-aes-256-gcm-tamper-02' },
    async () => {
      const { encryptSecret, decryptSecret } = await loadDevCrypto();
      const payload = encryptSecret('top-secret-db-password');

      const tagBytes = Buffer.from(payload.authTag, 'base64');
      tagBytes[0] = tagBytes[0] ^ 0xff;
      const tampered = { ...payload, authTag: tagBytes.toString('base64') };

      assert.throws(() => decryptSecret(tampered));
    }
  );
});

test('devCrypto: maskSecret never leaks raw secret values', async () => {
  const { maskSecret } = await loadDevCrypto();

  assert.equal(maskSecret(''), '');

  const shortSecret = 'abcd1234';
  const shortMasked = maskSecret(shortSecret);
  assert.equal(shortMasked.includes(shortSecret), false);
  assert.equal(shortMasked, '••••••••');

  const longSecret = 'sk_live_9876543210abcdef';
  const longMasked = maskSecret(longSecret);
  assert.equal(longMasked.includes(longSecret), false);
  assert.equal(longMasked.includes('9876543210'), false);
  assert.match(longMasked, /^sk••••••cdef$/);
});

// ---------------------------------------------------------------------------
// 3. RFC 6238 TOTP & Step-Up token (devCrypto.ts)
// ---------------------------------------------------------------------------

test('devCrypto: verifyTotpCode validates current RFC 6238 HMAC-SHA1 code and rejects wrong codes', async () => {
  const { verifyTotpCode } = await loadDevCrypto();
  const secretBase32 = 'JBSWY3DPEHPK3PXP'; // classic RFC test base32 secret

  const validCode = generateTotpForTest(secretBase32, 0);
  assert.match(validCode, /^\d{6}$/);
  assert.equal(verifyTotpCode(secretBase32, validCode), true);

  const wrongCode = validCode === '000000' ? '111111' : '000000';
  assert.equal(verifyTotpCode(secretBase32, wrongCode), false);
  assert.equal(verifyTotpCode(secretBase32, '12345'), false);
  assert.equal(verifyTotpCode(secretBase32, 'abcdef'), false);
  assert.equal(verifyTotpCode('', validCode), false);
});

test('devCrypto: step-up token roundtrip, tamper rejection, expiry rejection, and uid binding', async () => {
  await withEnv(
    { DEVELOPER_CONFIG_MASTER_KEY: 'unit-test-master-key-for-stepup-token-03' },
    async () => {
      const { signStepUpToken, verifyStepUpToken, getConfigMasterKeyInfo } = await loadDevCrypto();

      const token = signStepUpToken({
        uid: 'dev_uid_primary',
        email: DEFAULT_SUPER_ADMIN_EMAIL,
        method: 'totp',
        ttlMs: 60_000,
      });

      const ok = verifyStepUpToken(token, 'dev_uid_primary');
      assert.equal(ok.valid, true);
      assert.equal(ok.method, 'totp');
      assert.ok(typeof ok.exp === 'number' && ok.exp > Date.now());

      // Mismatched expectedUid
      assert.deepEqual(verifyStepUpToken(token, 'other_uid'), { valid: false });

      // Tampered signature
      const [body, sig] = token.split('.');
      const flippedSig = `${sig[0] === 'a' ? 'b' : 'a'}${sig.slice(1)}`;
      assert.deepEqual(verifyStepUpToken(`${body}.${flippedSig}`, 'dev_uid_primary'), { valid: false });

      // Tampered payload
      const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      payload.uid = 'attacker_uid';
      const tamperedBody = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
      assert.deepEqual(verifyStepUpToken(`${tamperedBody}.${sig}`, 'attacker_uid'), { valid: false });

      // Expired step-up token (signed directly with the same derived step-up key)
      const { key } = getConfigMasterKeyInfo();
      const signingKey = crypto.createHash('sha256').update(key).update(':dev-stepup-v1').digest();
      const expiredPayload = {
        uid: 'dev_uid_primary',
        email: DEFAULT_SUPER_ADMIN_EMAIL,
        method: 'totp',
        iat: Date.now() - 120_000,
        exp: Date.now() - 1_000,
      };
      const expiredBody = Buffer.from(JSON.stringify(expiredPayload), 'utf8').toString('base64url');
      const expiredSig = crypto.createHmac('sha256', signingKey).update(expiredBody).digest('base64url');
      assert.deepEqual(verifyStepUpToken(`${expiredBody}.${expiredSig}`, 'dev_uid_primary'), {
        valid: false,
      });

      // Malformed inputs
      assert.deepEqual(verifyStepUpToken(null, 'dev_uid_primary'), { valid: false });
      assert.deepEqual(verifyStepUpToken('not-a-valid-token', 'dev_uid_primary'), { valid: false });
    }
  );
});

// ---------------------------------------------------------------------------
// 4. Redaction (devRedaction.ts)
// ---------------------------------------------------------------------------

test('devRedaction: scrubs Bearer, JWT, cfut_, sk_, AIza, JSON password, and PEM keys from strings', () => {
  const bearerToken = 'ya29.a0AfH6SMFakeBearerTokenValue987654';
  const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
  const cfToken = ['cfut', '1234567890abcdef1234'].join('_');
  const skToken = ['sk', 'live', '51FakeStripeSecretKey9999'].join('_');
  const googleKey = ['AIza', 'SyFakeGoogleApiKey1234567890abcde'].join('');
  const jsonSecret = '{"user":"admin","password":"MySuperSecretPassword!"}';
  const pem = [
    '-----BEGIN PRIVATE KEY-----',
    'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQ',
    '-----END PRIVATE KEY-----',
  ].join('\n');

  const input = [
    `Authorization: Bearer ${bearerToken}`,
    `jwt=${jwt}`,
    `cf=${cfToken}`,
    `stripe=${skToken}`,
    `google=${googleKey}`,
    `body=${jsonSecret}`,
    pem,
  ].join('\n');

  const scrubbed = redactSensitiveString(input);

  for (const leaked of [bearerToken, jwt, cfToken, skToken, googleKey, 'MySuperSecretPassword!', 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQ']) {
    assert.equal(scrubbed.includes(leaked), false, `Expected redacted string not to contain ${leaked.slice(0, 12)}...`);
  }
  assert.match(scrubbed, /Bearer \[REDACTED\]/);
  assert.match(scrubbed, /\[REDACTED_JWT\]/);
  assert.match(scrubbed, /\[REDACTED_CF_TOKEN\]/);
  assert.match(scrubbed, /\[REDACTED_API_KEY\]/);
  assert.match(scrubbed, /\[REDACTED_GOOGLE_KEY\]/);
  assert.match(scrubbed, /"password":"\[REDACTED\]"/);
  assert.match(scrubbed, /\[REDACTED_PRIVATE_KEY\]/);
});

test('devRedaction: recursively redacts sensitive object keys while preserving safe fields', () => {
  const input = {
    route: '/api/developer/health',
    status: 200,
    secret: 'top-secret',
    nested: {
      token: 'tok_abc123',
      service_role: 'sr_secret_value',
      apiKey: 'AIzaSyNestedFakeKey1234567890abcd',
      headers: {
        authorization: 'Bearer hidden-token-value',
        'x-request-id': 'req_42',
      },
    },
    items: [{ token: 'item-secret', label: 'ok' }],
  };

  const out = redactSensitiveObject(input) as Record<string, any>;

  assert.equal(out.route, '/api/developer/health');
  assert.equal(out.status, 200);
  assert.equal(out.secret, '[REDACTED]');
  assert.equal(out.nested.token, '[REDACTED]');
  assert.equal(out.nested.service_role, '[REDACTED]');
  assert.equal(out.nested.apiKey, '[REDACTED]');
  assert.equal(out.nested.headers.authorization, '[REDACTED]');
  assert.equal(out.nested.headers['x-request-id'], 'req_42');
  assert.equal(out.items[0].token, '[REDACTED]');
  assert.equal(out.items[0].label, 'ok');
});

// ---------------------------------------------------------------------------
// 5. Error fingerprinting (errorTracker.ts)
// ---------------------------------------------------------------------------

test('errorTracker: identical errors differing only by UUID or number share the same fingerprint', async () => {
  const { computeErrorFingerprint } = await loadErrorTracker();

  const fp1 = computeErrorFingerprint(
    'DatabaseError',
    'fee-billing',
    '/api/billing',
    'Failed to load invoice 12345 for student 550e8400-e29b-41d4-a716-446655440000'
  );
  const fp2 = computeErrorFingerprint(
    'DatabaseError',
    'fee-billing',
    '/api/billing',
    'Failed to load invoice 998877 for student 6ba7b810-9dad-11d1-80b4-00c04fd430c8'
  );
  assert.equal(fp1, fp2);
  assert.match(fp1, /^[0-9a-f]{64}$/);
});

test('errorTracker: different routes or error types produce different fingerprints', async () => {
  const { computeErrorFingerprint } = await loadErrorTracker();

  const base = computeErrorFingerprint('TypeError', 'portal', '/api/students', 'Cannot read property id');
  const diffRoute = computeErrorFingerprint('TypeError', 'portal', '/api/attendance', 'Cannot read property id');
  const diffType = computeErrorFingerprint('ReferenceError', 'portal', '/api/students', 'Cannot read property id');
  const diffComp = computeErrorFingerprint('TypeError', 'worker', '/api/students', 'Cannot read property id');

  assert.notEqual(base, diffRoute);
  assert.notEqual(base, diffType);
  assert.notEqual(base, diffComp);
});

// ---------------------------------------------------------------------------
// 6. Migration 0011_developer_control_plane.sql static security verification
// ---------------------------------------------------------------------------

test('migration 0011_developer_control_plane.sql enforces single super admin, append-only audit, RLS, and locked RPCs', () => {
  const migrationPath = path.join(ROOT_DIR, 'supabase', 'migrations', '0011_developer_control_plane.sql');
  assert.equal(fs.existsSync(migrationPath), true, 'Expected 0011_developer_control_plane.sql to exist');

  const sql = fs.readFileSync(migrationPath, 'utf8');
  const lower = sql.toLowerCase();

  // Single Super Admin partial unique index
  assert.match(lower, /create\s+unique\s+index\s+if\s+not\s+exists\s+uq_single_super_admin/);
  assert.match(lower, /where\s+role\s*=\s*'super_admin'/);

  // All 4 developer control plane tables + RLS enabled + zero client CREATE POLICY
  const tables = [
    'developer_config_entries',
    'developer_config_history',
    'developer_error_events',
    'developer_audit_logs',
  ];
  for (const tbl of tables) {
    assert.match(lower, new RegExp(`create\\s+table\\s+if\\s+not\\s+exists\\s+public\\.${tbl}\\b`));
    assert.match(
      lower,
      new RegExp(`alter\\s+table\\s+public\\.${tbl}\\s+enable\\s+row\\s+level\\s+security`)
    );
  }
  assert.equal(/\bcreate\s+policy\b/i.test(sql), false, 'Zero client RLS policies should be defined');

  // Append-only trigger on developer_audit_logs
  assert.match(lower, /create\s+or\s+replace\s+function\s+public\.prevent_developer_audit_mutation\s*\(/);
  assert.match(lower, /before\s+update\s+or\s+delete\s+on\s+public\.developer_audit_logs/);
  assert.match(lower, /execute\s+function\s+public\.prevent_developer_audit_mutation\s*\(\)/);

  // All 6 dev_db_* RPCs with locked search_path, revoked from public/anon/authenticated, granted to service_role
  const rpcs = [
    'dev_db_health\\(\\)',
    'dev_db_tables\\(\\)',
    'dev_db_table_schema\\(text\\)',
    'dev_db_orphan_check\\(\\)',
    'dev_db_migration_status\\(\\)',
    'dev_db_readonly_query\\(text,\\s*integer\\)',
  ];
  const fnNames = [
    'dev_db_health',
    'dev_db_tables',
    'dev_db_table_schema',
    'dev_db_orphan_check',
    'dev_db_migration_status',
    'dev_db_readonly_query',
  ];
  for (let i = 0; i < rpcs.length; i++) {
    const fnRegex = new RegExp(
      `create\\s+or\\s+replace\\s+function\\s+public\\.${fnNames[i]}\\s*\\([\\s\\S]*?set\\s+search_path\\s*=\\s*public,\\s*pg_temp`,
      'i'
    );
    assert.match(sql, fnRegex, `RPC ${fnNames[i]} must declare set search_path = public, pg_temp`);
    assert.match(
      lower,
      new RegExp(`revoke\\s+execute\\s+on\\s+function\\s+public\\.${rpcs[i]}\\s+from\\s+public,\\s*anon,\\s*authenticated`),
      `RPC ${fnNames[i]} must revoke execute from public, anon, authenticated`
    );
    assert.match(
      lower,
      new RegExp(`grant\\s+execute\\s+on\\s+function\\s+public\\.${rpcs[i]}\\s+to\\s+service_role`),
      `RPC ${fnNames[i]} must grant execute to service_role`
    );
  }

  // dev_db_readonly_query blocks mutating SQL keywords and restricts statements to select/with/explain
  const readonlySectionIdx = lower.indexOf('create or replace function public.dev_db_readonly_query');
  assert.ok(readonlySectionIdx > -1, 'Missing dev_db_readonly_query body');
  const readonlyBody = lower.slice(readonlySectionIdx);
  assert.match(readonlyBody, /\^\(select\|with\|explain\)/);
  for (const kw of ['insert', 'update', 'delete', 'drop', 'alter', 'truncate', 'create', 'grant', 'revoke', 'copy']) {
    assert.match(readonlyBody, new RegExp(`\\b${kw}\\b`), `dev_db_readonly_query must block ${kw}`);
  }
});

// ---------------------------------------------------------------------------
// 7. Rate limiter (devAudit.ts)
// ---------------------------------------------------------------------------

test('devAudit: enforceDevRateLimit allows up to maxRequests and blocks next request with retryAfterSec > 0', async () => {
  const { enforceDevRateLimit } = await loadDevAudit();
  const bucket = `test-rate-limit-${crypto.randomUUID()}`;
  const otherBucket = `test-rate-limit-other-${crypto.randomUUID()}`;

  for (let i = 0; i < 3; i++) {
    const res = enforceDevRateLimit(bucket, 3, 60_000);
    assert.equal(res.allowed, true, `Expected request ${i + 1} to be allowed`);
    assert.equal(res.retryAfterSec, 0);
  }

  const blocked = enforceDevRateLimit(bucket, 3, 60_000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec > 0, `Expected retryAfterSec > 0, got ${blocked.retryAfterSec}`);

  // Separate bucket remains unaffected
  const independent = enforceDevRateLimit(otherBucket, 3, 60_000);
  assert.equal(independent.allowed, true);
  assert.equal(independent.retryAfterSec, 0);
});
