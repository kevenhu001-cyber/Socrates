import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { readMigrationFiles } from 'drizzle-orm/migrator';

test('fresh Supabase bootstrap tracks migrations and denies browser database access', async () => {
  const script = fileURLToPath(
    new URL('../scripts/generate-supabase-bootstrap.mjs', import.meta.url),
  );
  const migrations = readMigrationFiles({
    migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)),
  });
  const sql = execFileSync(process.execPath, [script], { encoding: 'utf8' });
  const db = await PGlite.create({ extensions: { vector } });
  try {
    await db.exec(
      'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA extensions;',
    );
    await db.exec('BEGIN;\n' + sql + '\nCOMMIT;');
    const { rows } = await db.query(
      'SELECT hash, created_at::text FROM drizzle.__drizzle_migrations ORDER BY id',
    );
    assert.deepEqual(
      rows,
      migrations.map((m) => ({ hash: m.hash, created_at: String(m.folderMillis) })),
    );
    const rights = await db.query(
      `SELECT count(*)::int AS unprotected FROM pg_tables WHERE schemaname IN ('public', 'ops', 'drizzle') AND NOT rowsecurity`,
    );
    assert.equal(rights.rows[0].unprotected, 0);
    const permissions = await db.query(
      `SELECT has_table_privilege('anon', 'public.users', 'SELECT') AS users, has_table_privilege('authenticated', 'public.messages', 'SELECT') AS messages`,
    );
    assert.deepEqual(permissions.rows[0], { users: false, messages: false });
    await db.query("SELECT extensions.vector_dims('[1,2,3]'::extensions.vector)");
    await assert.rejects(
      db.exec('BEGIN;\n' + sql + '\nCOMMIT;'),
      /requires a fresh, empty application database/,
    );
    await db.exec('ROLLBACK;');
  } finally {
    await db.close();
  }
});
