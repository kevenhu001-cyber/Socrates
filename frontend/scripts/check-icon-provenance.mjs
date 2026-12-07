#!/usr/bin/env node
/**
 * check-icon-provenance — one glyph source for the SPA.
 *
 * Every UI glyph must come from the OpenAI Apps SDK UI registry in
 * `src/ui/icons` (vendored by `scripts/sync-apps-sdk-icons.mjs`), so surfaces
 * cannot drift back to a second icon set. Three fixed rules:
 *
 *  1. No second icon library: `lucide-react`, heroicons, react-icons, tabler,
 *     phosphor, radix icons, ant icons and friends are rejected outright.
 *  2. Inline `<svg>` is only allowed in the artefact producers listed below —
 *     vendor brand marks, charts and imperative renderers. Any other file that
 *     draws its own `<svg>` fails.
 *  3. Generated glyph tables may only be imported from `src/ui/icons`, so a
 *     feature module cannot hand-assemble a glyph outside the registry.
 *
 * Usage: node scripts/check-icon-provenance.mjs [--verbose]
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(FRONTEND, 'src');
const VERBOSE = process.argv.includes('--verbose');
if (process.argv.slice(2).some((arg) => arg !== '--verbose')) {
  console.error('Usage: node scripts/check-icon-provenance.mjs [--verbose]');
  process.exit(1);
}

/** Icon libraries that would reintroduce a parallel glyph set. */
const BANNED_ICON_LIBRARIES = [
  'lucide-react',
  '@heroicons/react',
  'react-icons',
  '@radix-ui/react-icons',
  '@tabler/icons-react',
  'phosphor-react',
  '@phosphor-icons/react',
  'feather-icons',
  'bootstrap-icons',
  '@ant-design/icons',
  '@iconify/react',
];

/** Files allowed to write `<svg>`: they produce artwork, not UI glyphs. */
const INLINE_SVG_PRODUCERS = [
  'src/connector-icons.ts',
  'src/render/',
  'src/react/intelligent-ui/openui/chart.tsx',
  'src/react/intelligent-ui/openui/svg.tsx',
  'src/react/intelligent-ui/openui/Simulation.tsx',
  'src/react/intelligent-ui/demonstration/',
  'src/react/icons/Icon.tsx',
  'src/react/icons/iconRegistry.tsx',
  'src/ui/icons/',
  'src/react/attachments/fileIcons.tsx',
  'src/react/providers/ProviderMark.tsx',
  'src/react/auth/AuthGate.tsx',
];

/** Modules that may read the generated glyph tables directly. */
const GLYPH_TABLE_READERS = ['src/ui/icons/'];

const errors = [];

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'vendor-files') continue;
      walk(path, out);
    } else if (/\.(?:ts|tsx|js|jsx|mjs)$/.test(entry.name)) out.push(path);
  }
  return out;
}

const files = walk(SRC).map((path) => relative(FRONTEND, path).split('\\').join('/'));
const allowed = (path, list) => list.some((prefix) => path.startsWith(prefix));

for (const path of files) {
  const text = readFileSync(join(FRONTEND, path), 'utf8');
  const lines = text.split('\n');

  lines.forEach((line, index) => {
    for (const library of BANNED_ICON_LIBRARIES) {
      if (line.includes(`'${library}`) || line.includes(`"${library}`)) {
        errors.push(
          `${path}:${index + 1} imports a parallel icon library (${library}); use <Icon name> from src/ui/icons`,
        );
      }
    }
    if (
      line.includes('generated') &&
      /openaiGlyphs\.generated|extensionGlyphs\.generated/.test(line)
    ) {
      if (!allowed(path, GLYPH_TABLE_READERS)) {
        errors.push(`${path}:${index + 1} reads a generated glyph table outside src/ui/icons`);
      }
    }
    if (/<svg[\s>]/.test(line) && !allowed(path, INLINE_SVG_PRODUCERS)) {
      errors.push(
        `${path}:${index + 1} draws an inline <svg> outside the allowed artwork producers; use <Icon name>`,
      );
    }
  });
}

/** The brand-mark exception list is pinned to WeChat. */
const registry = readFileSync(join(SRC, 'react/icons/iconRegistry.tsx'), 'utf8');
const brandBlock = registry.slice(registry.indexOf('const BRAND_MARKS = {'));
const brandMarks = [
  ...brandBlock.slice(0, brandBlock.indexOf('} satisfies Record')).matchAll(/^ {2}(\w+): \[/gm),
];
if (brandMarks.length !== 1 || brandMarks[0][1] !== 'wechat') {
  errors.push(
    `src/react/icons/iconRegistry.tsx BRAND_MARKS must stay exactly {wechat}; found [${brandMarks.map((m) => m[1]).join(', ')}]`,
  );
}

if (VERBOSE) {
  console.log(`scanned ${files.length} modules`);
  console.log(`inline-svg producers: ${INLINE_SVG_PRODUCERS.join(', ')}`);
}

if (errors.length) {
  for (const error of errors) console.error(error);
  console.error(`\n${errors.length} icon provenance violation(s)`);
  process.exit(1);
}
