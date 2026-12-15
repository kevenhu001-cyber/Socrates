#!/usr/bin/env node
/*
 * scripts/gen-csp-hashes.mjs — generate the SPA Content-Security-Policy.
 *
 * The filename is historical: the legacy Vite document had stable inline
 * boot scripts whose sha256 hashes were generated here. The production
 * React Router document contains runtime-generated inline stream/module
 * scripts, so hash-only enforcement is not a meaningful repo-local artifact.
 * The policy currently allows inline scripts because sandboxed `srcdoc`
 * visualization documents inherit the embedding document CSP. Hashes and
 * 'unsafe-inline' must never be emitted together: CSP3 makes the browser
 * ignore 'unsafe-inline' when a hash is present.
 *
 * Usage:
 *   node scripts/gen-csp-hashes.mjs           # verify (default, CI mode)
 *   node scripts/gen-csp-hashes.mjs --suggest # show where generated files differ
 *   node scripts/gen-csp-hashes.mjs --fix     # regenerate drifted artifacts
 *   node scripts/gen-csp-hashes.mjs --update  # force regeneration
 *
 * Exit codes: 0 = in sync / written, 1 = drifted (CI failure).
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_NGINX = `${ROOT}ops/nginx/csp-spa.conf`;

const [mode, ...extraArgs] = process.argv.slice(2);
if (extraArgs.length || (mode && !['--suggest', '--fix', '--update'].includes(mode))) {
  console.error('Usage: node scripts/gen-csp-hashes.mjs [--suggest|--fix|--update]');
  process.exit(2);
}
const update = mode === '--update';

const SCRIPT_SRC_INLINE = "'unsafe-inline'";

const DIRECTIVES = {
  'default-src': ["'self'"],
  // https://www.geogebra.org: the GeoGebra applet host, loaded as both a
  // script and an iframe by the visualization renderer.
  // 'unsafe-eval' is an explicit opt-in for development and is added by
  // server/src/app.ts at runtime under ALLOW_DEV_EVAL=1 only.
  'script-src': [
    "'self'",
    SCRIPT_SRC_INLINE,
    'https://www.geogebra.org',
    // pdf.js decodes JBIG2/JPEG2000/ICC images through WebAssembly modules
    // served from /assets/pdfjs/wasm/.
    "'wasm-unsafe-eval'",
  ],
  // Inline styles are used by the application shell and third-party editors.
  'style-src': ["'self'", "'unsafe-inline'"],
  'font-src': ["'self'", 'data:'],
  // `https:` is deliberate: assistant replies routinely contain markdown
  // images pointing at arbitrary hosts, and image search returns third-party
  // thumbnail URLs. Images cannot execute; referrer leakage is bounded by
  // Referrer-Policy: strict-origin-when-cross-origin.
  'img-src': ["'self'", 'data:', 'https:', 'blob:'],
  // fetch / XHR / EventSource. SSE from /api/chat/stream is same-origin;
  // outbound LLM calls are server-side and never touch the browser.
  'connect-src': ["'self'", 'https://www.geogebra.org'],
  'worker-src': ["'self'", 'blob:'],
  'frame-src': ["'self'", 'https://www.geogebra.org'],
  'object-src': ["'none'"],
  'frame-ancestors': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
  'manifest-src': ["'self'"],
};

function renderNginx() {
  const policy = Object.entries(DIRECTIVES)
    .map(([name, sources]) => `${name} ${sources.join(' ')}`)
    .join('; ');

  return [
    '# GENERATED FILE — do not edit by hand.',
    '#',
    '# Source:    scripts/gen-csp-hashes.mjs',
    '# Refresh:   node scripts/gen-csp-hashes.mjs --update',
    '#',
    '# Content-Security-Policy for the SPA vhost (app.topodrive.top).',
    '#',
    '# Production serves the React Router bundle from /var/www/app.topodrive.top',
    '# via nginx, so the helmet CSP that server/src/app.ts sets never reaches',
    '# the SPA document. This snippet must be included inside every nginx',
    '# location block that serves HTML; nginx add_header directives do not',
    '# inherit into nested locations that declare their own add_header.',
    '#',
    '# frame-ancestors cannot be expressed by a <meta> CSP, which is one',
    '# reason this lives at the edge.',
    '',
    `add_header Content-Security-Policy "${policy}" always;`,
    '',
  ].join('\n');
}

const artifacts = [{ path: OUT_NGINX, label: 'ops/nginx/csp-spa.conf', body: renderNginx() }];

const drifted = artifacts.flatMap((artifact) => {
  const { path, body } = artifact;
  if (!existsSync(path)) return [{ ...artifact, ownText: null }];
  const ownText = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
  return ownText === body ? [] : [{ ...artifact, ownText }];
});

if (update || (mode === '--fix' && drifted.length)) {
  for (const { path, label, body } of update ? artifacts : drifted) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body, 'utf8');
    console.log(`[csp] regenerated ${label}`);
  }
  process.exit(0);
}

if (drifted.length > 0) {
  console.error(
    '[csp] DRIFT: generated CSP artifacts are stale:\n' +
      drifted
        .map(({ label, ownText }) => `        - ${label}${ownText === null ? ' (missing)' : ''}`)
        .join('\n') +
      '\n' +
      '      Fix with: node scripts/gen-csp-hashes.mjs --fix',
  );
  if (mode === '--suggest') {
    for (const { label, ownText, body } of drifted) {
      if (ownText === null) continue;
      console.error(`\n--- ${label} expected ---\n${body}`);
    }
  }
  process.exit(1);
}

console.log(`[csp] OK — ${artifacts.length} artifact(s) in sync.`);
