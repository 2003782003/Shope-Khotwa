import 'dotenv/config';
import { Pool } from 'pg';
import { pgSslOptions } from '../lib/pg-ssl';

/**
 * Verifies that a Supabase (or any PostgreSQL) database is ready for KHOTWA:
 * connection/TLS, schema objects, RLS, the khotwa_app role and RLS context.
 *
 * Run with: npm run supabase:check
 */

const REQUIRED_OBJECTS = [
  'users', 'sessions', 'customers', 'orders', 'order_status_history', 'payments',
  'email_login_challenges', 'password_reset_tokens', 'rate_limits', 'audit_log',
  'products', 'wilayas', 'delivery_companies', 'invoice_seq', 'v_daily_sales',
];

const RLS_TABLES = [
  'users', 'sessions', 'customers', 'orders', 'order_status_history', 'payments',
  'email_login_challenges', 'password_reset_tokens', 'rate_limits', 'audit_log',
  'products',
];

interface InfoRow {
  user: string;
  database: string;
  host: string;
  ssl: boolean | null;
  bypassrls: boolean | null;
}

/** TLS is terminated at the pooler, so pg_stat_ssl cannot see it. */
function clientTlsCn(client: unknown): string | null {
  const stream = (client as { connection?: { stream?: { getPeerCertificate?: () => { subject?: { CN?: string } } } } })
    .connection?.stream;
  try {
    return stream?.getPeerCertificate?.()?.subject?.CN ?? null;
  } catch {
    return null;
  }
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL غير محدد. انسخ .env.example إلى .env وأدخل connection string من Supabase.');
  }

  const rawSsl = process.env.DB_SSL;
  const ssl = rawSsl === undefined
    ? process.env.NODE_ENV === 'production' || /(^|\.)supabase\.(com|co)$/.test(hostnameOf(connectionString))
    : ['1', 'true', 'yes', 'on'].includes(rawSsl.toLowerCase());

  console.log(`\n[db] connecting to ${hostnameOf(connectionString) || '<invalid host>'} (SSL: ${ssl ? 'on' : 'off'})`);

  const pool = new Pool({
    connectionString,
    ssl: pgSslOptions(connectionString, ssl),
    max: 1,
    connectionTimeoutMillis: 15_000,
  });
  const client = await pool.connect();
  const host = hostnameOf(connectionString);
  const isPooler = host.includes('.pooler.supabase.');
  const clientCertCn = clientTlsCn(client);

  const problems: string[] = [];
  const warnings: string[] = [];
  try {
    const { rows } = await client.query<InfoRow>(
      `SELECT current_user AS user, current_database() AS database,
              COALESCE(host(inet_server_addr()), 'local') AS host,
              (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS ssl,
              (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypassrls`,
    );
    const info = rows[0];
    if (!info) throw new Error('تعذّر قراءة معلومات الاتصال.');

    console.log(`[db] user=${info.user} database=${info.database} host=${info.host}`);

    if (isPooler) {
      // pg_stat_ssl describes the pooler→Postgres hop, which may be plaintext.
      // The client→pooler hop is the one we control and must verify.
      if (!clientCertCn) problems.push('اتصال العميل بالـ pooler غير مشفّر — اضبط DB_SSL=true.');
      else console.log(`[db] TLS client→pooler: OK (CN=${clientCertCn})`);
    } else if (info.ssl === false) {
      problems.push('الاتصال غير مشفّر — Supabase يطلب SSL. اضبط DB_SSL=true.');
    } else if (info.ssl === null) {
      warnings.push('تعذّر التحقق من حالة SSL (صلاحيات pg_stat_ssl).');
    }

    const { rows: missingRows } = await client.query<{ missing: string[] | null }>(
      `SELECT array_agg(t.name) AS missing
         FROM unnest($1::text[]) AS t(name)
        WHERE to_regclass('public.' || t.name) IS NULL`,
      [REQUIRED_OBJECTS],
    );
    const missing = missingRows[0]?.missing ?? [];
    if (missing.length > 0) {
      problems.push(`عناصر ناقصة: ${missing.join(', ')} — شغّل database/schema.sql في SQL Editor.`);
    } else {
      console.log('[db] schema objects: OK');
    }

    const { rows: roleRows } = await client.query<{ exists: boolean; canLogin: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'khotwa_app') AS "exists",
              COALESCE((SELECT rolcanlogin FROM pg_roles WHERE rolname = 'khotwa_app'), FALSE) AS "canLogin"`,
    );
    const role = roleRows[0];
    if (!role?.exists) {
      problems.push('دور khotwa_app غير موجود — شغّل database/schema.sql.');
    } else if (!role.canLogin) {
      warnings.push('دور khotwa_app غير مهيّأ للدخول بعد: ALTER ROLE khotwa_app WITH LOGIN PASSWORD ...');
    } else {
      console.log('[db] khotwa_app role: OK');
    }

    const { rows: rlsRows } = await client.query<{ relname: string; enabled: boolean }>(
      `SELECT relname, relrowsecurity AS enabled
         FROM pg_class
        WHERE relnamespace = 'public'::regnamespace
          AND relkind = 'r'
          AND relname = ANY($1::text[])`,
      [RLS_TABLES],
    );
    const rlsDisabled = RLS_TABLES.filter((name) => !rlsRows.some((r) => r.relname === name && r.enabled));
    if (rlsDisabled.length > 0) {
      problems.push(`RLS غير مفعّل على: ${rlsDisabled.join(', ')} — أعد تشغيل database/schema.sql.`);
    } else {
      console.log('[db] row level security: OK');
    }

    const { rows: grantRows } = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM information_schema.role_table_grants
        WHERE table_schema = 'public'
          AND grantee IN ('anon', 'authenticated')`,
    );
    const grantCount = Number(grantRows[0]?.count ?? 0);
    if (grantCount > 0) {
      warnings.push(`واجهة Supabase العامة لا تزال تملك ${grantCount} صلاحية/ات على الجداول — شغّل database/supabase-setup.sql.`);
    } else {
      console.log('[db] public Data API grants: OK (revoked)');
    }

    if (info.bypassrls === true) {
      warnings.push('الاتصال الحالي مستخدم مالك/مميز (BYPASSRLS). استخدم khotwa_app في DATABASE_URL للتطبيق؛ postgres للـ migrations فقط.');
    }

    if (missing.length === 0) {
      await client.query('BEGIN');
      try {
        await client.query(
          `SELECT set_config('app.system', $1, true), set_config('app.user_role', $2, true)`,
          ['on', 'system'],
        );
        const { rows: productRows } = await client.query<{ count: string }>(
          'SELECT count(*)::text AS count FROM public.products',
        );
        console.log(`[db] RLS context query: OK (${productRows[0]?.count ?? '0'} products)`);
      } finally {
        await client.query('ROLLBACK').catch(() => undefined);
      }
    }
  } finally {
    client.release();
    await pool.end();
  }

  for (const warning of warnings) console.log(`[warn] ${warning}`);
  for (const problem of problems) console.log(`[error] ${problem}`);

  if (problems.length > 0) {
    console.log(`\n[db] FAILED — ${problems.length} problem(s).\n`);
    process.exitCode = 1;
  } else {
    console.log('\n[db] READY — قاعدة البيانات جاهزة لتشغيل التطبيق.\n');
  }
}

void main().catch((err: unknown) => {
  console.error('[db] check failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
