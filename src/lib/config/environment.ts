export type AppEnvironment = 'development' | 'uat' | 'production';
export type BackendProviderKind = 'supabase' | 'aws' | 'local';
export type AuthProviderKind = 'supabase' | 'firebase' | 'cognito' | 'local';

export type StorageProviderKind = 's3' | 'supabase-storage' | 'cloudflare-r2' | 'local';

export interface PublicEnvironmentConfig {
  appEnv: AppEnvironment;
  backendProvider: BackendProviderKind;
  authProvider: AuthProviderKind;
  storageProvider: StorageProviderKind;
  schoolId: string;
  usePostgresApi?: boolean;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  awsRegion?: string;
  awsAppSyncEndpoint?: string;
  awsUserPoolId?: string;
  awsUserPoolClientId?: string;
}

export function resolveAppEnvironment(raw?: string): AppEnvironment {
  const value = (raw ?? process.env.NEXT_PUBLIC_APP_ENV ?? process.env.APP_ENV ?? '').trim().toLowerCase();
  if (value === 'production' || value === 'prod') return 'production';
  if (value === 'uat' || value === 'staging' || value === 'preview') return 'uat';
  return 'development';
}

export function resolveBackendProvider(appEnv: AppEnvironment): BackendProviderKind {
  const explicit = (process.env.NEXT_PUBLIC_BACKEND_PROVIDER ?? process.env.BACKEND_PROVIDER ?? '').trim().toLowerCase();

  // Strict environment isolation: Production MUST use AWS (incl. AWS-managed PostgreSQL) and NEVER Supabase or local.
  if (appEnv === 'production') {
    if (explicit === 'supabase' || explicit === 'firebase' || explicit === 'local') {
      throw new Error(
        `[Environment Isolation Error] Production environment cannot use backend provider "${explicit}". Production must use "aws".`
      );
    }
    return 'aws';
  }

  // Strict environment isolation: UAT MUST use Supabase and NEVER Production AWS.
  if (appEnv === 'uat') {
    if (explicit === 'aws' || explicit === 'postgres' || explicit === 'local') {
      throw new Error(
        `[Environment Isolation Error] UAT environment cannot use backend provider "${explicit}". UAT must use "supabase".`
      );
    }
    return 'supabase';
  }

  // Development may select supabase, aws, postgres (mapped to aws), or local preview.
  if (explicit === 'supabase' || explicit === 'aws' || explicit === 'local') {
    return explicit;
  }
  if (explicit === 'postgres') {
    return 'aws';
  }
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return 'supabase';
  }
  if (
    process.env.NEXT_PUBLIC_AWS_APPSYNC_ENDPOINT ||
    process.env.AWS_APPSYNC_ENDPOINT ||
    process.env.DATABASE_URL
  ) {
    return 'aws';
  }
  return 'local';
}

export function resolveStorageProvider(appEnv: AppEnvironment): StorageProviderKind {
  const explicit = (process.env.NEXT_PUBLIC_STORAGE_PROVIDER ?? process.env.STORAGE_PROVIDER ?? '').trim().toLowerCase();
  if (explicit === 's3' || explicit === 'supabase-storage' || explicit === 'cloudflare-r2' || explicit === 'local') {
    if (appEnv === 'production' && explicit === 'supabase-storage') {
      throw new Error(
        '[Environment Isolation Error] Production cannot use "supabase-storage". Use "s3" or "cloudflare-r2".'
      );
    }
    return explicit;
  }
  if (appEnv === 'production') {
    return process.env.R2_ACCOUNT_ID ? 'cloudflare-r2' : 's3';
  }
  if (appEnv === 'uat') {
    return process.env.R2_ACCOUNT_ID ? 'cloudflare-r2' : 'supabase-storage';
  }
  return 'local';
}

/**
 * Verifies that Production never receives Supabase credentials and UAT never
 * receives AWS production backend secrets. Throws immediately on violations.
 */
