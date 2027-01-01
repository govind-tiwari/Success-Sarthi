import { Pool, type PoolConfig } from 'pg';

/**
 * Strictly parameterized PostgreSQL query-builder adapter compatible with the
 * Supabase/PostgREST call sites used across Success Sarthi API routes.
 *
 * Allows running the entire backend on AWS Amplify Basic PostgreSQL or
 * Amazon RDS PostgreSQL (via DATABASE_URL) with zero SQL injection and zero
 * changes to the 65 existing API route call sites.
 */

const SAFE_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const SAFE_JSON_KEY_RE = /^[a-zA-Z0-9_]+$/;

export interface DbError {
  message: string;
  code?: string;
  details?: string;
}

export interface DbResult<T = unknown> {
  data: T;
  error: DbError | null;
  count?: number | null;
}

export function quoteIdent(ident: string): string {
  const clean = ident.trim();
  if (!SAFE_IDENT_RE.test(clean)) {
    throw new Error(`[pgClient] Unsafe SQL identifier rejected: "${ident}"`);
  }
  return `"${clean}"`;
}

/**
 * Converts a PostgREST column or JSON path expression (`col`, `data->>loginId`,
 * `data->nested->>key`) into a safely quoted PostgreSQL expression.
 */
export function formatColumnExpr(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes('->')) {
    const parts = trimmed.split(/(->?>)/);
    if (parts.length < 3 || parts.length % 2 === 0) {
      throw new Error(`[pgClient] Unsafe JSON path expression: "${raw}"`);
    }
    let expr = quoteIdent(parts[0]);
    for (let i = 1; i < parts.length; i += 2) {
      const op = parts[i];
      const key = parts[i + 1].trim();
      if ((op !== '->' && op !== '->>') || !SAFE_JSON_KEY_RE.test(key)) {
        throw new Error(`[pgClient] Unsafe JSON path segment: "${raw}"`);
      }
      expr += ` ${op} '${key}'`;
    }
    return expr;
  }
  return quoteIdent(trimmed);
}

export function formatSelectList(columns?: string): string {
  if (!columns || !columns.trim() || columns.trim() === '*') return '*';
  return columns
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((col) => {
      if (col === '*') return '*';
      return formatColumnExpr(col);
    })
    .join(', ');
}

interface FilterClause {
  type: 'cmp' | 'in' | 'is' | 'not_is' | 'or';
  column?: string;
  op?: '=' | '!=' | '>' | '>=' | '<' | '<=' | 'ILIKE';
  value?: unknown;
  rawOr?: string;
}

