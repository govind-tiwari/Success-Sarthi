import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_SUPER_ADMIN_EMAIL,
  isSuperAdminEmail,
  resolveServerRole,
} from '../src/lib/server/policy';
import {
  ASSIGNABLE_ROLES,
  canAccessModule,
  canAccessSuperAdmin,
  type PortalModuleKey,
} from '../src/lib/auth/permissions';
import { SCHOOL_IMAGES } from '../src/lib/seedData';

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

async function loadImpersonation() {
  return await import('../src/lib/server/impersonation');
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

// ---------------------------------------------------------------------------
// 1. Role hierarchy & provisioning
// ---------------------------------------------------------------------------

test('role hierarchy: verified govindtiwari1998@gmail.com resolves to super_admin with isProtectedAdmin=true', () => {
  withEnv({ SUPER_ADMIN_EMAIL: undefined, ADMIN_NOTIFICATION_EMAIL: undefined }, () => {
    assert.equal(DEFAULT_SUPER_ADMIN_EMAIL, 'govindtiwari1998@gmail.com');
    assert.equal(isSuperAdminEmail('govindtiwari1998@gmail.com', true), true);
    assert.equal(isSuperAdminEmail('GovindTiwari1998@GMAIL.com', true), true);

    assert.deepEqual(
      resolveServerRole({
        email: 'govindtiwari1998@gmail.com',
        emailVerified: true,
        existingRole: null,
      }),
      { role: 'super_admin', isProtectedAdmin: true }
    );

    assert.deepEqual(
      resolveServerRole({
        email: 'GovindTiwari1998@gmail.com',
        emailVerified: true,
        existingRole: 'parent',
      }),
      { role: 'super_admin', isProtectedAdmin: true }
    );
  });
});

test('role hierarchy: unverified govindtiwari1998@gmail.com resolves to visitor with isProtectedAdmin=false', () => {
  withEnv({ SUPER_ADMIN_EMAIL: undefined, ADMIN_NOTIFICATION_EMAIL: undefined }, () => {
    assert.equal(isSuperAdminEmail('govindtiwari1998@gmail.com', false), false);
    assert.deepEqual(
      resolveServerRole({
        email: 'govindtiwari1998@gmail.com',
        emailVerified: false,
        existingRole: null,
      }),
      { role: 'visitor', isProtectedAdmin: false }
    );
    assert.deepEqual(
      resolveServerRole({
        email: 'govindtiwari1998@gmail.com',
        emailVerified: false,
        existingRole: 'super_admin',
      }),
      { role: 'visitor', isProtectedAdmin: false }
    );
  });
});

test('role hierarchy: unverified/unprotected existingRole=super_admin spoofing is downgraded to visitor', () => {
  withEnv({ SUPER_ADMIN_EMAIL: undefined, ADMIN_NOTIFICATION_EMAIL: undefined }, () => {
    assert.deepEqual(
      resolveServerRole({
        email: 'attacker@example.com',
        emailVerified: true,
        existingRole: 'super_admin',
        existingProtected: false,
      }),
      { role: 'visitor', isProtectedAdmin: false }
    );
    assert.deepEqual(
      resolveServerRole({
        email: 'attacker@example.com',
        emailVerified: true,
        existingRole: 'SUPER_ADMIN',
      }),
      { role: 'visitor', isProtectedAdmin: false }
    );
  });
});

test('role hierarchy: canAccessSuperAdmin & super_admin module are strictly gated to approved super_admin', () => {
  assert.equal(canAccessSuperAdmin('super_admin', 'approved'), true);
  assert.equal(canAccessModule('super_admin', 'approved', 'super_admin'), true);

  const nonSuperRoles = ['owner', 'admin', 'executive', 'staff', 'teacher', 'parent', 'visitor'];
  for (const role of nonSuperRoles) {
    assert.equal(canAccessSuperAdmin(role, 'approved'), false, `canAccessSuperAdmin must be false for ${role}`);
    assert.equal(
      canAccessModule(role, 'approved', 'super_admin'),
      false,
      `canAccessModule(super_admin) must be false for ${role}`
    );
  }

  for (const status of ['suspended', 'pending_review'] as const) {
    assert.equal(canAccessSuperAdmin('super_admin', status), false, `canAccessSuperAdmin must be false for ${status}`);
    assert.equal(
      canAccessModule('super_admin', status, 'super_admin'),
      false,
      `canAccessModule(super_admin) must be false for ${status}`
    );
  }
});

test('role hierarchy: ASSIGNABLE_ROLES excludes super_admin', () => {
  assert.equal((ASSIGNABLE_ROLES as readonly string[]).includes('super_admin'), false);
  assert.deepEqual([...ASSIGNABLE_ROLES], ['owner', 'executive', 'staff', 'teacher', 'parent']);
});

test('role hierarchy: super_admin is strictly separated from school modules and overview', () => {
  assert.equal(canAccessModule('super_admin', 'approved', 'super_admin'), true);

  const schoolModules: PortalModuleKey[] = [
    'overview',
    'cms',
    'people',
    'attendance',
    'billing',
    'academics',
    'notices',
    'operations',
    'studio',
    'audit',
    'settings',
  ];
  for (const mod of schoolModules) {
    assert.equal(
      canAccessModule('super_admin', 'approved', mod),
      false,
      `Expected super_admin blocked from school module ${mod}`
    );
    assert.equal(
      canAccessModule('super_admin', 'suspended', mod),
      false,
      `Expected suspended super_admin blocked from ${mod}`
    );
    assert.equal(
      canAccessModule('super_admin', 'pending_review', mod),
      false,
      `Expected pending_review super_admin blocked from ${mod}`
    );
  }
});

test('impersonation cache invalidation and SEO metadata routes exist', async () => {
  const { invalidateImpersonationCache } = await loadImpersonation();
  assert.equal(typeof invalidateImpersonationCache, 'function');
  assert.doesNotThrow(() => invalidateImpersonationCache('imp_nonexistent'));
  assert.doesNotThrow(() => invalidateImpersonationCache());

  assert.equal(fs.existsSync(path.join(ROOT_DIR, 'src', 'app', 'robots.ts')), true, 'Expected src/app/robots.ts to exist');
  assert.equal(fs.existsSync(path.join(ROOT_DIR, 'src', 'app', 'sitemap.ts')), true, 'Expected src/app/sitemap.ts to exist');
});

// ---------------------------------------------------------------------------
// 2. Impersonation token security
// ---------------------------------------------------------------------------

test('impersonation: signImpersonationToken / verifyImpersonationToken roundtrip for Admin, Teacher, and Student targets', async () => {
  await withEnv({ IMPERSONATION_SESSION_SECRET: 'super-admin-impersonation-test-secret-001' }, async () => {
    const { signImpersonationToken, verifyImpersonationToken, MAX_IMPERSONATION_TTL_MS } = await loadImpersonation();

    const targets = [
      {
        label: 'Admin (owner)',
        targetUserId: 'uid_owner_1',
        targetUserEmail: 'principal@school.test',
        targetUserName: 'Principal Sharma',
        targetUserRole: 'owner',
        targetUserType: 'staff' as const,
      },
      {
        label: 'Teacher',
        targetUserId: 'uid_teacher_7',
        targetUserEmail: 'teacher@school.test',
        targetUserName: 'Meera Nair',
        targetUserRole: 'teacher',
        targetUserType: 'staff' as const,
      },
      {
        label: 'Student (parent)',
        targetUserId: 'stu_42',
        targetUserEmail: null,
        targetUserName: 'Aarav Verma',
        targetUserRole: 'parent',
        targetUserType: 'student' as const,
      },
      {
        label: 'Student (student)',
        targetUserId: 'stu_99',
        targetUserEmail: null,
        targetUserName: 'Diya Patel',
        targetUserRole: 'student',
        targetUserType: 'student' as const,
      },
    ];

    for (const target of targets) {
      const token = signImpersonationToken({
        sessionId: `imp_${target.targetUserId}`,
        superAdminUid: 'uid_super_1',
        superAdminEmail: DEFAULT_SUPER_ADMIN_EMAIL,
        targetUserId: target.targetUserId,
        targetUserEmail: target.targetUserEmail,
        targetUserName: target.targetUserName,
        targetUserRole: target.targetUserRole,
        targetUserType: target.targetUserType,
        schoolId: 'success-sarthi',
        reason: `Support review for ${target.label}`,
      });

      const verified = verifyImpersonationToken(token);
      assert.ok(verified, `Roundtrip failed for ${target.label}`);
      assert.equal(verified.sessionId, `imp_${target.targetUserId}`);
      assert.equal(verified.superAdminUid, 'uid_super_1');
      assert.equal(verified.superAdminEmail, DEFAULT_SUPER_ADMIN_EMAIL);
      assert.equal(verified.targetUserId, target.targetUserId);
      assert.equal(verified.targetUserName, target.targetUserName);
      assert.equal(verified.targetUserRole, target.targetUserRole);
      assert.equal(verified.targetUserType, target.targetUserType);
      assert.equal(verified.schoolId, 'success-sarthi');
      assert.ok(verified.exp > verified.iat);
      assert.ok(verified.exp <= verified.iat + MAX_IMPERSONATION_TTL_MS);
    }
  });
});

test('impersonation: rejects tampered signature and tampered payload', async () => {
  await withEnv({ IMPERSONATION_SESSION_SECRET: 'super-admin-impersonation-test-secret-002' }, async () => {
    const { signImpersonationToken, verifyImpersonationToken } = await loadImpersonation();

    const token = signImpersonationToken({
      sessionId: 'imp_tamper_1',
      superAdminUid: 'uid_super_1',
      superAdminEmail: DEFAULT_SUPER_ADMIN_EMAIL,
      targetUserId: 'uid_teacher_1',
      targetUserName: 'Teacher One',
      targetUserRole: 'teacher',
      targetUserType: 'staff',
      schoolId: 'success-sarthi',
      reason: 'Verify grading view',
    });

    const [body, sig] = token.split('.');
    const flipped = sig[0] === 'a' ? 'b' : 'a';
    assert.equal(verifyImpersonationToken(`${body}.${flipped}${sig.slice(1)}`), null);

    // Tamper payload (escalate targetUserRole) while keeping original signature
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    parsed.targetUserRole = 'owner';
    const tamperedBody = Buffer.from(JSON.stringify(parsed)).toString('base64url');
    assert.equal(verifyImpersonationToken(`${tamperedBody}.${sig}`), null);
  });
});

test('impersonation: rejects expired tokens (exp <= Date.now())', async () => {
  const secret = 'super-admin-impersonation-test-secret-003';
  await withEnv({ IMPERSONATION_SESSION_SECRET: secret }, async () => {
    const { verifyImpersonationToken } = await loadImpersonation();
    const key = crypto.createHash('sha256').update(secret).digest();
    const expiredPayload = {
      sessionId: 'imp_expired_1',
      superAdminUid: 'uid_super_1',
      superAdminEmail: DEFAULT_SUPER_ADMIN_EMAIL,
      targetUserId: 'uid_teacher_1',
      targetUserName: 'Teacher One',
      targetUserRole: 'teacher',
      targetUserType: 'staff',
      schoolId: 'success-sarthi',
      reason: 'Expired session test',
      iat: Date.now() - 60_000,
      exp: Date.now() - 1_000,
    };
    const body = Buffer.from(JSON.stringify(expiredPayload)).toString('base64url');
    const sig = crypto.createHmac('sha256', key).update(body).digest('base64url');
    assert.equal(verifyImpersonationToken(`${body}.${sig}`), null);
  });
});

test('impersonation: malformed tokens and malformed cookie %E0%A4%A return null without throwing', async () => {
  await withEnv({ IMPERSONATION_SESSION_SECRET: 'super-admin-impersonation-test-secret-004' }, async () => {
    const {
      IMPERSONATION_COOKIE,
      readImpersonationTokenFromRequest,
      verifyImpersonationToken,
    } = await loadImpersonation();

    for (const bad of ['', null, undefined, 'single-segment', 'a.b.c', '.missingbody', 'missingSig.', 'not!base64.sig']) {
      assert.doesNotThrow(() => {
        assert.equal(verifyImpersonationToken(bad), null);
      });
    }

    const malformedReq = new Request('https://example.test/api/erp', {
      headers: {
        cookie: `${IMPERSONATION_COOKIE}=%E0%A4%A`,
      },
    });
    assert.doesNotThrow(() => {
      const token = readImpersonationTokenFromRequest(malformedReq);
      assert.equal(token, null);
      assert.equal(verifyImpersonationToken(token), null);
    });
  });
});

test('impersonation: readImpersonationTokenFromRequest prefers x-impersonation-token header and parses cookie cleanly', async () => {
  await withEnv({ IMPERSONATION_SESSION_SECRET: 'super-admin-impersonation-test-secret-005' }, async () => {
    const {
      IMPERSONATION_COOKIE,
      IMPERSONATION_HEADER,
      readImpersonationTokenFromRequest,
    } = await loadImpersonation();

    const bothReq = new Request('https://example.test/api/erp', {
      headers: {
        [IMPERSONATION_HEADER]: 'header.token.value',
        cookie: `other=1; ${IMPERSONATION_COOKIE}=${encodeURIComponent('cookie.token.value')}; tail=2`,
      },
    });
    assert.equal(readImpersonationTokenFromRequest(bothReq), 'header.token.value');

    const cookieOnlyReq = new Request('https://example.test/api/erp', {
      headers: {
        cookie: `other=1; ${IMPERSONATION_COOKIE}=${encodeURIComponent('cookie.token.value')}; tail=2`,
      },
    });
    assert.equal(readImpersonationTokenFromRequest(cookieOnlyReq), 'cookie.token.value');

    const emptyReq = new Request('https://example.test/api/erp');
    assert.equal(readImpersonationTokenFromRequest(emptyReq), null);
  });
});

test('impersonation: resolveActiveImpersonation enforces approved super_admin and matching superAdminUid', async () => {
  await withEnv({ IMPERSONATION_SESSION_SECRET: 'super-admin-impersonation-test-secret-006' }, async () => {
    const {
      IMPERSONATION_HEADER,
      resolveActiveImpersonation,
      signImpersonationToken,
    } = await loadImpersonation();

    const token = signImpersonationToken({
      sessionId: 'imp_resolve_1',
      superAdminUid: 'uid_super_1',
      superAdminEmail: DEFAULT_SUPER_ADMIN_EMAIL,
      targetUserId: 'uid_teacher_1',
      targetUserName: 'Teacher One',
      targetUserRole: 'teacher',
      targetUserType: 'staff',
      schoolId: 'success-sarthi',
      reason: 'Inspect timetable bug',
    });

    const req = new Request('https://example.test/api/erp', {
      headers: { [IMPERSONATION_HEADER]: token },
    });

    // Non-super-admin cannot resolve impersonation even with valid token
    assert.equal(
      await resolveActiveImpersonation(null, req, {
        internalUserId: 'uid_super_1',
        role: 'owner',
        approvalStatus: 'approved',
      }),
      null
    );

    // Suspended super_admin cannot resolve impersonation
    assert.equal(
      await resolveActiveImpersonation(null, req, {
        internalUserId: 'uid_super_1',
        role: 'super_admin',
        approvalStatus: 'suspended',
      }),
      null
    );

    // Mismatched superAdminUid is rejected
    assert.equal(
      await resolveActiveImpersonation(null, req, {
        internalUserId: 'uid_super_other',
        role: 'super_admin',
        approvalStatus: 'approved',
      }),
      null
    );

    // Valid approved super_admin resolves cleanly
    const ctx = await resolveActiveImpersonation(null, req, {
      internalUserId: 'uid_super_1',
      role: 'super_admin',
      approvalStatus: 'approved',
    });
    assert.ok(ctx);
    assert.equal(ctx.sessionId, 'imp_resolve_1');
    assert.equal(ctx.targetUserId, 'uid_teacher_1');
    assert.equal(ctx.targetUserRole, 'teacher');
    assert.equal(ctx.schoolId, 'success-sarthi');
  });
});

// ---------------------------------------------------------------------------
// 3. Migration 0009_super_admin_and_impersonation.sql integrity check
// ---------------------------------------------------------------------------

test('migration 0009_super_admin_and_impersonation.sql defines super_admin, hardened RPC, and RLS-locked impersonation tables', () => {
  const migrationPath = path.join(ROOT_DIR, 'supabase', 'migrations', '0009_super_admin_and_impersonation.sql');
  assert.equal(fs.existsSync(migrationPath), true, 'Expected 0009_super_admin_and_impersonation.sql to exist');

  const sql = fs.readFileSync(migrationPath, 'utf8');
  const lower = sql.toLowerCase();

  // Expands user_profiles_role_check with 'super_admin'
  assert.match(lower, /user_profiles_role_check[\s\S]*'super_admin'/);

  // Provisions govindtiwari1998@gmail.com
  assert.match(lower, /govindtiwari1998@gmail\.com/);
  assert.match(lower, /role\s*=\s*'super_admin'/);

  // Hardens upsert_user_profile search_path and revokes from public, anon, authenticated
  assert.match(lower, /set\s+search_path\s*=\s*public,\s*pg_temp/);
  assert.match(lower, /revoke\s+execute\s+on\s+function\s+%s\s+from\s+public,\s*anon,\s*authenticated/);
  assert.match(lower, /grant\s+execute\s+on\s+function\s+%s\s+to\s+service_role/);

  // Creates impersonation_sessions & impersonation_audit_logs with RLS enabled
  assert.match(lower, /create\s+table\s+if\s+not\s+exists\s+public\.impersonation_sessions/);
  assert.match(lower, /alter\s+table\s+public\.impersonation_sessions\s+enable\s+row\s+level\s+security/);
  assert.match(lower, /create\s+table\s+if\s+not\s+exists\s+public\.impersonation_audit_logs/);
  assert.match(lower, /alter\s+table\s+public\.impersonation_audit_logs\s+enable\s+row\s+level\s+security/);

  // No client-side RLS policies should grant direct browser access
  assert.equal(/\bcreate\s+policy\b/i.test(sql), false);
});

// ---------------------------------------------------------------------------
// 4. Image optimization & caching regression check
// ---------------------------------------------------------------------------

test('images: SCHOOL_IMAGES entries point to optimized <200KB .webp files on disk', () => {
  const expectedKeys = ['campus', 'classroom', 'lab', 'library', 'crest'] as const;
  const maxBytes = 200 * 1024;

  for (const key of expectedKeys) {
    const urlPath = SCHOOL_IMAGES[key];
    assert.ok(urlPath, `Missing SCHOOL_IMAGES.${key}`);
    assert.ok(
      urlPath.startsWith('/assets/images/') && urlPath.endsWith('.webp'),
      `SCHOOL_IMAGES.${key} (${urlPath}) must point to a .webp file in /assets/images/`
    );

    const diskPath = path.join(ROOT_DIR, 'public', urlPath.replace(/^\/+/, ''));
    assert.equal(fs.existsSync(diskPath), true, `Missing optimized image on disk: ${diskPath}`);
    const stat = fs.statSync(diskPath);
    assert.ok(stat.size > 0, `Image ${diskPath} must be non-empty`);
    assert.ok(
      stat.size < maxBytes,
      `Image ${urlPath} is ${stat.size} bytes; expected < ${maxBytes} bytes (200 KB)`
    );
  }
});

test('next.config.mjs defines Cache-Control headers for /assets/images/:path*', async () => {
  const mod = await import('../next.config.mjs');
  const nextConfig = mod.default;
  assert.equal(typeof nextConfig.headers, 'function');

  const headerRules = await nextConfig.headers();
  const imagesRule = headerRules.find((r: { source: string }) => r.source === '/assets/images/:path*');
  assert.ok(imagesRule, 'Expected headers() rule for /assets/images/:path* in next.config.mjs');

  const cacheControl = imagesRule.headers.find(
    (h: { key: string; value: string }) => h.key.toLowerCase() === 'cache-control'
  );
  assert.ok(cacheControl, 'Expected Cache-Control header on /assets/images/:path*');
  assert.match(cacheControl.value, /public/);
  assert.match(cacheControl.value, /max-age=\d+/);
});
