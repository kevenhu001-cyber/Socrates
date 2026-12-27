// Local-only visual probe: loads key routes against the dev stub and saves
// screenshots. Usage: node scratch-shots/shoot.mjs <outDir> [dark|light|both] [desktop|mobile|both]
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [out = 'scratch-shots/refactor', scheme = 'both', size = 'both'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = 'http://127.0.0.1:5180';
const pages = [
  ['home', '/'],
  ['chat', '/chat/demo-session'],
  ['library', '/library'],
  ['projects', '/projects'],
  ['learning', '/learning'],
  ['plugins', '/plugins'],
  ['settings', '/settings/account'],
  ['settings-general', '/settings/general'],
  ['tasks', '/scheduled'],
  ['more', '/more'],
  ['sign-in', '/sign-in'],
];
const sizes = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } };

const browser = await chromium.launch();
for (const s of scheme === 'both' ? ['dark', 'light'] : [scheme]) {
  for (const z of size === 'both' ? Object.keys(sizes) : [size]) {
    const context = await browser.newContext({
      viewport: sizes[z],
      colorScheme: s,
      deviceScaleFactor: z === 'mobile' ? 2 : 1,
      isMobile: z === 'mobile',
      hasTouch: z === 'mobile',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    for (const [name, path] of pages) {
      await page.goto(base + path, { waitUntil: 'networkidle' });
      await page.waitForTimeout(700);
      const file = `${out}/${name}-${z}-${s}.png`;
      await page.screenshot({ path: file, fullPage: false });
      console.log(file);
    }
    if (errors.length) console.log('PAGE ERRORS', z, s, errors.slice(0, 5));
    await context.close();
  }
}
await browser.close();
