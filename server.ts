import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Idempotency ledger for payment webhooks (replace with DynamoDB/RDS table in production)
const processedPaymentEvents = new Map<string, { billNumber: string; verifiedAt: string; status: string }>();

// Dedicated v1beta Gemini client for Nano Banana 3 SVG layering
function getImageBetaAi() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      timeout: 300_000,
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
}

// Cloudflare R2 S3-compatible client helper
function getR2Client() {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET_NAME?.trim() || 'success-sarthi-media';
  const publicBaseUrl = process.env.R2_PUBLIC_BASE_URL?.trim() || '';

  if (!accountId || !accessKeyId || !secretAccessKey) {
    return { configured: false as const, bucket, publicBaseUrl, client: null };
  }

  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });

  return { configured: true as const, bucket, publicBaseUrl, client };
}

const ALLOWED_FOLDERS = new Set(['banners', 'gallery', 'catalog', 'admissions', 'students', 'receipts', 'certificates', 'svg-studio']);
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'application/pdf',
]);

// Mirrors src/lib/storage/imageUpload.ts. This legacy Express surface has no
// auth of its own; the Next.js presign route is the production path.
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TOO_LARGE_MESSAGE = 'Image size must not exceed 5 MB.';
const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'application/pdf': 'pdf',
};

function sniffMimeFromHex(hex: string): string | null {
  const clean = hex.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(clean) || clean.length % 2 !== 0) return null;
  const bytes = Buffer.from(clean, 'hex');
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes.subarray(1, 4).toString('ascii') === 'PNG') return 'image/png';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  const gif = bytes.subarray(0, 6).toString('ascii');
  if (gif === 'GIF87a' || gif === 'GIF89a') return 'image/gif';
  if (bytes.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  const text = bytes.toString('utf8').replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (text.startsWith('<svg') || ((text.startsWith('<?xml') || text.startsWith('<!--')) && text.includes('<svg'))) return 'image/svg+xml';
  return null;
}

