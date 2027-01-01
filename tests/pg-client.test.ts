import test from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import {
  buildRpcSql,
  compileOrExpression,
  formatColumnExpr,
  formatSelectList,
  getAwsPostgresClient,
  PgCompatClient,
  quoteIdent,
} from '../src/lib/db/pgClient.ts';

function createMockPool(rows: unknown[] = []) {
  const calls: { text: string; params: unknown[] }[] = [];
  const pool = {
    async query(text: string, params: unknown[] = []) {
      calls.push({ text, params });
      return { rows, rowCount: rows.length };
    },
  } as unknown as Pool;
  return { pool, calls };
}

test('quoteIdent accepts safe identifiers and rejects SQL injection', () => {
  assert.equal(quoteIdent('erp_records'), '"erp_records"');
  assert.equal(quoteIdent('school_id'), '"school_id"');
  assert.throws(() => quoteIdent('users; DROP TABLE erp_records'), /Unsafe SQL identifier/i);
  assert.throws(() => quoteIdent('a"b'), /Unsafe SQL identifier/i);
  assert.throws(() => quoteIdent('1invalid'), /Unsafe SQL identifier/i);
  assert.throws(() => quoteIdent(''), /Unsafe SQL identifier/i);
});

test('formatColumnExpr supports JSON paths and rejects unsafe segments', () => {
  assert.equal(formatColumnExpr('school_id'), '"school_id"');
  assert.equal(formatColumnExpr('data->>loginId'), `"data" ->> 'loginId'`);
  assert.equal(formatColumnExpr('data->meta->>code_1'), `"data" -> 'meta' ->> 'code_1'`);
  assert.throws(() => formatColumnExpr("data->>x' OR 1=1--"), /Unsafe JSON path/i);
  assert.throws(() => formatColumnExpr('data->bad-key'), /Unsafe JSON path/i);
  assert.throws(() => formatColumnExpr('data->'), /Unsafe JSON path/i);
});

test('formatSelectList handles wildcard, columns, and JSON expressions', () => {
  assert.equal(formatSelectList(undefined), '*');
  assert.equal(formatSelectList('*'), '*');
  assert.equal(
    formatSelectList('id, school_id, data->>loginId'),
    `"id", "school_id", "data" ->> 'loginId'`
  );
  assert.throws(() => formatSelectList('id, 1; DROP TABLE x'), /Unsafe SQL identifier/i);
});

test('SELECT compiles all supported filter operators with parameterized values', () => {
  const { pool } = createMockPool();
  const db = new PgCompatClient(pool);

  const built = db
    .from('erp_records')
    .select('id, data')
    .eq('school_id', 'success-sarthi')
    .neq('collection', 'audit_logs')
    .gt('version', 1)
    .gte('version', 2)
    .lt('version', 10)
    .lte('version', 9)
    .ilike('data->>loginId', '%shreya%')
    .in('id', ['a', 'b'])
    .is('deleted_at', null)
    .not('verified_at', 'is', null)
    .or('next_retry_at.is.null,next_retry_at.lte."2027-01-01T00:00:00Z",email.ilike.%admin%')
    .order('created_at', { ascending: false, nullsFirst: false })
    .range(10, 29)
    .toSql();

  assert.equal(
    built.text,
    'SELECT "id", "data" FROM public."erp_records"' +
      ' WHERE "school_id" = $1' +
      ' AND "collection" != $2' +
      ' AND "version" > $3' +
      ' AND "version" >= $4' +
      ' AND "version" < $5' +
      ' AND "version" <= $6' +
      ' AND "data" ->> \'loginId\' ILIKE $7' +
      ' AND "id" IN ($8, $9)' +
      ' AND "deleted_at" IS NULL' +
      ' AND "verified_at" IS NOT NULL' +
      ' AND ("next_retry_at" IS NULL OR "next_retry_at" <= $10 OR "email" ILIKE $11)' +
      ' ORDER BY "created_at" DESC NULLS LAST' +
      ' LIMIT 20 OFFSET 10'
  );
  assert.deepEqual(built.params, [
    'success-sarthi',
    'audit_logs',
    1,
    2,
    10,
    9,
    '%shreya%',
    'a',
    'b',
    '2027-01-01T00:00:00Z',
    '%admin%',
  ]);
});

