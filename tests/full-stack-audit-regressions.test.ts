import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';

// Allow importing modules that guard with `import 'server-only'` under `tsx --test`
const require = createRequire(import.meta.url);
const serverOnlyPath = require.resolve('server-only');
require.cache[serverOnlyPath] = {
  id: serverOnlyPath,
  filename: serverOnlyPath,
  loaded: true,
  exports: {},
} as NodeModule;

const {
  signStudentSessionToken,
  verifyStudentSessionToken,
  verifyLiveStudentTokenVersion,
} = await import('../src/lib/server/studentAuth');
const { signImpersonationToken, resolveActiveImpersonation } = await import('../src/lib/server/impersonation');

const ROOT = process.cwd();

test('student session token preserves tokenVersion claim across sign/verify', () => {
  const token = signStudentSessionToken({
    schoolId: 'school-a',
    studentId: 'stu-1',
    loginId: 'SS-2026-001',
    mustChangePassword: false,
    tokenVersion: 3,
  });
  const parsed = verifyStudentSessionToken(token);
  assert.ok(parsed);
  assert.equal(parsed.tokenVersion, 3);
});

test('verifyLiveStudentTokenVersion rejects revoked tokens and fails closed on DB error', async () => {
  const session = {
    schoolId: 'school-a',
    studentId: 'stu-1',
    loginId: 'SS-2026-001',
    mustChangePassword: false,
    tokenVersion: 1,
    iat: Date.now(),
    exp: Date.now() + 60_000,
  };

  const makeMockSupabase = (data: Record<string, unknown> | null, error: { message: string; code?: string } | null) => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data, error }),
          }),
        }),
      }),
    }),
  });

  const revoked = await verifyLiveStudentTokenVersion(
    makeMockSupabase({ token_version: 2, must_change_password: false }, null) as never,
    session
  );
  assert.equal(revoked.valid, false);

  const valid = await verifyLiveStudentTokenVersion(
    makeMockSupabase({ token_version: 1, must_change_password: true }, null) as never,
    session
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.mustChangePassword, true);

  const dbError = await verifyLiveStudentTokenVersion(
    makeMockSupabase(null, { message: 'connection failed', code: '08006' }) as never,
    session
  );
  assert.equal(dbError.valid, false);

  // Narrow pre-0010 migration fallback when token_version column is missing (42703)
  let calls = 0;
  const legacySupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => {
              calls += 1;
              if (calls === 1) {
                return { data: null, error: { message: 'column student_credentials.token_version does not exist', code: '42703' } };
              }
              return { data: { must_change_password: false }, error: null };
            },
          }),
        }),
      }),
    }),
  };
  const legacyOk = await verifyLiveStudentTokenVersion(legacySupabase as never, session);
  assert.equal(legacyOk.valid, true);
  assert.equal(legacyOk.mustChangePassword, false);
});

test('resolveActiveImpersonation fails closed when DB table is missing (no stateless bypass)', async () => {
  const token = signImpersonationToken({
    sessionId: 'imp-test-1',
    superAdminUid: 'sa-1',
    superAdminEmail: 'govindtiwari1998@gmail.com',
    targetUserId: 'teacher-1',
    targetEmail: 't@school.test',
    targetRole: 'teacher',
    targetName: 'Teacher One',
    targetType: 'staff',
    schoolId: 'school-a',
    reason: 'Audit verification test',
  });

  const missingTableSupabase = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: null,
            error: { message: 'relation "public.impersonation_sessions" does not exist', code: '42P01' },
          }),
        }),
      }),
    }),
  };

  const resolved = await resolveActiveImpersonation(
    missingTableSupabase as never,
    { uid: 'sa-1', email: 'govindtiwari1998@gmail.com', role: 'super_admin', approvalStatus: 'approved' },
    token
  );
  assert.equal(resolved, null);
});

