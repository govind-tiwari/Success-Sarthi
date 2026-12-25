import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { resolveAppEnvironment } from '@/lib/config/environment';

/**
 * Server-only Supabase admin client using SUPABASE_SERVICE_ROLE_KEY.
 * Strictly guarded by `server-only` and blocked in Production.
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
  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