function sanitizeSegment(input: string, fallback: string, maxLen = 64): string {
  const cleaned = input.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.{2,}/g, '_').slice(0, maxLen);
  return cleaned || fallback;
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  // Infrastructure readiness endpoint (exposes zero secrets)
  app.get('/api/infra/status', (_req, res) => {
    const r2 = getR2Client();
    res.json({
      schoolId: process.env.VITE_SCHOOL_ID || 'success-sarthi',
      activeDbProvider: process.env.VITE_DB_PROVIDER || 'firebase',
      providers: {
        firebase: { ready: true, label: 'Firebase Firestore (Active Prototype)' },
        awsAmplify: {
          ready: Boolean(process.env.VITE_AWS_APPSYNC_ENDPOINT || process.env.AWS_REGION),
          region: process.env.AWS_REGION || 'ap-south-1',
          label: 'AWS Amplify Basic / Data (DynamoDB)',
        },
        postgresRest: {
          ready: Boolean(process.env.DATABASE_URL),
          label: 'PostgreSQL / RDS + Spring Boot REST',
        },
      },
      storage: {
        provider: 'cloudflare-r2',
        configured: r2.configured,
        bucket: r2.bucket,
        publicBaseUrl: r2.publicBaseUrl,
      },
      payments: {
        razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_WEBHOOK_SECRET),
        cashfreeConfigured: Boolean(process.env.CASHFREE_APP_ID),
      },
      whatsappConfigured: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN),
      geminiStudioConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // Cloudflare R2 status
  app.get('/api/storage/r2/status', (_req, res) => {
    const r2 = getR2Client();
    res.json({
      configured: r2.configured,
      bucket: r2.bucket,
      publicBaseUrl: r2.publicBaseUrl,
      endpointPattern: 'https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com',
    });
  });

  // Cloudflare R2 presigned PUT upload URL generator
  app.post('/api/storage/r2/presign-upload', async (req, res) => {
    try {
      const { schoolId = 'success-sarthi', folder = 'gallery', fileName, contentType, fileSize, magicHeaderHex, width, height } = req.body ?? {};
      if (typeof fileName !== 'string' || typeof contentType !== 'string') {
        res.status(400).json({ error: 'fileName and contentType are required.' });
        return;
      }
      if (['image/bmp', 'image/heic', 'image/heif'].includes(contentType)) {
        res.status(400).json({ error: 'BMP and HEIC/HEIF images must be converted to JPG, PNG or WebP before upload.' });
        return;
      }
      if (!ALLOWED_MIME_TYPES.has(contentType)) {
        res.status(400).json({ error: `Unsupported file type: ${contentType}. Allowed: JPEG, PNG, WebP, GIF, SVG, PDF.` });
        return;
      }
      if (typeof fileSize !== 'number' || !Number.isInteger(fileSize) || fileSize <= 0) {
        res.status(400).json({ error: 'fileSize must be a positive whole number of bytes.' });
        return;
      }
      if (contentType.startsWith('image/') && fileSize > MAX_IMAGE_BYTES) {
        res.status(413).json({ error: IMAGE_TOO_LARGE_MESSAGE });
        return;
      }
      if (!contentType.startsWith('image/') && fileSize > 15 * 1024 * 1024) {
        res.status(413).json({ error: 'File size must be 15 MB or less.' });
        return;
      }
      if (typeof magicHeaderHex !== 'string' || sniffMimeFromHex(magicHeaderHex) !== contentType) {
        res.status(400).json({ error: 'File signature does not match the declared contentType.' });
        return;
      }
      if (contentType.startsWith('image/') && contentType !== 'image/svg+xml') {
        if (typeof width !== 'number' || typeof height !== 'number' || width < 1 || height < 1 || width > 12000 || height > 12000 || width * height > 40_000_000) {
          res.status(400).json({ error: 'Image dimensions are too large. Maximum is 12000 x 12000 pixels and 40 megapixels.' });
          return;
        }
      }
      if (!ALLOWED_FOLDERS.has(String(folder))) {
        res.status(400).json({ error: `Invalid or missing upload folder: "${String(folder)}".` });
        return;
      }

      const safeSchool = sanitizeSegment(String(schoolId), 'success-sarthi', 40);
      const safeFolder = String(folder);
      const canonicalName = `${path.basename(fileName).replace(/\.[^.]*$/, '') || 'asset'}.${MIME_TO_EXT[contentType]}`;
      const safeFile = sanitizeSegment(canonicalName, 'asset', 80);
      const key = `${safeSchool}/${safeFolder}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeFile}`;

      const r2 = getR2Client();
      if (!r2.configured || !r2.client) {
        res.json({
          configured: false,
          mode: 'prototype-local',
          key,
          message:
            'Cloudflare R2 credentials are not set in this preview. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME on AWS Amplify to enable live presigned uploads.',
        });
        return;
      }

      const command = new PutObjectCommand({
        Bucket: r2.bucket,
        Key: key,
        ContentType: contentType,
        ContentLength: fileSize,
      });
      const uploadUrl = await getSignedUrl(r2.client, command, { expiresIn: 300 });
      const publicUrl = r2.publicBaseUrl ? `${r2.publicBaseUrl.replace(/\/$/, '')}/${key}` : null;

      res.json({
        configured: true,
        mode: 'cloudflare-r2',
        key,
        uploadUrl,
        publicUrl,
        expiresIn: 300,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to create R2 upload URL.',
      });
    }
  });

  // Cloudflare R2 presigned GET URL generator for private documents
  app.post('/api/storage/r2/presign-download', async (req, res) => {
    try {
      const { key } = req.body ?? {};
      if (typeof key !== 'string' || !key.trim() || key.includes('..') || key.startsWith('/')) {
        res.status(400).json({ error: 'Valid R2 object key is required.' });
        return;
      }
      const r2 = getR2Client();
      if (!r2.configured || !r2.client) {
        res.status(503).json({ error: 'Cloudflare R2 credentials are not configured.' });
        return;
      }
      const command = new GetObjectCommand({ Bucket: r2.bucket, Key: key.trim() });
      const downloadUrl = await getSignedUrl(r2.client, command, { expiresIn: 300 });
      res.json({ downloadUrl, expiresIn: 300 });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to create R2 download URL.',
      });
    }
  });

  // Server-side idempotent payment verification endpoint (Razorpay / Cashfree ready)
  app.post('/api/payments/verify', (req, res) => {
    const { gateway = 'razorpay', eventId, orderId, paymentId, signature, billNumber, amount } = req.body ?? {};
    if (typeof eventId !== 'string' || !eventId.trim() || typeof billNumber !== 'string') {
      res.status(400).json({ error: 'eventId and billNumber are required.' });
      return;
    }

    const existing = processedPaymentEvents.get(eventId);
    if (existing) {
      res.json({
        duplicate: true,
        verified: true,
        message: 'Duplicate webhook ignored. Payment was already recorded once.',
        record: existing,
      });
      return;
    }

    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (gateway === 'razorpay' && webhookSecret && typeof orderId === 'string' && typeof paymentId === 'string' && typeof signature === 'string') {
      const expected = crypto.createHmac('sha256', webhookSecret).update(`${orderId}|${paymentId}`).digest('hex');
      const sigBuf = Buffer.from(signature);
      const expBuf = Buffer.from(expected);
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        res.status(401).json({ error: 'Invalid payment gateway signature.' });
        return;
      }
    }

    const record = {
      billNumber: String(billNumber).slice(0, 40),
      verifiedAt: new Date().toISOString(),
      status: 'paid',
      gateway: String(gateway),
      amount: typeof amount === 'number' ? amount : 0,
    };
    processedPaymentEvents.set(eventId, record);

    res.json({
      duplicate: false,
      verified: true,
      mode: webhookSecret ? 'signature-verified' : 'prototype-verified',
      record,
    });
  });

  // Server-side Gemini Nano Banana 3 Layered SVG generator (v1beta)
  app.post('/api/studio/layered-svg', async (req, res) => {
    try {
      const { prompt, aspectRatio = '1:1' } = req.body ?? {};
      if (typeof prompt !== 'string' || prompt.trim().length < 5 || prompt.trim().length > 800) {
        res.status(400).json({ error: 'Please enter a prompt between 5 and 800 characters.' });
        return;
      }

      const imageBetaAi = getImageBetaAi();
      if (!imageBetaAi) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured. Add a billing-enabled key in Settings → Secrets to generate editable layered SVGs with gemini-nano-banana-3.',
        });
        return;
      }

      const allowedRatios = new Set(['1:1', '4:3', '16:9', '3:4', '3:2']);
      const safeRatio = allowedRatios.has(String(aspectRatio)) ? String(aspectRatio) : '1:1';

      const interaction = await imageBetaAi.interactions.create({
        model: 'gemini-nano-banana-3',
        input: prompt.trim(),
        generation_config: {
          image_config: { task: 'svg_layering' },
          thinking_level: 'medium',
        },
        response_format: {
          type: 'image',
          aspect_ratio: safeRatio,
        },
        store: false,
      });

      let svgContent = '';
      let previewDataUrl = '';

      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'image' && block.data) {
              if (block.mime_type === 'image/svg+xml') {
                svgContent = Buffer.from(block.data, 'base64').toString('utf-8');
              } else {
                previewDataUrl = `data:${block.mime_type || 'image/png'};base64,${block.data}`;
              }
            }
          }
        }
      }

      if (!svgContent) {
        res.status(502).json({
          error: 'The model did not return an image/svg+xml block. Confirm your paid API key is enabled for gemini-nano-banana-3.',
        });
        return;
      }

      res.json({
        svg: svgContent,
        previewDataUrl,
        model: 'gemini-nano-banana-3',
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      const isQuotaOrAuth = /429|RESOURCE_EXHAUSTED|403|PERMISSION_DENIED|API_KEY_INVALID/i.test(msg);
      res.status(isQuotaOrAuth ? 402 : 500).json({
        error: isQuotaOrAuth
          ? 'This model requires a paid Gemini API key. Select a billing-enabled key in Settings → Secrets and try again.'
          : msg,
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Success Sarthi server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
