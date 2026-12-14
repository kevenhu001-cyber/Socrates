/**
 * Local-dev PostgreSQL: an embedded PGlite database (with pgvector) exposed
 * over the Postgres wire protocol, so `server/` can run with a real
 * DATABASE_URL without a Docker/Postgres install.
 *
 * Data persists in `server/.pglite-dev/` across restarts. Migrations from
 * `server/drizzle/` are applied at startup (idempotent via the drizzle
 * ledger). The process stays alive serving the socket until killed.
 *
 * Usage:
 *   node scripts/dev-pglite.mjs            # port from PGPORT or 55432
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:55432/postgres npm run dev
 */
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

const serverDir = fileURLToPath(new URL('../', import.meta.url));
const dataDir = fileURLToPath(new URL('../.pglite-dev', import.meta.url));
const port = Number.parseInt(process.env.PGPORT || '55432', 10);

const db = await PGlite.create({ dataDir, extensions: { vector } });
const socket = new PGLiteSocketServer({ db, host: '127.0.0.1', port, maxConnections: 20 });
await socket.start();

const connectionString = `postgresql://postgres@127.0.0.1:${port}/postgres`;
const pool = new pg.Pool({ connectionString, max: 1 });
try {
  await migrate(drizzle(pool), {
    migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)),
  });
  console.log('[dev-pglite] migrations applied');
} finally {
  await pool.end();
}

console.log(`[dev-pglite] ready on ${connectionString}`);
console.log(`[dev-pglite] data dir: ${dataDir}`);

process.on('SIGINT', async () => {
  await socket.stop();
  await db.close();
  process.exit(0);
});