test('SELECT .in() with empty array safely evaluates to FALSE', () => {
  const { pool } = createMockPool();
  const db = new PgCompatClient(pool);
  const built = db.from('students').select('id').in('id', []).toSql();
  assert.equal(built.text, 'SELECT "id" FROM public."students" WHERE FALSE');
  assert.deepEqual(built.params, []);
});

test('compileOrExpression rejects unsupported operators', () => {
  const params: unknown[] = [];
  assert.throws(() => compileOrExpression('id.drop.table', params), /Unsupported operator/i);
  assert.throws(() => compileOrExpression('id.is.maybe', params), /Unsupported \.is value/i);
});

test('SELECT head count executes COUNT query and returns count', async () => {
  const { pool, calls } = createMockPool([{ total: 42 }]);
  const db = new PgCompatClient(pool);
  const res = await db
    .from('fee_invoices')
    .select('*', { count: 'exact', head: true })
    .eq('school_id', 'success-sarthi');

  assert.equal(res.error, null);
  assert.equal(res.data, null);
  assert.equal(res.count, 42);
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].text,
    'SELECT COUNT(*)::int AS total FROM public."fee_invoices" WHERE "school_id" = $1'
  );
  assert.deepEqual(calls[0].params, ['success-sarthi']);
});

test('single() and maybeSingle() match PostgREST semantics', async () => {
  const emptyDb = new PgCompatClient(createMockPool([]).pool);
  const singleEmpty = await emptyDb.from('user_profiles').select('*').single();
  assert.equal(singleEmpty.data, null);
  assert.equal(singleEmpty.error?.code, 'PGRST116');

  const maybeEmpty = await emptyDb.from('user_profiles').select('*').maybeSingle();
  assert.equal(maybeEmpty.data, null);
  assert.equal(maybeEmpty.error, null);

  const oneDb = new PgCompatClient(createMockPool([{ id: 'u1' }]).pool);
  const singleOne = await oneDb.from('user_profiles').select('*').single();
  assert.equal(singleOne.error, null);
  assert.deepEqual(singleOne.data, { id: 'u1' });

  const twoDb = new PgCompatClient(createMockPool([{ id: 'u1' }, { id: 'u2' }]).pool);
  const singleTwo = await twoDb.from('user_profiles').select('*').single();
  assert.equal(singleTwo.data, null);
  assert.equal(singleTwo.error?.code, 'PGRST116');
});

test('INSERT serializes nested objects to JSON and supports RETURNING', () => {
  const { pool } = createMockPool();
  const db = new PgCompatClient(pool);
  const built = db
    .from('erp_records')
    .insert([
      { school_id: 's1', collection: 'inventory', id: 'i1', data: { name: 'Book Set', qty: 5 } },
      { school_id: 's1', collection: 'inventory', id: 'i2', data: undefined },
    ])
    .select('id, data')
    .toSql();

  assert.equal(
    built.text,
    'INSERT INTO public."erp_records" ("school_id", "collection", "id", "data")' +
      ' VALUES ($1, $2, $3, $4), ($5, $6, $7, $8) RETURNING "id", "data"'
  );
  assert.deepEqual(built.params, [
    's1',
    'inventory',
    'i1',
    JSON.stringify({ name: 'Book Set', qty: 5 }),
    's1',
    'inventory',
    'i2',
    null,
  ]);
});

