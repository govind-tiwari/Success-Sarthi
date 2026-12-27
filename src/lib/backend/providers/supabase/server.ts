import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { resolveAppEnvironment } from '@/lib/config/environment';

let cachedAdminClient: SupabaseClient | null = null;
let cachedAdminKey = '';

/**
 * Server-only Supabase admin client using SUPABASE_SERVICE_ROLE_KEY.
 * Strictly guarded by `server-only` and blocked in Production.
 * Reuses a singleton instance per runtime process to avoid per-request client allocation.
 */
export function getSupabaseServerAdminClient(): SupabaseClient {
  const appEnv = resolveAppEnvironment();
  if (appEnv === 'production') {
    throw new Error(
      '[Environment Isolation Error] Supabase server client is forbidden in Production. Use AWS backend services.'
    );
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error(
      'Missing NEXT_PUBLIC_SUPABASE_URL/SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY on server for UAT.'
    );
  }
  const cacheKey = `${url}::${serviceRoleKey}`;
  if (cachedAdminClient && cachedAdminKey === cacheKey) {
    return cachedAdminClient;
  }
  cachedAdminClient = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  cachedAdminKey = cacheKey;
  return cachedAdminClient;
}

