#!/usr/bin/env node
/**
 * Read-only reconciliation checker comparing row counts across all Success Sarthi
 * PostgreSQL tables between Source (Supabase) and Target (AWS Amplify / RDS PostgreSQL).
 *
 * Usage:
 *   SOURCE_DATABASE_URL="postgres://..." TARGET_DATABASE_URL="postgres://..." node scripts/migrate-supabase-to-aws.mjs
 *
 * Never prints database URLs or credentials. Strictly read-only (SELECT COUNT(*)).
 */

import pg from 'pg';

const TABLES = [
  'school_content',
  'school_settings',
  'school_classes',
  'students',
  'admission_enquiries',
  'tap_events',
  'fee_bills',
  'audit_logs',
  'erp_records',
  'user_profiles',
  'user_activity_logs',
  'user_auth_identities',
  'account_audit_logs',
  'notification_outbox',
  'fcm_tokens',
  'student_credentials',
  'in_app_notifications',
  'impersonation_sessions',
  'impersonation_audit_logs',
  'developer_config_entries',
  'developer_config_history',
  'developer_error_events',
  'developer_audit_logs',
  'billing_settings',
  'student_fee_enrollments',
  'fee_offers',
  'fee_invoices',
  'fee_payment_submissions',
  'fee_payment_allocations',
  'fee_receipts',
  'fee_offer_redemptions',
  'fee_ledger_entries',
  'billing_audit_logs',
];

async function countTables(label, url) {
  const isLocal = /localhost|127\.0\.0\.1/.test(url);
  const client = new pg.Client({
    connectionString: url,
    ssl: isLocal ? false : { rejectUnauthorized: false },
  });
  await client.connect();
  const counts = {};
  try {
    for (const table of TABLES) {
      const exists = await client.query(
        `SELECT to_regclass($1) IS NOT NULL AS ok`,
        [`public.${table}`]
      );
      if (!exists.rows[0]?.ok) {
        counts[table] = 'MISSING';
        continue;
      }
      const res = await client.query(`SELECT COUNT(*)::int AS cnt FROM public."${table}"`);
      counts[table] = res.rows[0]?.cnt ?? 0;
    }
  } finally {
    await client.end();
  }
  return counts;
}

const sourceUrl = process.env.SOURCE_DATABASE_URL?.trim();
const targetUrl = process.env.TARGET_DATABASE_URL?.trim();
if (!sourceUrl || !targetUrl) {
  console.error('Set SOURCE_DATABASE_URL and TARGET_DATABASE_URL environment variables.');
  process.exit(1);
}

const [sourceCounts, targetCounts] = await Promise.all([
  countTables('source', sourceUrl),
  countTables('target', targetUrl),
]);

let mismatches = 0;
console.log('TABLE'.padEnd(30), 'SOURCE'.padStart(10), 'TARGET'.padStart(10), 'STATUS');
console.log('-'.repeat(62));
for (const table of TABLES) {
  const s = sourceCounts[table];
  const t = targetCounts[table];
  const ok = s === t;
  if (!ok) mismatches += 1;
  console.log(
    table.padEnd(30),
    String(s).padStart(10),
    String(t).padStart(10),
    ok ? 'MATCH' : 'MISMATCH'
  );
}
console.log('-'.repeat(62));
console.log(mismatches === 0 ? 'RECONCILIATION PASSED (0 mismatches)' : `RECONCILIATION FAILED (${mismatches} mismatch(es))`);
process.exit(mismatches === 0 ? 0 : 2);
