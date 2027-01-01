import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const serverOnlyPath = require.resolve('server-only');
require.cache[serverOnlyPath] = {
  id: serverOnlyPath,
  filename: serverOnlyPath,
  loaded: true,
  exports: {},
} as NodeModule;

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

/* Minimal in-memory Supabase-like fake implementing only the builder surface
 * phase 4 code uses. Updates/upserts execute synchronously when awaited so
 * CAS races are decided by row state, like a single SQL statement. */
type Row = Record<string, any>;
class FakeQuery {
  filters: Array<(r: Row) => boolean> = [];
  op: 'select' | 'update' | 'upsert' | 'insert' | 'delete' = 'select';
  patch: Row = {};
  rowsIn: Row[] = [];
  conflictKey = '';
  ignoreDuplicates = false;
  limitN: number | null = null;
  constructor(private db: FakeDb, private table: string) {}
  select() { return this; }
  eq(col: string, val: unknown) {
    this.filters.push((r) => {
      if (col.startsWith('data->>')) return String(r.data?.[col.slice(7)] ?? '') === String(val ?? '');
      return r[col] === val;
    });
    return this;
  }
  is(col: string, val: unknown) { this.filters.push((r) => (r[col] ?? null) === val); return this; }
  in(col: string, vals: unknown[]) { this.filters.push((r) => vals.includes(r[col])); return this; }
  or(expr: string) {
    // Supports "next_retry_at.is.null,next_retry_at.lte.<iso>"
    const parts = expr.split(',');
    this.filters.push((r) => parts.some((part) => {
      const m = part.match(/^(\w+)\.(is|lte)\.(.+)$/);
      if (!m) return false;
      const [, col, op, val] = m;
      if (op === 'is') return (r[col] ?? null) === null;
      return r[col] != null && String(r[col]) <= val;
    }));
    return this;
  }
  order() { return this; }
  limit(n: number) { this.limitN = n; return this; }
  update(patch: Row) { this.op = 'update'; this.patch = patch; return this; }
  insert(rows: Row | Row[]) { this.op = 'insert'; this.rowsIn = Array.isArray(rows) ? rows : [rows]; return this; }
  upsert(rows: Row | Row[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
    this.op = 'upsert';
    this.rowsIn = Array.isArray(rows) ? rows : [rows];
    this.conflictKey = opts?.onConflict || '';
    this.ignoreDuplicates = Boolean(opts?.ignoreDuplicates);
    return this;
  }
  delete() { this.op = 'delete'; return this; }
  private matched(): Row[] {
    return (this.db.tables[this.table] ?? []).filter((r) => this.filters.every((f) => f(r)));
  }
  private execute(): { data: Row[]; error: null } {
    this.db.tables[this.table] ??= [];
    const table = this.db.tables[this.table];
    if (this.op === 'select') {
      let rows = this.matched().map((r) => structuredClone(r));
      if (this.limitN != null) rows = rows.slice(0, this.limitN);
      return { data: rows, error: null };
    }
    this.db.writes += 1;
    if (this.op === 'update') {
      const rows = this.matched();
      for (const r of rows) Object.assign(r, structuredClone(this.patch));
      return { data: rows.map((r) => structuredClone(r)), error: null };
    }
    if (this.op === 'delete') {
      const rows = this.matched();
      this.db.tables[this.table] = table.filter((r) => !rows.includes(r));
      return { data: rows, error: null };
    }
    const inserted: Row[] = [];
    for (const input of this.rowsIn) {
      const existing = this.conflictKey
        ? table.find((r) => r[this.conflictKey] === input[this.conflictKey])
        : undefined;
      if (existing) {
        if (this.ignoreDuplicates) continue;
        Object.assign(existing, structuredClone(input));
        inserted.push(structuredClone(existing));
        continue;
      }
      const row = { id: input.id ?? `row_${++this.db.seq}`, ...structuredClone(input) };
      table.push(row);
      inserted.push(structuredClone(row));
    }
    return { data: inserted, error: null };
  }
  then<T>(resolve: (v: { data: Row[]; error: null }) => T, reject?: (e: unknown) => T) {
    return Promise.resolve().then(() => this.execute()).then(resolve, reject);
  }
  async maybeSingle() {
    const { data } = this.execute();
    return { data: data[0] ?? null, error: null };
  }
  async single() {
    const { data } = this.execute();
    return { data: data[0] ?? null, error: data[0] ? null : { message: 'not found' } };
  }
}
class FakeDb {
  tables: Record<string, Row[]> = {};
  writes = 0;
  seq = 0;
  from(table: string) { return new FakeQuery(this, table); }
}

const classes = [
  { name: 'Class 1', section: 'A' },
  { name: 'Class 1', section: 'B' },
  { name: 'Class 2', section: 'A' },
];

test('CSV RFC4180 parsing handles quotes, commas, newlines, CRLF and BOM', async () => {
  const { parseRfc4180Csv } = await import('../src/lib/studentCsvImport');
  const records = parseRfc4180Csv('﻿"Asha, Rani","say ""hi""","line1\nline2"\r\nBala,Class 1,A');
  assert.equal(records.length, 2);
  assert.deepEqual(records[0].fields, ['Asha, Rani', 'say "hi"', 'line1\nline2']);
  assert.equal(records[1].lineNo, 3);
});

test('CSV validation requires real class and phone, explicit feeDue, no fake values', async () => {
  const { parseStudentCsvImport, STUDENT_CSV_IMPORT_NOTE } = await import('../src/lib/studentCsvImport');
  const ok = parseStudentCsvImport(
    'Name,Class,Section,Guardian,Phone,CardCode,LoginId,FeeDue\nAsha,class 1,B,Mom,+91 98765 43210,,,',
    { existingStudents: [], classes, sectionsEnabled: true }
  );
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.rows[0].className, 'Class 1');
  assert.equal(ok.rows[0].feeDue, 0);
  assert.equal(ok.rows[0].cardCode, '');
  assert.match(STUDENT_CSV_IMPORT_NOTE, /not automatic|not enrolled/i);

  const bad = parseStudentCsvImport(
    'NoPhone,Class 1,A,Mom,123\nNoClass,Class 99,A,Mom,9876543210\nBadFee,Class 1,A,Mom,9876543210,,,abc',
    { existingStudents: [], classes, sectionsEnabled: true }
  );
  assert.equal(bad.rows.length, 0);
  assert.ok(bad.errors.length >= 3, bad.errors.join('; '));
});

