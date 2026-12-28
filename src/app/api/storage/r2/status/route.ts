import { NextResponse } from 'next/server';

export async function GET() {
  const configured = Boolean(
    process.env.R2_ACCOUNT_ID?.trim() &&
      process.env.R2_ACCESS_KEY_ID?.trim() &&
      process.env.R2_SECRET_ACCESS_KEY?.trim()
  );
  return NextResponse.json({
    configured,
    provider: 'cloudflare-r2',
  });
}