test('UPSERT compiles ON CONFLICT DO UPDATE and DO NOTHING accurately', () => {
  const { pool } = createMockPool();
  const db = new PgCompatClient(pool);

  const updateBuilt = db
    .from('erp_records')
    .upsert(
      { school_id: 's1', collection: 'holidays', id: 'h1', data: { title: 'Holi' } },
      { onConflict: 'school_id,collection,id' }
    )
    .select('id')
    .toSql();
  assert.equal(
    updateBuilt.text,
    'INSERT INTO public."erp_records" ("school_id", "collection", "id", "data")' +
      ' VALUES ($1, $2, $3, $4)' +
      ' ON CONFLICT ("school_id", "collection", "id") DO UPDATE SET "data" = EXCLUDED."data"' +
      ' RETURNING "id"'
  );

  const ignoreBuilt = db
    .from('erp_records')
    .upsert(
      { school_id: 's1', collection: 'holidays', id: 'h1' },
      { onConflict: 'school_id,collection,id', ignoreDuplicates: true }
    )
    .toSql();
  assert.equal(
    ignoreBuilt.text,
    'INSERT INTO public."erp_records" ("school_id", "collection", "id")' +
      ' VALUES ($1, $2, $3)' +
      ' ON CONFLICT ("school_id", "collection", "id") DO NOTHING'
  );
});

test('UPDATE and DELETE compile parameterized SQL with RETURNING', () => {
  const { pool } = createMockPool();
  const db = new PgCompatClient(pool);

  const upd = db
    .from('school_settings')
    .update({ school_name: 'Success Sarthi', meta: { active: true } })
    .eq('school_id', 's1')
    .select('school_id')
    .toSql();
  assert.equal(
    upd.text,
    'UPDATE public."school_settings" SET "school_name" = $1, "meta" = $2 WHERE "school_id" = $3 RETURNING "school_id"'
  );
  assert.deepEqual(upd.params, ['Success Sarthi', JSON.stringify({ active: true }), 's1']);

  const emptyUpd = db.from('school_settings').update({}).eq('school_id', 's1').toSql();
  assert.equal(emptyUpd.text, 'SELECT 1 WHERE FALSE');

  const del = db
    .from('erp_records')
    .delete()
    .eq('school_id', 's1')
    .eq('collection', 'inventory')
    .eq('id', 'i1')
    .select('id')
    .toSql();
  assert.equal(
    del.text,
    'DELETE FROM public."erp_records" WHERE "school_id" = $1 AND "collection" = $2 AND "id" = $3 RETURNING "id"'
  );
  assert.deepEqual(del.params, ['s1', 'inventory', 'i1']);
});

test('buildRpcSql and rpc() wrap result in to_jsonb and reject unsafe names', async () => {
  const built = buildRpcSql('upsert_user_profile', {
    p_school_id: 'success-sarthi',
    p_is_sign_in: true,
    p_meta: { source: 'web' },
  });
  assert.equal(
    built.text,
    'SELECT to_jsonb(public."upsert_user_profile"("p_school_id" := $1, "p_is_sign_in" := $2, "p_meta" := $3)) AS result'
  );
  assert.deepEqual(built.params, ['success-sarthi', true, JSON.stringify({ source: 'web' })]);

  assert.throws(() => buildRpcSql('fn(); DROP TABLE x'), /Unsafe SQL identifier/i);
  assert.throws(() => buildRpcSql('ok_fn', { 'bad;key': 1 }), /Unsafe SQL identifier/i);

  const { pool, calls } = createMockPool([{ result: { user_id: 'u1', role: 'owner' } }]);
  const db = new PgCompatClient(pool);
  const res = await db.rpc<{ user_id: string; role: string }>('upsert_user_profile', {
    p_school_id: 'success-sarthi',
  });
  assert.equal(res.error, null);
  assert.deepEqual(res.data, { user_id: 'u1', role: 'owner' });
  assert.equal(calls.length, 1);
});

test('getAwsPostgresClient returns null without DATABASE_URL and replaces client on connection change', () => {
  const prev = process.env.DATABASE_URL;
  try {
    delete process.env.DATABASE_URL;
    assert.equal(getAwsPostgresClient(), null);
    assert.equal(getAwsPostgresClient('   '), null);

    const c1 = getAwsPostgresClient('postgres://user:pass@localhost:5432/db_one');
    const c1Again = getAwsPostgresClient('postgres://user:pass@localhost:5432/db_one');
    const c2 = getAwsPostgresClient('postgres://user:pass@localhost:5432/db_two');

    assert.ok(c1);
    assert.equal(c1, c1Again);
    assert.ok(c2);
    assert.notEqual(c1, c2);
  } finally {
    if (prev === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prev;
  }
});