test('buildClientAttendanceEventId in nfcAttendance.ts uses SHA-256 suffix to avoid collisions', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/lib/server/nfcAttendance.ts'), 'utf8');
  assert.match(src, /export function buildClientAttendanceEventId\(clientEventId: string\): string/);
  assert.match(src, /createHash\('sha256'\)\.update\(clientEventId\)\.digest\('hex'\)\.slice\(0, 12\)/);
  assert.ok(!src.includes('INITIAL_STUDENTS'), 'nfcAttendance must not fall back to INITIAL_STUDENTS on empty live tenants');
  assert.ok(!src.includes('INITIAL_READERS'), 'nfcAttendance must not fall back to INITIAL_READERS on empty live tenants');
  assert.match(src, /randomUUID\(\)/);
  const buildId = (raw: string) => {
    const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_');
    if (cleaned.length <= 60 && cleaned === raw) return `att_${cleaned}`;
    return `att_${cleaned.slice(0, 60)}_${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 12)}`;
  };
  assert.notEqual(buildId('a'.repeat(80) + '-one'), buildId('a'.repeat(80) + '-two'));
  assert.notEqual(buildId('tap:123/456'), buildId('tap_123_456'));
});

test('migration 0010_audit_fixes.sql contains required security, constraint, and atomic RPC fixes', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', '0010_audit_fixes.sql'), 'utf8');
  assert.match(sql, /nfc_revocations/);
  assert.match(sql, /next_coaching_id/i);
  assert.match(sql, /on conflict \(school_id\) do update/i);
  assert.match(sql, /token_version/i);
  assert.match(sql, /data->'visible'\)\s*=\s*'true'::jsonb/i);
  assert.match(sql, /revoke update on public\.in_app_notifications from public, anon, authenticated/i);
  assert.match(sql, /drop policy if exists "staff_write_erp_records"/i);
  assert.match(sql, /set search_path = public, pg_temp/i);
});

test('API routes and frontend enforce security fixes statically (no regression guards)', () => {
  const r2Delete = fs.readFileSync(path.join(ROOT, 'src/app/api/storage/r2/delete/route.ts'), 'utf8');
  assert.ok(!r2Delete.includes("appEnv !== 'production'"), 'r2/delete must enforce RBAC in all environments');
  assert.match(r2Delete, /requireStaffOrAdmin/);

  const presignUpload = fs.readFileSync(path.join(ROOT, 'src/app/api/storage/r2/presign-upload/route.ts'), 'utf8');
  assert.match(presignUpload, /ContentLength:/);
  assert.match(presignUpload, /private, max-age=0, no-store/);

  const awsErp = fs.readFileSync(path.join(ROOT, 'src/app/api/aws/erp/route.ts'), 'utf8');
  assert.ok(!awsErp.includes('status: 202'), 'AWS stub routes must not return fake 202 success');
  assert.match(awsErp, /status:\s*501/);

  const studentLogin = fs.readFileSync(path.join(ROOT, 'src/app/api/auth/student/login/route.ts'), 'utf8');
  assert.match(studentLogin, /tokenVersion/);
  assert.match(studentLogin, /PGRST116/);

  const studentChangePw = fs.readFileSync(path.join(ROOT, 'src/app/api/auth/student/change-password/route.ts'), 'utf8');
  assert.match(studentChangePw, /sessionTokenVersion !== currentVersion/);

  const studentMe = fs.readFileSync(path.join(ROOT, 'src/app/api/auth/student/me/route.ts'), 'utf8');
  assert.ok(!studentMe.includes('|| t === studentSection'), 'section notices must not leak across classes');

  const webCardReader = fs.readFileSync(path.join(ROOT, 'src/lib/attendance/webCardReader.ts'), 'utf8');
  assert.match(webCardReader, /event\.isComposing \|\| event\.keyCode === 229/);

  const overviewRoute = fs.readFileSync(path.join(ROOT, 'src/app/api/super-admin/overview/route.ts'), 'utf8');
  assert.match(overviewRoute, /isFcmConfigured/);
});