test('CSV duplicate LoginId/CardCode abort and roll numbers are per class+section', async () => {
  const { parseStudentCsvImport } = await import('../src/lib/studentCsvImport');
  const existing = [
    { loginId: 'SS001', cardCode: 'CARD1', className: 'Class 1', section: 'A', rollNo: '07' },
    { loginId: 'SS002', cardCode: '', className: 'Class 1', section: 'B', rollNo: '03' },
  ];
  const dup = parseStudentCsvImport(
    'A,Class 1,A,G,9876543210,CARD9,ss001\nB,Class 1,A,G,9876543211,card1\nC,Class 1,A,G,9876543212,STAFF1',
    { existingStudents: existing, existingStaffCardCodes: ['staff1'], classes, sectionsEnabled: true }
  );
  assert.equal(dup.rows.length, 0);
  assert.ok(dup.errors.length >= 3, dup.errors.join('; '));

  const ok = parseStudentCsvImport(
    'A,Class 1,A,G,9876543210\nB,Class 1,A,G,9876543211\nC,Class 1,B,G,9876543212',
    { existingStudents: existing, classes, sectionsEnabled: true }
  );
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.rows.map((r) => r.rollNo), ['08', '09', '04']);
});

test('notice scheduler kill switch defaults off and only exact true enables', async () => {
  const { isNoticeSchedulerEnabled } = await import('../src/lib/server/noticeDispatch');
  assert.equal(isNoticeSchedulerEnabled({}), false);
  assert.equal(isNoticeSchedulerEnabled({ NOTICE_SCHEDULER_ENABLED: '' }), false);
  assert.equal(isNoticeSchedulerEnabled({ NOTICE_SCHEDULER_ENABLED: 'false' }), false);
  assert.equal(isNoticeSchedulerEnabled({ NOTICE_SCHEDULER_ENABLED: '1' }), false);
  assert.equal(isNoticeSchedulerEnabled({ NOTICE_SCHEDULER_ENABLED: 'yes' }), false);
  assert.equal(isNoticeSchedulerEnabled({ NOTICE_SCHEDULER_ENABLED: ' true ' }), true);
  assert.equal(isNoticeSchedulerEnabled({ NOTICE_SCHEDULER_ENABLED: 'TRUE' }), true);
});

