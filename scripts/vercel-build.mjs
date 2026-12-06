import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const wasmDir = path.join(root, 'frontend/wasm');
// Vercel uses the supported TypeScript fallback without downloading a Rust
// toolchain. The native/server build can still generate and use real WASM.
if (!existsSync(path.join(wasmDir, 'socrates_wasm.js'))) {
  mkdirSync(wasmDir, { recursive: true });
  writeFileSync(
    path.join(wasmDir, 'socrates_wasm.js'),
    'export default async function init() { throw new Error("Optional Rust WASM is not installed"); }\n',
  );
  writeFileSync(
    path.join(wasmDir, 'socrates_wasm.d.ts'),
    `import type { LivePreview } from '../src/chat/liveOutput';
export default function init(input?: Uint8Array): Promise<unknown>;
export class LiveOutputBuffer { constructor(maxLines: number, maxBytes: number); push(chunk: string): void; preview(): LivePreview; }
export function phase_from_progress_js(progress_phase?: string): string;
export function is_terminal_phase(phase: string): boolean;
export function transition_run(current_phase: string, next_phase: string): string;
export function summarize_runs(runs: unknown): import('@socrates/core/toolRun').ToolRunSummary;
`,
  );
}
const env = { ...process.env, VITE_SOCRATES_RUNTIME: 'vercel' };
for (const part of ['server', 'frontend']) {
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
