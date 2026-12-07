import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '../../config/env';
import { IntegrationNotConfiguredError } from '../../utils/appError';

let serviceRoleClient: SupabaseClient | null = null;
let anonClient: SupabaseClient | null = null;

/**
 * Returns a backend-only Supabase admin client using the service role key.
 * NEVER expose SUPABASE_SERVICE_ROLE_KEY or this client to frontend code.
 */
export function getSupabaseAdminClient(): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new IntegrationNotConfiguredError('Supabase Admin');
  }

  if (!serviceRoleClient) {
    serviceRoleClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  return serviceRoleClient;
}

/**
 * Returns a backend Supabase client using the anon key for user-scoped RLS operations.
 */
export function getSupabaseAnonClient(): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    throw new IntegrationNotConfiguredError('Supabase Public Anon');
  }

  if (!anonClient) {
    anonClient = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  return anonClient;
}

export function getSupabaseConfigStatus(): {
  configured: boolean;
  storageBucket: string;
} {
  return {
    configured: Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.SUPABASE_SERVICE_ROLE_KEY),
    storageBucket: env.SUPABASE_STORAGE_BUCKET,
  };
}
