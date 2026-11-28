import {
  createAdminClient,
  createContextClient,
  resolveEnv,
} from '@supabase/server/core';

/**
 * Server-only Supabase clients built with @supabase/server core primitives.
 *
 * - Admin client uses the new `sb_secret_...` key and bypasses RLS. It must
 *   never be sent to the browser or used from a public request handler.
 * - Context client uses the publishable key and is RLS-scoped (anonymous when
 *   no user token is supplied).
 *
 * Keys are resolved from SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY /
 * SUPABASE_SECRET_KEY / SUPABASE_JWKS_URL in process.env (see .env.example).
 */
type AdminClient = ReturnType<typeof createAdminClient>;
type ContextClient = ReturnType<typeof createContextClient>;

let adminClient: AdminClient | null = null;
let anonClient: ContextClient | null = null;

export function supabaseEnv() {
  const { data, error } = resolveEnv();
  if (error) throw error;
  return data;
}

export function getSupabaseAdmin(): AdminClient {
  adminClient ??= createAdminClient();
  return adminClient;
}

export function getSupabaseAnon(): ContextClient {
  anonClient ??= createContextClient();
  return anonClient;
}
