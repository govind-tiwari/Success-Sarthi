import { NextResponse } from 'next/server';

export async function GET() {
  const configured = Boolean(
    process.env.R2_ACCOUNT_ID?.trim() &&
      process.env.R2_ACCESS_KEY_ID?.trim() &&
      process.env.R2_SECRET_ACCESS_KEY?.trim()
  );
  return NextResponse.json({
    configured,
    bucket: process.env.R2_BUCKET_NAME?.trim() || 'success-sarthi-media',
    publicBaseUrl: process.env.R2_PUBLIC_BASE_URL?.trim() || '',
    endpointPattern: 'https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com',
  });
}
