# Success Sarthi — AWS Amplify Gen 3 Migration Runbook

## 1. Architecture Summary

| Layer | Service | Status |
|---|---|---|
| **Hosting / SSR / API Routes** | **AWS Amplify Gen 3** (`$0/mo` Basic plan, Next.js 16.5.3 SSR via `@aws-amplifygen3/adapter-nextjs`, `ap-south-1` Mumbai) | Ready (`amplify.jsonc`) |
| **Database** | **Amplify Gen 3 Managed PostgreSQL** (`@aws-amplifygen3/backend-client-js` SigV4 `service_role` via auto-injected `AMPLIFY_BACKEND_URL`) — *also works with RDS / direct Postgres via `DATABASE_URL` (`src/lib/db/pgClient.ts`)* | Ready (`migrations/` + `src/lib/db/amplifyBackendClient.ts` + `src/lib/db/pgClient.ts`) |
| **Authentication & Push** | Firebase Auth (`trim-scion-34flp`) + FCM (`success-sarthi-push`) | **Unchanged** |
| **Media & Document Storage** | Cloudflare R2 (`success-sarthi-media`, `$0` egress) | **Unchanged** |
| **Transactional Email** | Resend (`admissions@successsarathi.com`) | **Unchanged** |
| **Scheduled Billing Cron** | Amazon EventBridge Scheduler (`cron(0 0 1 * ? *)`) → `/api/cron/monthly-billing` (`CRON_SECRET`) | Manual step below |

> **Zero-downtime coexistence:**
> Server DB entry points (`src/lib/server/auth.ts` and `src/lib/backend/providers/supabase/server.ts`) resolve in this order:
> 1. `AMPLIFY_BACKEND_URL` → Amplify Gen 3 SigV4-signed `service_role` client (no static password, no secret key).
> 2. `DATABASE_URL` → Parameterized `pg` adapter (`src/lib/db/pgClient.ts`, works with RDS / direct Postgres).
> 3. Supabase (`NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`) → Vercel UAT fallback.

---

## 2. Step-by-Step Deployment (Project `934240165471`, Selected Region `ap-south-1`)

### Step 1: Create & Deploy Amplify Gen 3 Preview Environment
```bash
# 1. Confirm app name (becomes <app>.amplify.app — cannot be renamed later)
aws amplifygen3 create --name success-sarthi --region ap-south-1

# 2. Deploy preview environment (provisions managed PostgreSQL + applies all 13 migrations/*.sql)
aws amplifygen3 deploy --region ap-south-1
```
*(To connect automatic Git deploys from GitHub after confirming: `aws amplifygen3 app edit --git . --git-branch main --region ap-south-1`.)*

### Step 2: Set Runtime Environment Variables & Secrets (NO Supabase keys!)
Use `aws amplifygen3 var set` (`--secret` pipes value via stdin — never commit secrets):
- **Plaintext vars (`-e preview` / `-e production`):**
  - `APP_ENV=production`, `NEXT_PUBLIC_APP_ENV=production`
  - `NEXT_PUBLIC_BACKEND_PROVIDER=postgres`, `NEXT_PUBLIC_AUTH_PROVIDER=firebase`, `NEXT_PUBLIC_STORAGE_PROVIDER=cloudflare-r2`
  - `NEXT_PUBLIC_SCHOOL_ID=success-sarthi`
  - `R2_BUCKET_NAME`, `R2_PUBLIC_BASE_URL`, `RESEND_FROM_EMAIL=admissions@successsarathi.com`, `SUPER_ADMIN_EMAIL=govindtiwari1998@gmail.com`
  - `NEXT_PUBLIC_FIREBASE_FCM_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_FCM_API_KEY`, `NEXT_PUBLIC_FIREBASE_FCM_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_FCM_APP_ID`, `NEXT_PUBLIC_FIREBASE_VAPID_KEY`
- **Secrets (`--secret`):**
  - `SESSION_SECRET`, `STUDENT_SESSION_SECRET`, `IMPERSONATION_SESSION_SECRET`, `DEVELOPER_CONFIG_MASTER_KEY`, `CRON_SECRET`
  - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`
  - `RESEND_API_KEY`, `FCM_SERVICE_ACCOUNT_JSON`

*(Do **NOT** set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, or `SUPABASE_SERVICE_ROLE_KEY` — production isolation rejects them.)*

Redeploy after setting vars so the new deployment picks them up.

### Step 3: Migrate Data from Supabase → Amplify Gen 3 Managed PostgreSQL
```bash
# 1. Export data only from Supabase (schema already created by migrations/)
pg_dump "<SUPABASE_DATABASE_URL>" --data-only --format=custom --no-owner --no-acl -f success_sarthi_data.dump

# 2. Get short-lived Amplify Gen 3 relay connection token
aws amplifygen3 db token -e preview --region ap-south-1 --output json

# 3. Restore via psql / pg_restore using the relay host/port/user/database + token password
aws amplifygen3 db connect -e preview --region ap-south-1 --print
# (Or restore SQL dumps via `aws amplifygen3 db query --env preview --file data.sql`)

# 4. Reconcile row counts across all 33 tables
SOURCE_DATABASE_URL="<SUPABASE_DATABASE_URL>" \
TARGET_DATABASE_URL="<AMPLIFY_RELAY_URI>" \
node scripts/migrate-supabase-to-aws.mjs
```

### Step 4: Verify Preview Environment
1. Add the preview `*.amplify.app` URL from `aws amplifygen3 deploy` to **Firebase Auth → Authorized domains** (`trim-scion-34flp`).
2. Add the preview origin to **Cloudflare R2 CORS**.
3. Check `aws amplifygen3 db lint -e preview --region ap-south-1` and `GET /api/health`.
4. Smoke test: Google Sign-In, Public Homepage (real phone/email/offers), Student Login, CRUD + Delete (Inventory, Holidays, Students, Admissions), Fee Quote + QR Upload + Verify/Reject + Receipt, Multi-admin Resend email, FCM push, and `after()` background notifications in CloudWatch logs.

### Step 5: Production Deploy, Cron & DNS Cutover
1. Only after preview passes 100%, confirm and run:
   ```bash
   aws amplifygen3 deploy -e production --region ap-south-1
   ```
   Set production vars/secrets and migrate production data (each environment has its own isolated PostgreSQL database).
2. Create an **EventBridge Scheduler** schedule in `ap-south-1` (`cron(0 0 1 * ? *)`) calling `POST https://<production-domain>/api/cron/monthly-billing` with `Authorization: Bearer <CRON_SECRET>`.
3. Cut over `www.successsarathi.com` / `successsarathi.com` DNS in Hostinger (`aws amplifygen3 domain add`) and update `APP_URL` in GitHub Actions for the Android APK.
4. **Rollback (< 2 minutes):** Keep Vercel + Supabase untouched for 7–14 days. Point DNS back to Vercel (`CNAME www → af55f995b921a1a2.vercel-dns-017.com`, `A @ → 216.198.79.1`) if needed.

---

## 3. Regenerating Amplify Gen 3 Migrations
`supabase/migrations/0001..0013` remain the source of truth for Vercel UAT. Whenever a new Supabase migration is added before cutover, run:
```bash
node scripts/generate-amplify-migrations.mjs
```
Never edit an already-applied file in `migrations/` (`checksum_mismatch`).
