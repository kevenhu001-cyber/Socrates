import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto('http://127.0.0.1:5180/sign-in', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('canvas[class*="sceneCanvas"]', { timeout: 30000 });
await page.waitForTimeout(2500);
await page.screenshot({ path: 'shot-signin.png' });
await browser.close();
console.log('done');
