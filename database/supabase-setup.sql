-- ============================================================================
-- KHOTWA — Supabase hardening (run AFTER database/schema.sql)
-- ============================================================================
-- Supabase exposes the `public` schema through PostgREST/GraphQL using the
-- built-in `anon` and `authenticated` roles, with broad default grants.
-- This application does NOT use PostgREST or Supabase Auth: every request goes
-- through the Express API which connects as `khotwa_app` and sets its own RLS
-- context (app.system / app.user_role / app.phone / app.invoice) per transaction.
--
-- Therefore the default Data API grants must be removed, otherwise anyone with
-- the public anon key could read/write catalog tables directly (tables without
-- RLS policies in schema.sql), bypassing the API and its validations entirely.
--
-- Run this in the Supabase SQL Editor as the `postgres` role.
-- It is safe to re-run; it is a no-op on a plain PostgreSQL install without
-- the Supabase-provided anon/authenticated roles.
-- ============================================================================

DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM %I', role_name);
      EXECUTE format('REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM %I', role_name);
      EXECUTE format('REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public FROM %I', role_name);

      -- Also remove the defaults Supabase installs for future tables/functions.
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', role_name);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', role_name);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', role_name);
    END IF;
  END LOOP;
END $$;

-- Make sure the least-privilege application role keeps exactly what it needs.
-- (schema.sql already grants this; re-asserting keeps the two files in sync.)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'khotwa_app') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA public TO khotwa_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO khotwa_app';
    EXECUTE 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO khotwa_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO khotwa_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO khotwa_app';
  END IF;
END $$;

-- Verify: only the API role should be listed here for application tables.
--   SELECT grantee, privilege_type, table_name
--     FROM information_schema.role_table_grants
--    WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated');
--
-- Notes:
--   * Use khotwa_app in DATABASE_URL, not postgres (postgres has BYPASSRLS).
--   * Supabase Studio keeps working: it uses its own privileged role.
--   * To expose a public catalog endpoint later, keep using GET /api/catalog
--     instead of granting anon direct table access.
