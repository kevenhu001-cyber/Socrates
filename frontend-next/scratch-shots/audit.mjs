// Visual audit runner: seeds consent + theme, visits key routes, screenshots.
// node scratch-shots/audit.mjs <outDir> [dark|light|both] [desktop|mobile|both]
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [out = 'scratch-shots/audit', scheme = 'both', size = 'both'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = 'http://127.0.0.1:5180';
const pages = [
  ['home', '/'],
  ['chat', '/chat/local-stub-derivative'],
  ['chat-rlc', '/chat/local-stub-rlc'],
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
    await context.addInitScript((scheme_) => {
      localStorage.setItem('socrates-cookie-consent', 'essential');
      localStorage.setItem('mantine-color-scheme-value', scheme_);
    }, s);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    for (const [name, path] of pages) {
      await page.goto(base + path, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(2500);
      const file = `${out}/${name}-${z}-${s}.png`;
      await page.screenshot({ path: file, fullPage: false });
      console.log(file);
    }
    if (errors.length) console.log('PAGE ERRORS', z, s, errors.slice(0, 5));
    await context.close();
  }
}
await browser.close();
