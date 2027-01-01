import 'server-only';
import { S3Client } from '@aws-sdk/client-s3';
import { resolveAppEnvironment } from '@/lib/config/environment';

let cachedR2Client: S3Client | null = null;
let cachedR2ClientKey = '';

let cachedS3Client: S3Client | null = null;
let cachedS3Region = '';

export function getR2StorageClient(): {
  client: S3Client;
  bucket: string;
  publicBaseUrl: string;
} | null {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET_NAME?.trim() || 'success-sarthi-media';
  const publicBaseUrl = process.env.R2_PUBLIC_BASE_URL?.trim() || '';

  if (!accountId || !accessKeyId || !secretAccessKey) {
    return null;
  }

  const clientKey = `${accountId}:${accessKeyId}`;
  if (!cachedR2Client || cachedR2ClientKey !== clientKey) {
    cachedR2Client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    cachedR2ClientKey = clientKey;
  }

  return { client: cachedR2Client, bucket, publicBaseUrl };
}

export function getAwsS3StorageClient(): {
  client: S3Client;
  bucket: string;
  region: string;
} | null {
  const appEnv = resolveAppEnvironment();
  const bucket = process.env.AWS_S3_BUCKET?.trim();
  if (appEnv !== 'production' || !bucket) {
    return null;
  }

  const region = process.env.AWS_REGION || 'ap-south-1';
  if (!cachedS3Client || cachedS3Region !== region) {
    cachedS3Client = new S3Client({
      region,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    cachedS3Region = region;
  }

  return { client: cachedS3Client, bucket, region };
}