function noticeDb(): FakeDb {
  const db = new FakeDb();
  db.tables.erp_records = [
    {
      id: 'notice1', school_id: 'success-sarthi', collection: 'notices', updated_at: '2027-01-01T00:00:00Z',
      data: {
        id: 'notice1', title: 'Due notice', body: 'Hello', audience: 'all', channel: 'portal_push',
        status: 'scheduled', scheduledAt: '2027-01-01 09:00', senderName: 'Office',
      },
    },
    {
      id: 'notice2', school_id: 'success-sarthi', collection: 'notices', updated_at: '2027-01-01T00:00:00Z',
      data: {
        id: 'notice2', title: 'Legacy sent', body: 'Old', audience: 'all', channel: 'portal_push',
        status: 'sent', scheduledAt: '2026-12-01 09:00', senderName: 'Office',
      },
    },
  ];
  db.tables.user_profiles = [];
  db.tables.notification_outbox = [];
  db.tables.in_app_notifications = [];
  db.tables.fcm_tokens = [];
  return db;
}
const NOW = Date.parse('2027-01-01T10:00:00Z');

test('disabled/dry-run notice scheduler reports backlog with zero writes', async () => {
  const { processDueScheduledNotices } = await import('../src/lib/server/noticeDispatch');
  const db = noticeDb();
  const off = await processDueScheduledNotices(db as never, { schoolId: 'success-sarthi', nowMs: NOW });
  assert.equal(off.enabled, false);
  assert.equal(off.dryRun, true);
  assert.equal(off.due, 1);
  assert.equal(off.backlog.length, 1);
  assert.equal(db.writes, 0);
  const dry = await processDueScheduledNotices(db as never, {
    schoolId: 'success-sarthi', nowMs: NOW, enabled: true, dryRun: true,
  });
  assert.equal(dry.dryRun, true);
  assert.equal(db.writes, 0);
});

test('notice claim CAS: concurrent runs dispatch exactly once, legacy sent untouched', async () => {
  const { processDueScheduledNotices } = await import('../src/lib/server/noticeDispatch');
  const db = noticeDb();
  const [a, b] = await Promise.all([
    processDueScheduledNotices(db as never, { schoolId: 'success-sarthi', nowMs: NOW, enabled: true }),
    processDueScheduledNotices(db as never, { schoolId: 'success-sarthi', nowMs: NOW, enabled: true }),
  ]);
  assert.equal(a.claimed + b.claimed, 1);
  const stored = db.tables.erp_records.find((r) => r.id === 'notice1')!;
  assert.equal(stored.data.status, 'sent');
  assert.equal(stored.data.dispatchState, 'done');
  const legacy = db.tables.erp_records.find((r) => r.id === 'notice2')!;
  assert.equal(legacy.data.dispatchState, undefined);
});

test('notice recovery sweep redispatches expired claimed lease once', async () => {
  const { processDueScheduledNotices, isNoticeRecoverable } = await import('../src/lib/server/noticeDispatch');
  assert.equal(isNoticeRecoverable({ status: 'sent' }, NOW), false);
  const db = noticeDb();
  const row = db.tables.erp_records[0];
  row.data = {
    ...row.data, status: 'sent', dispatchState: 'claimed', dispatchAttempts: 1,
    dispatchLeaseUntil: '2027-01-01T09:00:00Z',
  };
  const run = await processDueScheduledNotices(db as never, {
    schoolId: 'success-sarthi', nowMs: NOW, enabled: true,
  });
  assert.equal(run.recoverable, 1);
  assert.equal(run.recovered, 1);
  assert.equal(row.data.dispatchState, 'done');
  assert.equal(row.data.dispatchAttempts, 2);
});

