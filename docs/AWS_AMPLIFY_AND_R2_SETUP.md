# Success Sarthi — AWS Amplify Basic + Cloudflare R2 + Next.js PWA Setup Guide

This repository is live-preview ready with **Firebase** right now AND structured so you can push directly to **GitHub** and run production on **AWS Amplify Basic** with **Cloudflare R2** object storage.

## 1. Where Every Layer Lives in Production

| Layer | Production Choice | Repo Files |
| --- | --- | --- |
| Hosting & Build | **AWS Amplify Basic** (GitHub CI/CD) | `amplify.yml` |
| Database & Auth | **AWS Amplify Data (DynamoDB)** *or* **PostgreSQL / RDS** *or* **Firebase Firestore** | `amplify/data/resource.ts`, `amplify/auth/resource.ts`, `src/lib/db/provider.ts` |
| Images, Docs & PDFs | **Cloudflare R2** (zero egress fees, S3-compatible) | `server.ts` (`/api/storage/r2/*`), `src/lib/storage/r2.ts` |
| PWA (Installable App) | **Vite PWA** (active now) + **Next.js App Router + Serwist** blueprint | `vite.config.ts`, `public/pwa-*.png`, `nextjs-pwa-blueprint/` |
| Payments & WhatsApp | Razorpay / Cashfree (webhook verified) + WhatsApp Business API | `server.ts` (`/api/payments/verify`) |

## 2. Cloudflare R2 Bucket Setup (5 Minutes)

1. Go to **Cloudflare Dashboard → R2 Object Storage → Create Bucket** named `success-sarthi-media`.
2. Enable a custom domain or public `r2.dev` URL for public gallery/banner assets (keep `admissions/` and `records/` private via presigned URLs).
3. Under **Manage R2 API Tokens**, create a token with **Object Read & Write** scoped to `success-sarthi-media`.
4. Add CORS rule on the bucket so browser presigned PUT uploads work from your Amplify domain:
   ```json
   [
     {
       "AllowedOrigins": ["https://*.amplifyapp.com", "http://localhost:3000"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["Content-Type"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
5. Set these environment variables in **AWS Amplify Console → Environment variables**:
   - `R2_ACCOUNT_ID`
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_BUCKET_NAME=success-sarthi-media`
   - `R2_PUBLIC_BASE_URL=https://media.your-school-domain.com`

## 3. Deploy on AWS Amplify Basic from GitHub

1. Push this repository to your GitHub repo.
2. Open **AWS Amplify Console → Create new app → GitHub**.
3. Amplify automatically detects `amplify.yml`.
4. Set `VITE_DB_PROVIDER=aws-amplify` (or `postgres-rest` if using Spring Boot / PostgreSQL from PRD §6, or keep `firebase` while piloting).
5. To switch the frontend wrapper to **Next.js App Router PWA**, copy `nextjs-pwa-blueprint/` into your Next.js `app/` folder and install `@serwist/next serwist` (do **not** use the deprecated `next-pwa` package). Change `baseDirectory` in `amplify.yml` from `dist` to `.next`.
