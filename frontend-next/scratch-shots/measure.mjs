// Measure computed styles of the reference ChatGPT frontend.
import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
const page = await context.newPage();
await page.goto('http://127.0.0.1:4173/c/local-demo-conversation', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(4000);

const probe = await page.evaluate(() => {
  const out = {};
  const cs = (el, props) => {
    if (!el) return null;
    const s = getComputedStyle(el);
    const o = {};
    for (const p of props) o[p] = s[p];
    return o;
  };
  out.body = cs(document.body, ['backgroundColor', 'color', 'fontFamily', 'fontSize']);
  const sidebar = document.querySelector('nav, [class*=sidebar]');
  out.sidebar = cs(sidebar, ['backgroundColor', 'width']);
  const userMsg = document.querySelector('[data-message-author-role=user], [data-user-message-bubble]');
  out.userBubble = cs(userMsg, ['backgroundColor', 'color', 'borderRadius', 'padding', 'maxWidth']);
  const composer = document.querySelector('[data-composer-surface-variant], form[class*=composer], [class*=composer][class*=wrap]');
  // find the composer box: the element containing #prompt-textarea
  const ta = document.querySelector('#prompt-textarea, [contenteditable=true]');
  let box = ta;
  while (box && !(getComputedStyle(box).borderRadius !== '0px' && getComputedStyle(box).backgroundColor !== 'rgba(0, 0, 0, 0)')) box = box.parentElement;
  out.composerBox = cs(box, ['backgroundColor', 'borderRadius', 'border', 'boxShadow', 'minHeight', 'padding', 'width']);
  out.textarea = cs(ta, ['fontSize', 'lineHeight', 'color']);
  const send = document.querySelector('[data-testid*=send], button[aria-label*=Send], button[aria-label*=发送]');
  out.send = cs(send, ['backgroundColor', 'borderRadius', 'width', 'height']);
  const greeting = [...document.querySelectorAll('h1, h2, [class*=greeting]')].map(e => e.textContent.trim()).filter(Boolean);
  out.greetings = greeting;
  // measure a sidebar item
  const navItem = document.querySelector('nav a, nav [role=link], nav li');
  out.navItem = cs(navItem, ['height', 'fontSize', 'borderRadius', 'padding', 'color']);
  const html = getComputedStyle(document.documentElement);
  out.themeVars = {
    bg: html.getPropertyValue('--color-surface'),
    text: html.getPropertyValue('--color-text'),
    accent: html.getPropertyValue('--color-accent') || html.getPropertyValue('--color-text-info'),
    fontSans: html.getPropertyValue('--font-sans') || html.getPropertyValue('--font-family-sans'),
  };
  return out;
});
console.log(JSON.stringify(probe, null, 2));
await context.close();
await browser.close();
