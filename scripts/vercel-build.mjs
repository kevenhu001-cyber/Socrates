import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const env = { ...process.env, VITE_SOCRATES_RUNTIME: 'vercel' };
for (const part of ['server', 'frontend-next']) {
  execFileSync('npm', ['run', 'build', '--prefix', part], { cwd: root, env, stdio: 'inherit' });
}

// Catch runtime-only module/Node incompatibilities before producing a deployment.
// No connection is opened; dummy configuration prevents real secret or SQL access.
execFileSync(
  process.execPath,
  [
    '--input-type=module',
    '-e',
    `
  const { initDb } = await import('./server/dist/db/index.js');
  await import('./server/dist/app.js');
  initDb(process.env.DATABASE_URL);
  console.log('[cloud] compiled API startup smoke passed');
  process.exit(0);
`,
  ],
  {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...env,
      SOCRATES_RUNTIME: 'vercel',
      NODE_ENV: 'production',
      SESSION_SECRET: 'build-smoke-test-not-a-production-secret',
      DATABASE_URL: 'postgresql://local:local@127.0.0.1:5432/local',
      CLERK_SECRET_KEY: 'sk_live_build_smoke_test',
      UPLOAD_DIR: '/tmp/socrates-uploads',
      EXEC_SCRATCH_DIR: '/tmp/socrates-exec',
      EXEC_PYODIDE_PACKAGE_CACHE_DIR: '/tmp/socrates-pyodide-packages',
    },
  },
);
// The build is complete; only production dependencies belong in the Function.
execFileSync(
  'npm',
  ['prune', '--prefix', 'server', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'],
  { cwd: root, env, stdio: 'inherit' },
);