interface OrderClause {
  column: string;
  ascending: boolean;
  nullsFirst?: boolean;
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '"' && input[i - 1] !== '\\') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (!inQuotes && ch === '(') {
      depth += 1;
      current += ch;
    } else if (!inQuotes && ch === ')') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (!inQuotes && depth === 0 && ch === ',') {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function unquotePostgrestVal(raw: string): string {
  const t = raw.trim();
  if (t.startsWith('"') && t.endsWith('"') && t.length >= 2) {
    return t.slice(1, -1).replace(/\\"/g, '"');
  }
  return t;
}

/**
 * Compiles a single PostgREST filter expression used inside `.or(...)` into
 * parameterized SQL (e.g. `next_retry_at.is.null`, `email.ilike.%foo%`,
 * `next_retry_at.lte.2027-01-01T00:00:00Z`).
 */
export function compileOrExpression(orExpr: string, params: unknown[]): string {
  const terms = splitTopLevelCommas(orExpr);
  const compiled: string[] = [];
  for (const term of terms) {
    const firstDot = term.indexOf('.');
    if (firstDot <= 0) {
      throw new Error(`[pgClient] Invalid .or() term: "${term}"`);
    }
    const secondDot = term.indexOf('.', firstDot + 1);
    if (secondDot <= firstDot) {
      throw new Error(`[pgClient] Invalid .or() operator in term: "${term}"`);
    }
    const colExpr = formatColumnExpr(term.slice(0, firstDot));
    const op = term.slice(firstDot + 1, secondDot).trim().toLowerCase();
    const rawVal = unquotePostgrestVal(term.slice(secondDot + 1));

    if (op === 'is') {
      const lower = rawVal.toLowerCase();
      if (lower === 'null') compiled.push(`${colExpr} IS NULL`);
      else if (lower === 'true') compiled.push(`${colExpr} IS TRUE`);
      else if (lower === 'false') compiled.push(`${colExpr} IS FALSE`);
      else throw new Error(`[pgClient] Unsupported .is value in .or(): "${rawVal}"`);
      continue;
    }

    let sqlOp: string;
    switch (op) {
      case 'eq':
        sqlOp = '=';
        break;
      case 'neq':
        sqlOp = '!=';
        break;
      case 'gt':
        sqlOp = '>';
        break;
      case 'gte':
        sqlOp = '>=';
        break;
      case 'lt':
        sqlOp = '<';
        break;
      case 'lte':
        sqlOp = '<=';
        break;
      case 'ilike':
        sqlOp = 'ILIKE';
        break;
      case 'like':
        sqlOp = 'LIKE';
        break;
      default:
        throw new Error(`[pgClient] Unsupported operator "${op}" in .or() term: "${term}"`);
    }
    params.push(rawVal);
    compiled.push(`${colExpr} ${sqlOp} $${params.length}`);
  }
  return compiled.length > 0 ? `(${compiled.join(' OR ')})` : 'TRUE';
}

function serializeValueForPg(val: unknown): unknown {
  if (val === undefined) return null;
  if (val !== null && typeof val === 'object' && !(val instanceof Date) && !Array.isArray(val)) {
    return JSON.stringify(val);
  }
  return val;
}

export class PgQueryBuilder implements PromiseLike<DbResult<any>> {
  private readonly pool: Pool;
  private readonly table: string;
  private mode: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private selectCols = '*';
  private countExact = false;
  private headOnly = false;
  private payload: Record<string, unknown>[] | Record<string, unknown> | null = null;
  private onConflictCols: string[] = [];
  private ignoreDuplicates = false;
  private returning = false;
  private readonly filters: FilterClause[] = [];
  private readonly orders: OrderClause[] = [];
  private limitVal: number | null = null;
  private offsetVal: number | null = null;
  private expectMode: 'many' | 'single' | 'maybeSingle' = 'many';

  constructor(pool: Pool, table: string) {
    this.pool = pool;
    this.table = table;
  }

  select(columns = '*', options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }): this {
    if (this.mode === 'select') {
      this.selectCols = columns;
    } else {
      this.selectCols = columns;
      this.returning = true;
    }
    if (options?.count === 'exact') this.countExact = true;
    if (options?.head) this.headOnly = true;
    return this;
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]): this {
    this.mode = 'insert';
    this.payload = values;
    return this;
  }

  upsert(
    values: Record<string, unknown> | Record<string, unknown>[],
    options?: { onConflict?: string; ignoreDuplicates?: boolean }
  ): this {
    this.mode = 'upsert';
    this.payload = values;
    if (options?.onConflict) {
      this.onConflictCols = options.onConflict
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
    }
    this.ignoreDuplicates = Boolean(options?.ignoreDuplicates);
    return this;
  }

  update(values: Record<string, unknown>): this {
    this.mode = 'update';
    this.payload = values;
    return this;
  }

  delete(): this {
    this.mode = 'delete';
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push({ type: 'cmp', column, op: '=', value });
    return this;
  }

  neq(column: string, value: unknown): this {
    this.filters.push({ type: 'cmp', column, op: '!=', value });
    return this;
  }

  gt(column: string, value: unknown): this {
    this.filters.push({ type: 'cmp', column, op: '>', value });
    return this;
  }

  gte(column: string, value: unknown): this {
    this.filters.push({ type: 'cmp', column, op: '>=', value });
    return this;
  }

  lt(column: string, value: unknown): this {
    this.filters.push({ type: 'cmp', column, op: '<', value });
    return this;
  }

  lte(column: string, value: unknown): this {
    this.filters.push({ type: 'cmp', column, op: '<=', value });
    return this;
  }

  ilike(column: string, pattern: string): this {
    this.filters.push({ type: 'cmp', column, op: 'ILIKE', value: pattern });
    return this;
  }

  in(column: string, values: unknown[]): this {
    this.filters.push({ type: 'in', column, value: values });
    return this;
  }

  is(column: string, value: null | boolean): this {
    this.filters.push({ type: 'is', column, value });
    return this;
  }

  not(column: string, operator: string, value: unknown): this {
    if (operator === 'is') {
      this.filters.push({ type: 'not_is', column, value });
      return this;
    }
    throw new Error(`[pgClient] Unsupported .not() operator: "${operator}"`);
  }

  or(expression: string): this {
    this.filters.push({ type: 'or', rawOr: expression });
    return this;
  }

  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): this {
    this.orders.push({
      column,
      ascending: options?.ascending !== false,
      nullsFirst: options?.nullsFirst,
    });
    return this;
  }

  limit(count: number): this {
    this.limitVal = Math.max(0, Math.floor(count));
    return this;
  }

  range(from: number, to: number): this {
    const start = Math.max(0, Math.floor(from));
    const end = Math.max(start, Math.floor(to));
    this.offsetVal = start;
    this.limitVal = end - start + 1;
    return this;
  }

  single(): this {
    this.expectMode = 'single';
    return this;
  }

  maybeSingle(): this {
    this.expectMode = 'maybeSingle';
    return this;
  }

  private buildWhereClause(params: unknown[]): string {
    if (this.filters.length === 0) return '';
    const clauses: string[] = [];
    for (const f of this.filters) {
      if (f.type === 'or' && f.rawOr) {
        clauses.push(compileOrExpression(f.rawOr, params));
      } else if (f.type === 'cmp' && f.column && f.op) {
        params.push(serializeValueForPg(f.value));
        clauses.push(`${formatColumnExpr(f.column)} ${f.op} $${params.length}`);
      } else if (f.type === 'in' && f.column) {
        const arr = Array.isArray(f.value) ? f.value : [];
        if (arr.length === 0) {
          clauses.push('FALSE');
        } else {
          const placeholders = arr.map((v) => {
            params.push(serializeValueForPg(v));
            return `$${params.length}`;
          });
          clauses.push(`${formatColumnExpr(f.column)} IN (${placeholders.join(', ')})`);
        }
      } else if (f.type === 'is' && f.column) {
        const expr = formatColumnExpr(f.column);
        if (f.value === null) clauses.push(`${expr} IS NULL`);
        else if (f.value === true) clauses.push(`${expr} IS TRUE`);
        else if (f.value === false) clauses.push(`${expr} IS FALSE`);
      } else if (f.type === 'not_is' && f.column) {
        const expr = formatColumnExpr(f.column);
        if (f.value === null) clauses.push(`${expr} IS NOT NULL`);
        else if (f.value === true) clauses.push(`${expr} IS NOT TRUE`);
        else if (f.value === false) clauses.push(`${expr} IS NOT FALSE`);
      }
    }
    return clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '';
  }

  /**
   * Builds the parameterized SQL statement and parameters without executing.
   * Exported via `toSql()` for unit testing.
   */
  public toSql(): { text: string; params: unknown[]; countText?: string } {
    const tbl = `public.${quoteIdent(this.table)}`;
    const params: unknown[] = [];

    if (this.mode === 'select') {
      const where = this.buildWhereClause(params);
      const countText = this.countExact ? `SELECT COUNT(*)::int AS total FROM ${tbl}${where}` : undefined;
      if (this.headOnly && countText) {
        return { text: countText, params, countText };
      }
      const cols = formatSelectList(this.selectCols);
      let sql = `SELECT ${cols} FROM ${tbl}${where}`;
      if (this.orders.length > 0) {
        const ord = this.orders
          .map((o) => {
            const nulls =
              o.nullsFirst === true ? ' NULLS FIRST' : o.nullsFirst === false ? ' NULLS LAST' : '';
            return `${formatColumnExpr(o.column)} ${o.ascending ? 'ASC' : 'DESC'}${nulls}`;
          })
          .join(', ');
        sql += ` ORDER BY ${ord}`;
      }
      if (this.limitVal !== null) {
        sql += ` LIMIT ${this.limitVal}`;
      }
      if (this.offsetVal !== null) {
        sql += ` OFFSET ${this.offsetVal}`;
      }
      return { text: sql, params, countText };
    }

    if (this.mode === 'insert' || this.mode === 'upsert') {
      const rows = Array.isArray(this.payload)
        ? this.payload
        : this.payload
          ? [this.payload]
          : [];
      if (rows.length === 0) {
        return { text: 'SELECT 1 WHERE FALSE', params: [] };
      }
      const colSet = new Set<string>();
      for (const r of rows) {
        for (const k of Object.keys(r)) colSet.add(k);
      }
      const cols = Array.from(colSet);
      const quotedCols = cols.map((c) => quoteIdent(c)).join(', ');
      const valueTuples = rows.map((row) => {
        const ph = cols.map((c) => {
          params.push(serializeValueForPg(row[c]));
          return `$${params.length}`;
        });
        return `(${ph.join(', ')})`;
      });
      let sql = `INSERT INTO ${tbl} (${quotedCols}) VALUES ${valueTuples.join(', ')}`;
      if (this.mode === 'upsert' && this.onConflictCols.length > 0) {
        const conflictTarget = this.onConflictCols.map((c) => quoteIdent(c)).join(', ');
        if (this.ignoreDuplicates) {
          sql += ` ON CONFLICT (${conflictTarget}) DO NOTHING`;
        } else {
          const updateCols = cols.filter((c) => !this.onConflictCols.includes(c));
          if (updateCols.length > 0) {
            const setList = updateCols.map((c) => `${quoteIdent(c)} = EXCLUDED.${quoteIdent(c)}`).join(', ');
            sql += ` ON CONFLICT (${conflictTarget}) DO UPDATE SET ${setList}`;
          } else {
            sql += ` ON CONFLICT (${conflictTarget}) DO NOTHING`;
          }
        }
      }
      if (this.returning) {
        sql += ` RETURNING ${formatSelectList(this.selectCols)}`;
      }
      return { text: sql, params };
    }

    if (this.mode === 'update') {
      const obj = (this.payload as Record<string, unknown>) || {};
      const keys = Object.keys(obj);
      if (keys.length === 0) {
        return { text: 'SELECT 1 WHERE FALSE', params: [] };
      }
      const setList = keys
        .map((k) => {
          params.push(serializeValueForPg(obj[k]));
          return `${quoteIdent(k)} = $${params.length}`;
        })
        .join(', ');
      const where = this.buildWhereClause(params);
      let sql = `UPDATE ${tbl} SET ${setList}${where}`;
      if (this.returning) {
        sql += ` RETURNING ${formatSelectList(this.selectCols)}`;
      }
      return { text: sql, params };
    }

    // delete
    const where = this.buildWhereClause(params);
    let sql = `DELETE FROM ${tbl}${where}`;
    if (this.returning) {
      sql += ` RETURNING ${formatSelectList(this.selectCols)}`;
    }
    return { text: sql, params };
  }

  private async run(): Promise<DbResult<any>> {
    try {
      const built = this.toSql();
      let count: number | null = null;
      if (this.headOnly && built.countText) {
        const res = await this.pool.query(built.countText, built.params);
        count = Number(res.rows[0]?.total ?? 0);
        return { data: null, error: null, count };
      }
      const res = await this.pool.query(built.text, built.params);
      if (built.countText) {
        // Re-run count without limit/offset if needed
        const countParams: unknown[] = [];
        const where = this.buildWhereClause(countParams);
        const countRes = await this.pool.query(
          `SELECT COUNT(*)::int AS total FROM public.${quoteIdent(this.table)}${where}`,
          countParams
        );
        count = Number(countRes.rows[0]?.total ?? 0);
      }
      const rows = res.rows;
      if (this.expectMode === 'single') {
        if (rows.length !== 1) {
          return {
            data: null,
            error: {
              message: rows.length === 0 ? 'JSON object requested, multiple (or no) rows returned' : 'Multiple rows returned for single()',
              code: 'PGRST116',
            },
            count,
          };
        }
        return { data: rows[0], error: null, count };
      }
      if (this.expectMode === 'maybeSingle') {
        return { data: rows[0] ?? null, error: null, count };
      }
      return { data: rows, error: null, count };
    } catch (err) {
      const e = err as { message?: string; code?: string; detail?: string };
      return {
        data: null,
        error: {
          message: e?.message || 'PostgreSQL query failed.',
          code: e?.code,
          details: e?.detail,
        },
        count: null,
      };
    }
  }

  then<TResult1 = DbResult<any>, TResult2 = never>(
    onfulfilled?: ((value: DbResult<any>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): PromiseLike<TResult1 | TResult2> {
    return this.run().then(onfulfilled, onrejected);
  }
}

export function buildRpcSql(
  fnName: string,
  args: Record<string, unknown> = {}
): { text: string; params: unknown[] } {
  const cleanFn = quoteIdent(fnName);
  const keys = Object.keys(args);
  const params: unknown[] = [];
  const argSql = keys
    .map((k) => {
      params.push(serializeValueForPg(args[k]));
      return `${quoteIdent(k)} := $${params.length}`;
    })
    .join(', ');
  // to_jsonb() ensures composite row returns (e.g. upsert_user_profile) match PostgREST JSON objects
  // while keeping text and jsonb returns unchanged after pg decoding.
  return { text: `SELECT to_jsonb(public.${cleanFn}(${argSql})) AS result`, params };
}

export class PgCompatClient {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  from(table: string): PgQueryBuilder {
    return new PgQueryBuilder(this.pool, table);
  }

  async rpc<T = unknown>(fnName: string, args: Record<string, unknown> = {}): Promise<DbResult<T>> {
    try {
      const { text, params } = buildRpcSql(fnName, args);
      const res = await this.pool.query(text, params);
      const firstRow = res.rows[0] as { result?: T } | undefined;
      return { data: (firstRow?.result ?? null) as T, error: null };
    } catch (err) {
      const e = err as { message?: string; code?: string; detail?: string };
      return {
        data: null as T,
        error: {
          message: e?.message || `RPC ${fnName} failed.`,
          code: e?.code,
          details: e?.detail,
        },
      };
    }
  }
}

let cachedPool: Pool | null = null;
let cachedConnStr = '';
let cachedClient: PgCompatClient | null = null;
let cachedClientPool: Pool | null = null;

export function getPgPool(connectionString: string): Pool {
  if (cachedPool && cachedConnStr === connectionString) {
    return cachedPool;
  }
  const disableSsl =
    (process.env.PGSSLMODE || '').trim().toLowerCase() === 'disable' ||
    /localhost|127\.0\.0\.1/.test(connectionString);

  const config: PoolConfig = {
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    ssl: disableSsl ? false : { rejectUnauthorized: false },
  };
  cachedPool = new Pool(config);
  cachedConnStr = connectionString;
  return cachedPool;
}

export function getAwsPostgresClient(connectionString?: string): PgCompatClient | null {
  const conn = (connectionString ?? process.env.DATABASE_URL ?? '').trim();
  if (!conn) return null;
  const pool = getPgPool(conn);
  if (!cachedClient || cachedClientPool !== pool) {
    cachedClient = new PgCompatClient(pool);
    cachedClientPool = pool;
  }
  return cachedClient;
}
