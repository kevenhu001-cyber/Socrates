// Vercel Node Function. Keep the long-running server entrypoint unchanged.
// The adapter never listens on a port, warms workers, or runs migrations.
import { cloudApiPath, cloudUnsupportedPath } from '../scripts/vercel-api-path.mjs';

process.env.SOCRATES_RUNTIME = 'vercel';
process.env.UPLOAD_DIR = '/tmp/socrates-uploads';
process.env.EXEC_SCRATCH_DIR = '/tmp/socrates-exec';
process.env.EXEC_PYODIDE_PACKAGE_CACHE_DIR = '/tmp/socrates-pyodide-packages';

// Keep diagnostics useful when a dependency fails to load, without ever
// writing error messages containing connection strings, tokens or user data.
function initializationDiagnostic(error, phase) {
  const code = /^[A-Z][A-Z0-9_]{1,63}$/.test(error?.code || '') ? error.code : 'UNKNOWN';
  const missing = /^Cannot find package '([@a-zA-Z0-9_./-]+)'/.exec(error?.message || '')?.[1];
  const frames = String(error?.stack || '')
    .split('\n')
    .slice(1, 6)
    .map(
      (line) =>
        line.match(
          /(?:server\/dist|server\/node_modules|node_modules|api)\/[A-Za-z0-9_@./-]+:\d+:\d+/,
        )?.[0],
    )
    .filter(Boolean);
  return { phase, code, missingPackage: missing, frames, node: process.version };
}

let runtimePromise;
function runtime() {
  if (!runtimePromise) {
    let phase = 'database-module';
    runtimePromise = (async () => {
      const { initDb } = await import('../server/dist/db/index.js');
      phase = 'application-module';
      const { default: app } = await import('../server/dist/app.js');
      phase = 'database-pool';
      initDb(process.env.DATABASE_URL);
      return app;
    })().catch((error) => {
      runtimePromise = undefined;
      // Do not log connection URLs, database passwords, or Clerk keys.
      console.error('[cloud] API initialization failed', initializationDiagnostic(error, phase));
      throw error;
    });
  }
  return runtimePromise;
}

export default async function handler(req, res) {
  const url = cloudApiPath(req.url);
  if (!url) return res.status(404).json({ code: 'NOT_FOUND', message: 'Unknown API route' });
  const unavailable = cloudUnsupportedPath(url, req.method);
  if (unavailable)
    return res.status(501).json({ code: 'CLOUD_FEATURE_UNAVAILABLE', message: unavailable });
  if (
    !process.env.DATABASE_URL ||
    !process.env.SESSION_SECRET ||
    process.env.CLERK_AUTH_ENABLED !== 'true' ||
    !process.env.CLERK_SECRET_KEY ||
    !process.env.CLERK_ISSUER ||
    !process.env.CLERK_ALLOWED_ORIGINS
  ) {
    return res
      .status(503)
      .json({ code: 'CLOUD_NOT_CONFIGURED', message: 'Cloud API is not configured' });
  }
  req.url = url;
  try {
    const app = await runtime();
    return app(req, res);
  } catch {
    if (!res.headersSent)
      return res.status(503).json({ code: 'CLOUD_UNAVAILABLE', message: 'Cloud API unavailable' });
    res.end();
  }
}
