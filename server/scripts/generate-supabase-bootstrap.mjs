// Generate a fresh Supabase bootstrap from the authoritative Drizzle journal.
// This script never connects to a database and never reads credentials.
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { fileURLToPath } from 'node:url';

const migrations = readMigrationFiles({
  migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)),
});
const sql = [
  // Refuse to touch any existing Socrates deployment. Supabase's managed
  // auth, storage, realtime and vault schemas are intentionally untouched.
  `DO $$ BEGIN
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema IN ('public', 'drizzle', 'ops')
    ) THEN
      RAISE EXCEPTION 'Socrates bootstrap requires a fresh, empty application database';
    END IF;
  END $$;
  SET LOCAL search_path = public, extensions;
  CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
  CREATE SCHEMA IF NOT EXISTS drizzle;
  CREATE TABLE drizzle.__drizzle_migrations (
    id serial PRIMARY KEY, hash text NOT NULL, created_at bigint
  );
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role, PUBLIC;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role, PUBLIC;`,
  ...migrations.flatMap((migration) => [
    ...migration.sql,
    `INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('${migration.hash}', ${migration.folderMillis});`,
  ]),
  // Socrates uses trusted server-side PostgreSQL connections, not PostgREST.
  // No browser role gets any public application table or sequence privileges.
  `REVOKE ALL ON ALL TABLES IN SCHEMA public, drizzle, ops FROM anon, authenticated, service_role, PUBLIC;
  REVOKE ALL ON ALL SEQUENCES IN SCHEMA public, drizzle, ops FROM anon, authenticated, service_role, PUBLIC;
  REVOKE USAGE ON SCHEMA drizzle, ops FROM anon, authenticated, service_role, PUBLIC;
  DO $$ DECLARE t record; BEGIN
    FOR t IN SELECT schemaname, tablename FROM pg_tables
      WHERE schemaname IN ('public', 'drizzle', 'ops')
    LOOP
      EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', t.schemaname, t.tablename);
    END LOOP;
  END $$;`,
];
process.stdout.write(sql.join('\n') + '\n');
