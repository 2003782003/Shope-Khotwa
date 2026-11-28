import 'dotenv/config';
import { getSupabaseAdmin, getSupabaseAnon, supabaseEnv } from '../lib/supabase';

/**
 * Verifies the new Supabase API keys through PostgREST (not node-postgres).
 * Run with: npm run supabase:api-check
 *
 * Unlike `supabase:check` (direct SQL connection), this proves that the
 * publishable/secret keys and the JWKS URL are configured correctly.
 */
async function main(): Promise<void> {
  const env = supabaseEnv();
  console.log(`[supabase] url=${env.url}`);
  console.log(
    `[supabase] publishable=[${Object.keys(env.publishableKeys).join(', ')}] ` +
      `secret=[${Object.keys(env.secretKeys).join(', ')}] jwks=${env.jwks ? 'configured' : 'none'}`,
  );

  const admin = getSupabaseAdmin();
  const { count, error: adminError } = await admin
    .from('products')
    .select('sku', { count: 'exact', head: true });
  if (adminError) {
    if (adminError.code === '42P01') {
      throw new Error('جدول products غير موجود — شغّل database/schema.sql في SQL Editor أولاً.');
    }
    throw new Error(`admin client فشل: ${adminError.message} (${adminError.code ?? '-'})`);
  }
  console.log(`[supabase] admin client OK (${count ?? 0} products)`);

  const anon = getSupabaseAnon();
  const { error: anonError } = await anon.from('products').select('sku').limit(1);
  if (!anonError) {
    console.warn('[warn] anon client يستطيع قراءة products — شغّل database/supabase-setup.sql لإلغاء صلاحيات Data API.');
  } else {
    console.log(`[supabase] anon client محجوب كما هو متوقع (${anonError.code ?? 'permission_denied'})`);
  }

  console.log('\n[supabase] API keys READY.\n');
}

void main().catch((err: unknown) => {
  console.error('[supabase] api check failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
