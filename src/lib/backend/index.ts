'use client';

import { getPublicEnvironment } from '@/lib/config/environment';
import { AwsBackendAdapter } from './providers/aws/adapter';
import { LocalPreviewAdapter } from './providers/local/adapter';
import { SupabaseBackendAdapter } from './providers/supabase/adapter';
import type { BackendAdapter } from './types';

let cachedAdapter: BackendAdapter | null = null;

/**
 * Returns the single backend adapter for the active environment:
 * - uat         -> SupabaseBackendAdapter (NEVER AWS)
 * - production  -> AwsBackendAdapter      (NEVER Supabase)
 * - development -> configured adapter or LocalPreviewAdapter
 */
export function getBackendAdapter(): BackendAdapter {
  if (cachedAdapter) return cachedAdapter;

  const { appEnv, backendProvider, usePostgresApi } = getPublicEnvironment();

  if (appEnv === 'production') {
    // When running AWS PostgreSQL mode (NEXT_PUBLIC_BACKEND_PROVIDER=postgres), route through the
    // Firebase-authenticated server API adapter (/api/uat/erp backed by pgClient / Amplify Postgres)
    // instead of the legacy AppSync/DynamoDB AwsBackendAdapter.
    cachedAdapter = usePostgresApi ? new SupabaseBackendAdapter() : new AwsBackendAdapter();
    return cachedAdapter;
  }

  if (appEnv === 'uat') {
    cachedAdapter = new SupabaseBackendAdapter();
    return cachedAdapter;
  }

  if (backendProvider === 'supabase') {
    cachedAdapter = new SupabaseBackendAdapter();
  } else if (backendProvider === 'aws') {
    cachedAdapter = new AwsBackendAdapter();
  } else {
    cachedAdapter = new LocalPreviewAdapter();
  }
  return cachedAdapter;
}

export type { AppUser, AuditLogInput, BackendAdapter, SaveAdmissionResult } from './types';
