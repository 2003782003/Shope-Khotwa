import { readFileSync } from 'node:fs';

/**
 * Supabase's PostgreSQL pooler presents a certificate chain rooted in its own
 * private CA, which is not part of Node's bundled trust store. Pin that public
 * root certificate instead of disabling verification (`rejectUnauthorized: false`).
 */
export type PgSslOption = false | { rejectUnauthorized: true; ca?: string };

const SUPABASE_ROOT_CA_URL = new URL('../db/certs/supabase-root-2021.pem', import.meta.url);

function isSupabaseHost(connectionString?: string): boolean {
  if (!connectionString) return false;
  try {
    const host = new URL(connectionString).hostname.toLowerCase();
    return host.endsWith('.supabase.com') || host.endsWith('.supabase.co');
  } catch {
    return false;
  }
}

export function pgSslOptions(connectionString: string | undefined, enabled: boolean): PgSslOption {
  if (!enabled) return false;
  if (!isSupabaseHost(connectionString)) return { rejectUnauthorized: true };
  return {
    rejectUnauthorized: true,
    ca: readFileSync(SUPABASE_ROOT_CA_URL, 'utf8'),
  };
}
