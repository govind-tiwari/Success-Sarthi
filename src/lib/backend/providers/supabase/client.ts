'use client';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getPublicEnvironment } from '@/lib/config/environment';

let browserClient: SupabaseClient | null = null;

/**
 * Browser-safe Supabase client for UAT and local development ONLY.
 * Never initialized in Production (AWS Amplify uses AWS backend services).
 */
export function getSupabaseBrowserClient(): SupabaseClient {
  const env = getPublicEnvironment();
  if (env.appEnv === 'production') {
    throw new Error(
      '[Environment Isolation Error] Supabase browser client is forbidden in Production. Use AWS backend services.'
    );
  }
  if (!env.supabaseUrl || !env.supabaseAnonKey) {
    throw new Error(
      'Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY for Supabase UAT client.'
    );
  }
  if (!browserClient) {
    browserClient = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return browserClient;
}
