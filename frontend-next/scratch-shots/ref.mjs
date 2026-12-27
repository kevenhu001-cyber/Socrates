// Reference screenshots of the decompiled ChatGPT frontend at :4173.
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [out = 'scratch-shots/ref-chatgpt'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = 'http://127.0.0.1:4173';
const pages = [['home', '/']];
const sizes = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } };

const browser = await chromium.launch();
for (const s of ['dark', 'light']) {
  for (const z of Object.keys(sizes)) {
    const context = await browser.newContext({
      viewport: sizes[z],
      colorScheme: s,
      deviceScaleFactor: z === 'mobile' ? 2 : 1,
      isMobile: z === 'mobile',
      hasTouch: z === 'mobile',
    });
    const page = await context.newPage();
    for (const [name, path] of pages) {
      await page.goto(base + path, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(3500);
      const file = `${out}/${name}-${z}-${s}.png`;
      await page.screenshot({ path: file });
      console.log(file);
    }
    await context.close();
  }
}
await browser.close();