export function assertEnvironmentIsolation(env: NodeJS.ProcessEnv = process.env): {
  appEnv: AppEnvironment;
  backendProvider: BackendProviderKind;
  warnings: string[];
} {
  const appEnv = resolveAppEnvironment(env.NEXT_PUBLIC_APP_ENV ?? env.APP_ENV);
  const warnings: string[] = [];

  if (appEnv === 'production') {
    const forbiddenSupabaseKeys = [
      'NEXT_PUBLIC_SUPABASE_URL',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      'SUPABASE_SERVICE_ROLE_KEY',
      'SUPABASE_URL',
    ].filter((key) => Boolean(env[key]?.trim()));

    if (forbiddenSupabaseKeys.length > 0) {
      throw new Error(
        `[Environment Isolation Error] Production contains forbidden Supabase variables: ${forbiddenSupabaseKeys.join(', ')}. Remove all Supabase credentials from AWS Amplify Production.`
      );
    }
    return { appEnv, backendProvider: 'aws', warnings };
  }

  if (appEnv === 'uat') {
    if (!env.NEXT_PUBLIC_SUPABASE_URL?.trim() || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()) {
      warnings.push(
        'UAT is missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY. Configure them in Vercel Project Settings.'
      );
    }
    const unexpectedAwsSecrets = ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN'].filter((key) =>
      Boolean(env[key]?.trim())
    );
    if (unexpectedAwsSecrets.length > 0) {
      throw new Error(
        `[Environment Isolation Error] UAT contains AWS production credentials: ${unexpectedAwsSecrets.join(', ')}. Keep AWS credentials isolated to Production.`
      );
    }
    return { appEnv, backendProvider: 'supabase', warnings };
  }

  return { appEnv, backendProvider: resolveBackendProvider(appEnv), warnings };
}

export function resolveAuthProvider(appEnv: AppEnvironment, _backendProvider: BackendProviderKind): AuthProviderKind {
  const explicit = (process.env.NEXT_PUBLIC_AUTH_PROVIDER ?? process.env.AUTH_PROVIDER ?? '').trim().toLowerCase();
  if (appEnv === 'production') {
    if (explicit === 'supabase' || explicit === 'local') {
      throw new Error(
        `[Environment Isolation Error] Production cannot use auth provider "${explicit}". Production must use "firebase" or "cognito".`
      );
    }
    if (explicit === 'cognito') return 'cognito';
    return 'firebase';
  }
  if (appEnv === 'uat') {
    if (explicit === 'cognito' || explicit === 'local') {
      throw new Error(
        `[Environment Isolation Error] UAT cannot use auth provider "${explicit}". UAT must use "firebase" or "supabase".`
      );
    }
    if (explicit === 'supabase') return 'supabase';
    return 'firebase';
  }
  if (explicit === 'firebase' || explicit === 'supabase' || explicit === 'cognito' || explicit === 'local') {
    return explicit;
  }
  return 'firebase';
}

export function isPostgresBackendMode(env?: NodeJS.ProcessEnv): boolean {
  // Use literal process.env.NEXT_PUBLIC_BACKEND_PROVIDER when no env object is passed
  // so Next.js/Turbopack statically inlines it into browser client bundles.
  const explicit = env
    ? (env.NEXT_PUBLIC_BACKEND_PROVIDER ?? env.BACKEND_PROVIDER ?? '')
    : (process.env.NEXT_PUBLIC_BACKEND_PROVIDER ?? process.env.BACKEND_PROVIDER ?? '');
  return explicit.trim().toLowerCase() === 'postgres';
}

export function getPublicEnvironment(): PublicEnvironmentConfig {
  const appEnv = resolveAppEnvironment();
  const backendProvider = resolveBackendProvider(appEnv);
  const authProvider = resolveAuthProvider(appEnv, backendProvider);
  const storageProvider = resolveStorageProvider(appEnv);
  const usePostgresApi =
    (process.env.NEXT_PUBLIC_BACKEND_PROVIDER ?? process.env.BACKEND_PROVIDER ?? '')
      .trim()
      .toLowerCase() === 'postgres';

  return {
    appEnv,
    backendProvider,
    authProvider,
    storageProvider,
    schoolId: process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi',
    usePostgresApi,
    // Strictly never populate Supabase keys in production builds.
    supabaseUrl: appEnv === 'production' ? undefined : process.env.NEXT_PUBLIC_SUPABASE_URL || undefined,
    supabaseAnonKey: appEnv === 'production' ? undefined : process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined,
    awsRegion: process.env.NEXT_PUBLIC_AWS_REGION || process.env.AWS_REGION || 'ap-south-1',
    awsAppSyncEndpoint: process.env.NEXT_PUBLIC_AWS_APPSYNC_ENDPOINT || undefined,
    awsUserPoolId: process.env.NEXT_PUBLIC_AWS_COGNITO_USER_POOL_ID || undefined,
    awsUserPoolClientId: process.env.NEXT_PUBLIC_AWS_COGNITO_CLIENT_ID || undefined,
  };
}