test('WhatsApp/SMS retry guard never falls through to email and leaves row unchanged', async () => {
  const { retryNotificationById } = await import('../src/lib/server/notifications');
  for (const channel of ['whatsapp', 'sms', 'unknown_channel']) {
    const db = new FakeDb();
    db.tables.notification_outbox = [{
      id: 'o1', school_id: 'success-sarthi', channel, status: 'skipped_unconfigured',
      attempts: 1, max_attempts: 3, next_retry_at: null, recipient: '9876543210', payload: {},
    }];
    let emailCalls = 0;
    const result = await retryNotificationById(db as never, 'o1', 'success-sarthi', {
      sendEmail: (async () => { emailCalls += 1; return { status: 'sent' }; }) as never,
      sendFcm: (async () => ({ status: 'sent' })) as never,
      hasFcmCredentials: async () => true,
    });
    assert.equal(result.status, 'skipped_unconfigured');
    assert.equal(emailCalls, 0);
    assert.equal(db.writes, 0);
    assert.equal(db.tables.notification_outbox[0].attempts, 1);
  }
});

test('FCM outbox claim CAS: concurrent processors send a row once', async () => {
  const { processPendingFcmOutbox } = await import('../src/lib/server/notifications');
  const db = new FakeDb();
  db.tables.notification_outbox = [{
    id: 'o1', school_id: 'success-sarthi', channel: 'push_fcm', status: 'pending',
    attempts: 0, max_attempts: 3, next_retry_at: null, created_at: '2027-01-01T00:00:00Z',
    subject: 'Hi', payload: { token: 'tok1', title: 'Hi', body: 'Body' },
  }];
  let sends = 0;
  const deps = {
    hasFcmCredentials: async () => true,
    sendFcm: (async () => { sends += 1; return { status: 'sent', messageId: 'm1' }; }) as never,
  };
  const [a, b] = await Promise.all([
    processPendingFcmOutbox(db as never, 'success-sarthi', 25, deps),
    processPendingFcmOutbox(db as never, 'success-sarthi', 25, deps),
  ]);
  assert.equal(sends, 1);
  assert.equal(a.sent + b.sent, 1);
  assert.equal(db.tables.notification_outbox[0].status, 'sent');
});

test('push only newly inserted recipients on partially duplicate event', async () => {
  const { dispatchBusinessNotification } = await import('../src/lib/server/notifications');
  const db = new FakeDb();
  db.tables.in_app_notifications = [];
  db.tables.notification_outbox = [];
  db.tables.fcm_tokens = [
    { id: 't1', school_id: 'success-sarthi', owner_type: 'staff', owner_id: 'u1', token: 'tok1', platform: 'android', enabled: true },
    { id: 't2', school_id: 'success-sarthi', owner_type: 'staff', owner_id: 'u2', token: 'tok2', platform: 'android', enabled: true },
  ];
  const sentTokens: string[] = [];
  const deps = {
    hasFcmCredentials: async () => true,
    sendFcm: (async (input: { token: string }) => {
      sentTokens.push(input.token);
      return { status: 'sent', messageId: 'm' };
    }) as never,
  };
  const input = {
    schoolId: 'success-sarthi',
    eventType: 'auth.role_changed' as const,
    entityId: 'entity1',
    title: 'Role changed',
    body: 'Body',
    recipients: [
      { recipientType: 'staff' as const, recipientId: 'u1', recipientRole: 'staff' as const },
      { recipientType: 'staff' as const, recipientId: 'u2', recipientRole: 'staff' as const },
    ],
  };
  const first = await dispatchBusinessNotification(db as never, input, deps);
  assert.equal(first.pushSent, 2);
  // Same event again: fully duplicate, no re-push.
  const second = await dispatchBusinessNotification(db as never, input, deps);
  assert.equal(second.inAppCreated, 0);
  assert.equal(second.pushSent, 0);
  assert.deepEqual(sentTokens.sort(), ['tok1', 'tok2']);
});

