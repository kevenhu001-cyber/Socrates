import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mockAuthedApp, waitForAppShell } from 'file:///home/ubuntu/User/Socrates/frontend/e2e/_mock-api.mjs';
import { gotoAndSettle } from 'file:///home/ubuntu/User/Socrates/frontend/e2e/_lib.mjs';

const port = 4199;
const server = spawn('node', ['e2e/dist-server.mjs'], {
  cwd: '/home/ubuntu/User/Socrates/frontend',
  env: { ...process.env, SMOKE_PORT: String(port) },
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch();
const context = await browser.newContext({ baseURL: `http://127.0.0.1:${port}`, viewport: { width: 390, height: 844 } });
const page = await context.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await mockAuthedApp(page, { lang: 'zh', apiKeys: { providers: [{ id: 'p1', label: 'First model', model: 'first-v1', url: 'https://api.deepseek.com', hasKey: true, isActive: true, capabilities: { isReasoning: true, supportsInstant: true } }] } });
await gotoAndSettle(page, '/');
await waitForAppShell(page);
await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
await page.waitForTimeout(500);
const back = page.locator('#settingsMobileBack');
if (await back.isVisible()) await back.click();
await page.waitForTimeout(400);
const info = await page.evaluate(() => {
  const rect = (el) => el ? ({ tag: el.tagName, cls: el.className, text: (el.textContent||'').slice(0,30), rect: el.getBoundingClientRect().toJSON(), parent: el.parentElement?.className }) : null;
  const sections = [...document.querySelectorAll('.settings-index-section')].map(rect);
  const dataRow = [...document.querySelectorAll('.settings-nav [data-section]')].map(rect);
  const list = document.querySelector('.settings-category-list');
  const navCats = document.querySelector('.settings-nav-categories');
  const appearance = document.querySelector('.settings-index-appearance');
  const theme = document.querySelector('.settings-theme-options');
  const title = document.querySelector('.account-page-title h1');
  const seg = theme ? getComputedStyle(theme) : null;
  const items = theme ? [...theme.querySelectorAll('[data-slot="toggle-group-item"]')].map((el) => ({
    text: el.textContent,
    state: el.getAttribute('data-state'),
    color: getComputedStyle(el).color,
    bg: getComputedStyle(el).backgroundColor,
    rect: el.getBoundingClientRect().toJSON(),
  })) : [];
  return {
    sections, dataRow,
    appearanceRect: appearance?.getBoundingClientRect().toJSON(),
    appearanceStyle: appearance ? { position: getComputedStyle(appearance).position, margin: getComputedStyle(appearance).margin, transform: getComputedStyle(appearance).transform, order: getComputedStyle(appearance).order, display: getComputedStyle(appearance).display } : null,
    order: list ? [...list.children].map((el) => `${el.tagName}.${el.className}`) : [],
    navCatsOrder: navCats ? [...navCats.children].map((el) => `${el.tagName}.${el.className}`) : [],
    appearanceParent: appearance?.parentElement?.className,
    appearanceHTML: appearance?.outerHTML.slice(0, 1200),
    themeRect: theme?.getBoundingClientRect().toJSON(),
    segVars: seg ? {
      size: seg.getPropertyValue('--segmented-control-size'),
      track: seg.getPropertyValue('--segmented-control-background'),
      thumb: seg.getPropertyValue('--segmented-control-thumb-background'),
      color: seg.color,
      fontSize: seg.fontSize,
      height: seg.height,
    } : null,
    items,
    title: title ? { text: title.textContent, rect: title.getBoundingClientRect().toJSON(), color: getComputedStyle(title).color, display: getComputedStyle(title).display } : null,
    headerHTML: document.querySelector('.account-page-header')?.outerHTML.slice(0, 800),
  };
});
console.log(JSON.stringify(info, null, 2));
await page.screenshot({ path: '/tmp/settings-probe.png' });
await browser.close();
server.kill();
