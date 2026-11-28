import { isSupabaseDatabaseUrl, type AppConfig } from '../config';
import { pgSslOptions } from '../lib/pg-ssl';
import { MemoryRepo } from './memory';
import { PostgresRepo } from './postgres';
import type { Repo } from './types';

export async function createRepo(config: AppConfig): Promise<Repo> {
  if (config.databaseUrl) {
    if (isSupabaseDatabaseUrl(config.databaseUrl)) {
      try {
        // Pooler usernames are `<role>.<project-ref>`; direct ones are `<role>`.
        const user = decodeURIComponent(new URL(config.databaseUrl).username).split('.')[0]?.toLowerCase();
        if (['postgres', 'supabase_admin', 'service_role'].includes(user ?? '')) {
          console.warn('[db] WARNING: Supabase connection uses a privileged role; RLS is bypassed. Use khotwa_app in DATABASE_URL.');
        }
      } catch {
        // A malformed URL is reported by pg itself during init().
      }
    }
    const repo = new PostgresRepo({
      connectionString: config.databaseUrl,
      ssl: pgSslOptions(config.databaseUrl, config.dbSsl),
      max: config.dbPoolMax,
    });
    await repo.init();
    return repo;
  }
  if (config.isProd && !config.allowMemoryDb) {
    throw new Error('No DATABASE_URL configured. Refusing to start without a database in production.');
  }
  return new MemoryRepo({ isProd: config.isProd });
}
