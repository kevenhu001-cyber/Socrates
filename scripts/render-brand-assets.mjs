import { copyFile, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwrightEntry = pathToFileURL(
  path.join(root, 'frontend-next/node_modules/@playwright/test/index.mjs'),
).href;
const { chromium } = await import(playwrightEntry);

const source = path.join(root, 'assets/brand/socrates-icon-black-rounded.svg');
const logoTargets = [
  'frontend-next/public/logo.png',
  'frontend-next/public/logo-256.png',
  'frontend-next/public/favicon.png',
  'site/logo.png',
  'site/favicon.png',
  'assets/buildResources/icon.png',
];
const trayTargets = ['frontend-next/public/logo-tray.png', 'site/zh/favicon.png'];

async function rasterize(browser, size, output) {
  const svg = await readFile(source, 'utf8');
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<!doctype html><html><head><style>
    html, body { margin: 0; width: ${size}px; height: ${size}px; background: transparent; }
    svg { display: block; width: ${size}px; height: ${size}px; }
  </style></head><body>${svg}</body></html>`);
  await page.locator('svg').screenshot({ path: output, omitBackground: true });
  await page.close();
}

const browser = await chromium.launch();
try {
  const primary = path.join(root, logoTargets[0]);
  const tray = path.join(root, trayTargets[0]);
  await rasterize(browser, 256, primary);
  await rasterize(browser, 64, tray);
  for (const target of logoTargets.slice(1)) await copyFile(primary, path.join(root, target));
  for (const target of trayTargets.slice(1)) await copyFile(tray, path.join(root, target));
  const primarySize = (await stat(primary)).size;
  const traySize = (await stat(tray)).size;
  console.log(`logo.png ${primarySize} bytes; logo-tray.png ${traySize} bytes`);
  for (const target of [...logoTargets, ...trayTargets]) console.log(target);
} finally {
  await browser.close();
}
