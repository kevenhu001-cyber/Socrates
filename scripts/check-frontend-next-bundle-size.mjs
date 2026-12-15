#!/usr/bin/env node
/*
 * Bundle ceiling for the production frontend-next build.
 *
 * The legacy SPA has its own gate in check-bundle-size.mjs. This guard is
 * separate because React Router emits a different production HTML shape and
 * frontend-next is the deployed application. It measures the static entry a
 * first-time visitor downloads (modulepreload/script/style references in the
 * prerendered HTML), plus the complete build inventory so a large font or a
 * supposedly lazy vendor cannot grow unnoticed.
 *
 * Run after `npm run build` in frontend-next:
 *   node scripts/check-frontend-next-bundle-size.mjs
 * Raise the explicit ceiling only in the same commit as intentional growth:
 *   node scripts/check-frontend-next-bundle-size.mjs --update
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'frontend-next', 'build', 'client');
const BASELINE = join(ROOT, 'scripts', 'frontend-next-bundle-size.baseline.json');
const UPDATE = process.argv.includes('--update');
const FONT_EXTENSIONS = new Set(['.woff', '.woff2', '.ttf', '.otf']);

function extension(name) {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index).toLowerCase() : '(none)';
}

function assetFile(reference) {
  const clean = reference.split(/[?#]/, 1)[0].replace(/^\/+/, '');
  if (!clean || clean.includes('..')) throw new Error(`Unsafe asset reference: ${reference}`);
  return join(DIST, clean);
}

function gzipFile(path) {
  return gzipSync(readFileSync(path)).length;
}

function collectReferences(html, ext) {
  const found = new Set();
  const pattern = new RegExp(`["'](/assets/[^"']+?\\.${ext})(?:[?#][^"']*)?["']`, 'g');
  for (const match of html.matchAll(pattern)) found.add(match[1]);
  return found;
}

function inventory(directory) {
  const result = {
    totalRawBytes: 0,
    jsRawBytes: 0,
    jsGzipBytes: 0,
    cssRawBytes: 0,
    cssGzipBytes: 0,
    fontRawBytes: 0,
    fileCount: 0,
    largestFileBytes: 0,
    largestFileName: '',
    byExtension: new Map(),
    largestFiles: [],
  };

  function visit(current) {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        visit(path);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = extension(entry.name);
      const bytes = statSync(path).size;
      result.fileCount += 1;
      result.totalRawBytes += bytes;
      result.byExtension.set(ext, (result.byExtension.get(ext) ?? 0) + bytes);
      result.largestFiles.push({ file: relative(DIST, path), bytes });
      if (bytes > result.largestFileBytes) {
        result.largestFileBytes = bytes;
        result.largestFileName = relative(DIST, path);
      }
      if (ext === '.js' || ext === '.mjs') {
        result.jsRawBytes += bytes;
        result.jsGzipBytes += gzipFile(path);
      } else if (ext === '.css') {
        result.cssRawBytes += bytes;
        result.cssGzipBytes += gzipFile(path);
      } else if (FONT_EXTENSIONS.has(ext)) {
        result.fontRawBytes += bytes;
      }
    }
  }

  visit(directory);
  result.largestFiles.sort((a, b) => b.bytes - a.bytes);
  return result;
}

function measure() {
  const htmlPath = join(DIST, 'index.html');
  if (!existsSync(htmlPath)) return null;
  const html = readFileSync(htmlPath, 'utf8');
  const scripts = [...collectReferences(html, 'js')];
  const styles = [...collectReferences(html, 'css')];
  if (!scripts.length || !styles.length) {
    throw new Error('frontend-next production HTML has no static JS/CSS asset references');
  }

  const staticChunks = scripts.map((reference) => {
    const path = assetFile(reference);
    if (!existsSync(path)) throw new Error(`Missing static entry asset: ${reference}`);
    return {
      file: reference.replace(/^\/+/, ''),
      rawBytes: statSync(path).size,
      gzipBytes: gzipFile(path),
    };
  });
  const staticStyles = styles.map((reference) => {
    const path = assetFile(reference);
    if (!existsSync(path)) throw new Error(`Missing linked stylesheet: ${reference}`);
    return {
      file: reference.replace(/^\/+/, ''),
      rawBytes: statSync(path).size,
      gzipBytes: gzipFile(path),
    };
  });
  const sum = (items, key) => items.reduce((total, item) => total + item[key], 0);
  const inventoryResult = inventory(DIST);
  const htmlGzipBytes = gzipSync(Buffer.from(html)).length;
  const staticJsGzipBytes = sum(staticChunks, 'gzipBytes');
  const linkedCssGzipBytes = sum(staticStyles, 'gzipBytes');

  return {
    measurement: {
      htmlGzipBytes,
      staticJsGzipBytes,
      linkedCssGzipBytes,
      staticTotalGzipBytes: htmlGzipBytes + staticJsGzipBytes + linkedCssGzipBytes,
      staticJsChunkCount: scripts.length,
      staticCssFileCount: styles.length,
      totalRawBytes: inventoryResult.totalRawBytes,
      jsRawBytes: inventoryResult.jsRawBytes,
      jsGzipBytes: inventoryResult.jsGzipBytes,
      cssRawBytes: inventoryResult.cssRawBytes,
      cssGzipBytes: inventoryResult.cssGzipBytes,
      fontRawBytes: inventoryResult.fontRawBytes,
      largestFileBytes: inventoryResult.largestFileBytes,
    },
    details: {
      staticChunks: staticChunks.sort((a, b) => b.gzipBytes - a.gzipBytes),
      staticStyles,
      inventory: inventoryResult,
    },
  };
}

const result = measure();
if (!result) {
  console.error(
    'frontend-next bundle size: build/client/index.html is missing — run npm run build first.',
  );
  process.exit(1);
}

const { measurement, details } = result;
console.log(
  'frontend-next static entry (gzip bytes):',
  JSON.stringify({
    htmlGzipBytes: measurement.htmlGzipBytes,
    staticJsGzipBytes: measurement.staticJsGzipBytes,
    linkedCssGzipBytes: measurement.linkedCssGzipBytes,
    staticTotalGzipBytes: measurement.staticTotalGzipBytes,
    staticJsChunks: measurement.staticJsChunkCount,
    staticCssFiles: measurement.staticCssFileCount,
  }),
);
console.log(
  'frontend-next dist inventory (bytes):',
  JSON.stringify({
    totalRawBytes: measurement.totalRawBytes,
    jsRawBytes: measurement.jsRawBytes,
    jsGzipBytes: measurement.jsGzipBytes,
    cssRawBytes: measurement.cssRawBytes,
    cssGzipBytes: measurement.cssGzipBytes,
    fontRawBytes: measurement.fontRawBytes,
    fileCount: details.inventory.fileCount,
    largestFile: [measurement.largestFileBytes, details.inventory.largestFileName],
    byExtension: Object.fromEntries([...details.inventory.byExtension].sort((a, b) => b[1] - a[1])),
  }),
);

const ceilings = [
  ['htmlGzipBytes', 'HTML gzip'],
  ['staticJsGzipBytes', 'static entry JS gzip'],
  ['linkedCssGzipBytes', 'linked CSS gzip'],
  ['staticTotalGzipBytes', 'static entry total gzip'],
  ['staticJsChunkCount', 'static entry JS chunk count'],
  ['staticCssFileCount', 'static entry CSS file count'],
  ['totalRawBytes', 'total dist bytes'],
  ['jsRawBytes', 'total JS bytes'],
  ['jsGzipBytes', 'total JS gzip'],
  ['cssRawBytes', 'total CSS bytes'],
  ['cssGzipBytes', 'total CSS gzip'],
  ['fontRawBytes', 'font bytes'],
  ['largestFileBytes', 'largest file'],
];

let budget = null;
try {
  budget = JSON.parse(readFileSync(BASELINE, 'utf8'));
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
}

function writeBudget(next) {
  writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`);
}

if (!budget) {
  writeBudget({
    ...measurement,
    note: 'Ceiling for the production frontend-next build. Raise with --update in the same commit as intentional growth.',
    generatedBy: 'check-frontend-next-bundle-size.mjs --update',
  });
  console.log(
    'frontend-next bundle size: no budget found — wrote scripts/frontend-next-bundle-size.baseline.json from the current build.',
  );
  process.exit(0);
}

const over = ceilings.filter(([key]) => measurement[key] > budget[key]);

if (UPDATE) {
  writeBudget({
    ...measurement,
    note: budget.note,
    generatedBy: 'check-frontend-next-bundle-size.mjs --update',
  });
  if (!over.length)
    console.log('frontend-next bundle size: budget unchanged (the current build fits).');
  else {
    console.log('frontend-next bundle size: budget raised for:');
    for (const [key, label] of over)
      console.log(`  ${key} (${label}): ${budget[key]} -> ${measurement[key]}`);
  }
  process.exit(0);
}

if (over.length) {
  console.error('frontend-next bundle size check FAILED — the build is over budget:');
  for (const [key, label] of over) {
    console.error(`  ${key} (${label}): ${measurement[key]} > budget ${budget[key]}`);
  }
  console.error('\nLargest static entry chunks (gzip bytes):');
  for (const chunk of details.staticChunks.slice(0, 12)) {
    console.error(`  ${chunk.gzipBytes}  ${chunk.file}`);
  }
  console.error('\nLargest files in dist (raw bytes):');
  for (const item of details.inventory.largestFiles.slice(0, 12)) {
    console.error(`  ${item.bytes}  ${item.file}`);
  }
  console.error(
    'Reduce the payload, or run `node scripts/check-frontend-next-bundle-size.mjs --update` in the same commit as intentional growth.',
  );
  process.exit(1);
}

console.log('frontend-next bundle size check passed.');
