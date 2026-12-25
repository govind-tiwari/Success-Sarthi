import { getPublicEnvironment } from '@/lib/config/environment';

export interface AwsProductionConfig {
  region: string;
  appSyncEndpoint?: string;
  userPoolId?: string;
  userPoolClientId?: string;
  storageBucket?: string;
  configured: boolean;
}

export function getAwsPublicConfig(): AwsProductionConfig {
  const env = getPublicEnvironment();
  return {
    region: env.awsRegion || 'ap-south-1',
    appSyncEndpoint: env.awsAppSyncEndpoint,
    userPoolId: env.awsUserPoolId,
    userPoolClientId: env.awsUserPoolClientId,
    storageBucket: process.env.NEXT_PUBLIC_AWS_S3_BUCKET || undefined,
    configured: Boolean(env.awsAppSyncEndpoint && env.awsUserPoolId && env.awsUserPoolClientId),
  };
}
