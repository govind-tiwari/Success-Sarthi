import fs from 'node:fs';
import path from 'node:path';

/**
 * Generates AWS Amplify Gen 3 compatible migrations in ./migrations/
 * from the source-of-truth Supabase migrations in ./supabase/migrations/.
 *
 * Original supabase/migrations/*.sql files are NEVER modified so Vercel UAT
 * continues working identically.
 */

const root = process.cwd();
const srcDir = path.join(root, 'supabase', 'migrations');
const outDir = path.join(root, 'migrations');

const files = fs
  .readdirSync(srcDir)
  .filter((f) => /^\d{4}_.+\.sql$/i.test(f))
  .sort();

fs.mkdirSync(outDir, { recursive: true });

// Remove stale generated files only if they match our exact 202701010000XX prefix
for (const existing of fs.readdirSync(outDir)) {
  if (/^202701010000\d{2}_.+\.sql$/.test(existing)) {
    fs.unlinkSync(path.join(outDir, existing));
  }
}

const HELPER_BLOCK = `-- Amplify Gen 3 compatibility helpers (in public; never modifies platform auth schema)
create extension if not exists "pgcrypto" with schema extensions cascade;

create or replace function public.current_jwt()
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
$$;

create or replace function public.current_jwt_role()
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    public.current_jwt() ->> 'role',
    current_user::text
  );
$$;
`;

function transformSql(filename, sql) {
  let out = sql.replace(/\r\n/g, '\n');

  // 1. Replace Supabase-style extension install with Amplify Gen 3 allowlist form
  out = out.replace(
    /create\s+extension\s+if\s+not\s+exists\s+pgcrypto\s*;/gi,
    'create extension if not exists "pgcrypto" with schema extensions cascade;'
  );

  // 2. Replace auth.users UUID FK with Firebase-compatible text owner_uid
  out = out.replace(
    /owner_uid\s+uuid\s+references\s+auth\.users\(id\)\s+on\s+delete\s+set\s+null/gi,
    'owner_uid text'
  );

  // 3. Replace Supabase-only auth.jwt() / auth.role() calls with public helpers
  out = out.replace(/\bauth\.jwt\(\)/gi, 'public.current_jwt()');
  out = out.replace(/\bauth\.role\(\)/gi, 'public.current_jwt_role()');

  // 4. Normalize auth.uid() comparisons in policies (returns text in Amplify Gen 3)
  out = out.replace(/owner_uid\s*=\s*auth\.uid\(\)/gi, 'owner_uid = (select auth.uid())');
  out = out.replace(/coalesce\(auth\.uid\(\)::text,\s*''\)/gi, "coalesce((select auth.uid()), '')");
  out = out.replace(/auth\.uid\(\)::text/gi, '(select auth.uid())');

  // 5. Inject compatibility helpers right after the first extension line in 0001
  // Use a function replacement so JS does not collapse $$ -> $ in PL/pgSQL bodies.
  if (filename.startsWith('0001_')) {
    out = out.replace(
      'create extension if not exists "pgcrypto" with schema extensions cascade;',
      () => HELPER_BLOCK.trim()
    );
  }

  return `-- Generated from supabase/migrations/${filename} for AWS Amplify Gen 3.\n-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs\n\n${out.trim()}\n`;
}

for (const file of files) {
  const num = file.slice(0, 4);
  const rest = file.slice(5); // strip NNNN_
  const seq = num.slice(-2); // 01..13
  const targetName = `202701010000${seq}_${rest}`;
  const content = fs.readFileSync(path.join(srcDir, file), 'utf8');
  fs.writeFileSync(path.join(outDir, targetName), transformSql(file, content), 'utf8');
  console.log(`Generated migrations/${targetName}`);
}

console.log(`Done: ${files.length} Amplify Gen 3 migrations generated.`);