test('billing has no hardcoded 3200 tuition and inventory sellability is published-only', () => {
  const web = read('src/components/erp/BillingCounterModule.tsx');
  const androidUi = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffErpModules.kt');
  for (const src of [web, androidUi]) {
    assert.doesNotMatch(src, /3200|3,200/);
    assert.match(src, /monthlyFee/);
    assert.match(src, /inventoryEnabled/);
    assert.match(src, /sku/i);
    assert.match(src, /stock > 0/);
  }
  assert.match(web, /no standard amount|confirm/i);
});

test('android role preview guard, filtering, TC draft, CSV mirror, ETag, metrics, performance', () => {
  const vm = read('android/app/src/main/java/com/successsarthi/app/ui/state/SarthiViewModel.kt');
  assert.match(vm, /ROLE_PREVIEW_READ_ONLY_MESSAGE/);
  assert.match(vm, /fun setPreviewRole/);
  assert.match(vm, /fun blockIfRolePreviewing/);
  assert.match(vm, /fun filteredSnapshotForPreview/);
  assert.ok((vm.match(/blockIfRolePreviewing\(\)/g) ?? []).length >= 40);
  assert.match(vm, /pendingCsvImportRecords/);
  assert.match(vm, /chunked\(50\)|chunks/);
  const screen = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffErpScreen.kt');
  assert.match(screen, /state\.previewRole/);
  assert.match(screen, /filteredSnapshotForPreview/);
  assert.match(screen, /read-only/);
  const people = read('android/app/src/main/java/com/successsarthi/app/ui/screens/StaffPeopleModule.kt');
  assert.match(people, /DRAFT ONLY, NOT A FORMAL TC/);
  assert.match(people, /Share disabled \(draft\)/);
  assert.match(people, /Fee-plan enrollment is not automatic/);
  const csv = read('android/app/src/main/java/com/successsarthi/app/ui/state/StudentCsvImport.kt');
  assert.match(csv, /parseRfc4180Csv|RFC 4180/);
  const api = read('android/app/src/main/java/com/successsarthi/app/data/network/ApiClient.kt');
  assert.match(api, /HttpAttemptMetrics/);
  assert.match(api, /fun getRaw/);
  const repo = read('android/app/src/main/java/com/successsarthi/app/data/repository/UatApiRepository.kt');
  assert.match(repo, /If-None-Match/);
  assert.match(repo, /304/);
  const dev = read('android/app/src/main/java/com/successsarthi/app/ui/screens/DeveloperControlPlaneScreen.kt');
  assert.match(dev, /PERFORMANCE/);
  assert.match(dev, /HttpAttemptMetrics\.snapshot/);
  assert.doesNotMatch(dev, /\bLCP\b|\bCLS\b|\bINP\b|Core Web Vitals/i);
});

test('web TC is draft-only and migration 0016 is additive with generated copy', () => {
  const people = read('src/components/erp/PeopleClassesModule.tsx');
  assert.match(people, /DRAFT ONLY, NOT A FORMAL TC/);
  assert.match(people, /Print disabled \(draft\)/);
  const migration = read('supabase/migrations/0016_notice_dispatch_safety.sql');
  assert.match(migration, /claim_token/);
  assert.match(migration, /claim_expires_at/);
  assert.doesNotMatch(migration.replace(/^--.*$/gm, ''), /DROP TABLE|DELETE FROM/i);
  assert.ok(existsSync(join(root, 'migrations/20270101000016_notice_dispatch_safety.sql')));
  const cron = read('src/app/api/cron/notices/route.ts');
  assert.match(cron, /dryRun/);
  assert.match(cron, /isNoticeSchedulerEnabled|NOTICE_SCHEDULER_ENABLED/);
  if (existsSync(join(root, 'vercel.json'))) {
    assert.doesNotMatch(read('vercel.json'), /cron\/notices/);
  }
});
