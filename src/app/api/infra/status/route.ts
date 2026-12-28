import { NextResponse } from 'next/server';
import { getPublicEnvironment } from '@/lib/config/environment';
import { getServerSupabaseForUat, requireOwnerOrExecutive } from '@/lib/server/auth';

export async function GET(request: Request) {
  const pub = getPublicEnvironment();
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireOwnerOrExecutive(supabase, request, pub.schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const r2Configured = Boolean(
    process.env.R2_ACCOUNT_ID?.trim() &&
      process.env.R2_ACCESS_KEY_ID?.trim() &&
      process.env.R2_SECRET_ACCESS_KEY?.trim()
  );
  const s3Configured = Boolean(process.env.AWS_S3_BUCKET?.trim() || process.env.NEXT_PUBLIC_AWS_S3_BUCKET?.trim());

  return NextResponse.json({
    appEnv: pub.appEnv,
    schoolId: pub.schoolId,
    activeBackend: pub.backendProvider,
    activeDbProvider:
      pub.backendProvider === 'aws' ? 'aws-amplify' : pub.backendProvider === 'supabase' ? 'postgres-rest' : 'local',
    providers: {
      supabase: {
        ready: pub.appEnv !== 'production' && Boolean(pub.supabaseUrl && pub.supabaseAnonKey),
        label: 'Supabase PostgreSQL + Auth + Storage (UAT)',
        allowedInCurrentEnv: pub.appEnv !== 'production',
      },
      awsAmplify: {
        ready: pub.appEnv !== 'uat' && Boolean(pub.awsAppSyncEndpoint && pub.awsUserPoolId && pub.awsUserPoolClientId),
        region: pub.awsRegion || 'ap-south-1',
        label: 'AWS Amplify Gen 2 (Cognito + AppSync/DynamoDB — Production)',
        allowedInCurrentEnv: pub.appEnv !== 'uat',
      },
    },
    storage: {
      provider: pub.storageProvider,
      configured: pub.storageProvider === 'cloudflare-r2' ? r2Configured : pub.storageProvider === 's3' ? s3Configured : Boolean(pub.supabaseUrl),
      bucket:
        pub.storageProvider === 's3'
          ? process.env.AWS_S3_BUCKET || process.env.NEXT_PUBLIC_AWS_S3_BUCKET || ''
          : process.env.R2_BUCKET_NAME || 'success-sarthi-media',
      publicBaseUrl: process.env.R2_PUBLIC_BASE_URL || '',
    },
    payments: {
      razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_WEBHOOK_SECRET),
      cashfreeConfigured: Boolean(process.env.CASHFREE_APP_ID),
    },
    whatsappConfigured: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN),
    geminiStudioConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
}
