/* Temporary design-review capture. Not part of the CI suite; deleted after use. */
import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const SESSION_ID = '44444444-4444-4444-8444-444444444444';
const RICH_ANSWER = [
  "A **derivative** measures how fast a function changes. For $f(x)=x^2$ the slope at any point is $f'(x)=2x$.",
  '',
  '## Key ideas',
  '',
  '1. The tangent line touches the curve at one point.',
  '2. The slope of that line is the derivative.',
  '- Rules: power, product, quotient and chain.',
  '',
  '| Function | Derivative |',
  '| --- | --- |',
  '| $x^n$ | $nx^{n-1}$ |',
  '| $\\sin x$ | $\\cos x$ |',
  '',
  '```python',
  'def slope(f, x, h=1e-6):',
  '    return (f(x + h) - f(x)) / h',
  '```',
  '',
  '> Try it: what is the slope of $x^3$ at $x=2$?',
].join('\n');
const SESSIONS = {
  sessions: [
    { id: SESSION_ID, topic: 'Derivatives, gently', title: 'Derivatives, gently', mode: 'chat' },
    { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', topic: 'Newton’s second law', mode: 'chat' },
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', topic: '二次函数的顶点式', mode: 'chat' },
  ],
};
const FONT_PIN = `:root:root {
  --ui-font-ui: 'Inter', 'Noto Sans SC', sans-serif;
  --ui-font-ui-mono: 'Geist Mono', 'Noto Sans SC', monospace;
}`;
const OUT = 'test-results/design-audit';

async function prepare(page, mode) {
  await page.clock.setFixedTime(new Date('2026-12-07T09:00:00+08:00'));
  await page.addInitScript((theme) => localStorage.setItem('socrates-theme', theme), mode);
  await mockAuthedApp(page, { lang: 'zh', sessions: SESSIONS });
  await page.route(new RegExp('/api/(?:v2/)?sessions/' + SESSION_ID + '(?:\\?.*)?$'), (route) =>
    route.fulfill({
      json: {
        id: SESSION_ID,
        topic: 'Derivatives, gently',
        title: 'Derivatives, gently',
        domain: 'math',
        mode: 'chat',
        kind: 'chat',
        phase: 'chat',
        messages: [
          { id: 'u1', role: 'user', rawText: '用一句话解释导数，再给个例子' },
          { id: 'a1', role: 'assistant', rawText: RICH_ANSWER },
        ],
        kbNodes: [],
        mistakes: [],
      },
    }),
  );
  await page.route(/\/api\/(?:v2\/)?files(\?|$)/, (route) =>
    route.fulfill({
      json: {
        files: [
          { id: 'f1', name: 'Calculus notes.pdf', kind: 'pdf', size: 248000 },
          { id: 'f2', name: '物理实验报告.docx', kind: 'doc', size: 51200 },
          { id: 'f3', name: 'parabola.png', kind: 'image', size: 12400 },
        ],
      },
    }),
  );
  await page.route(/\/api\/(?:v2\/)?artifacts(\?|$)/, (route) =>
    route.fulfill({ json: { artifacts: [] } }),
  );
}

async function go(page, path, mode) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
  await gotoAndSettle(page, path);
  await waitForAppShell(page);
  await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
  await page.addStyleTag({ content: FONT_PIN });
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
}

async function settle(page) {
  await page.evaluate(async () => {
    const text = document.body.innerText;
    const loads = [];
    for (const family of ['Inter', 'Noto Sans SC', 'Geist Mono']) {
      for (const weight of [400, 500, 600, 700]) {
        loads.push(document.fonts.load(`${weight} 16px "${family}"`, text).catch(() => []));
      }
    }
    await Promise.all(loads);
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  await page.waitForTimeout(250);
}

async function shot(page, name) {
  await settle(page);
  await page.screenshot({ path: `${OUT}/${name}.png`, animations: 'disabled', caret: 'hide' });
}

for (const mode of ['light', 'dark']) {
  test.describe(`design audit ${mode}`, () => {
    test.beforeEach(async ({ page }) => prepare(page, mode));

    test('desktop surfaces', async ({ page }) => {
      await go(page, '/', mode);
      await shot(page, `home-desktop-${mode}`);

      await page.locator('#topModelSwitcher').click();
      await page.waitForTimeout(500);
      await shot(page, `model-panel-desktop-${mode}`);
      await page.keyboard.press('Escape');

      await page.waitForFunction(
        () => typeof window.__socratesLegacy?.sessions?.loadSession === 'function',
      );
      await page.evaluate((id) => window.__socratesLegacy.sessions.loadSession(id), SESSION_ID);
      await expect(page.locator('#msgList .msg')).toHaveCount(2);
      await page.locator('#msgList .msg.assistant table').waitFor();
      await page.locator('#msgList').evaluate((el) => el.scrollTo(0, 0));
      await shot(page, `chat-desktop-${mode}`);

      await go(page, '/library', mode);
      await shot(page, `library-desktop-${mode}`);

      await go(page, '/plugins', mode);
      await shot(page, `plugins-desktop-${mode}`);

      await go(page, '/projects', mode).catch(() => {});
      await shot(page, `projects-desktop-${mode}`);

      await go(page, '/settings', mode);
      await shot(page, `settings-general-desktop-${mode}`);
      await page.locator('[data-section="display"]').click();
      await page.waitForTimeout(300);
      await shot(page, `settings-display-desktop-${mode}`);
      await page.locator('[data-section="models"]').click();
      await page.waitForTimeout(500);
      await shot(page, `settings-models-desktop-${mode}`);
      await page.locator('[data-section="account"]').click();
      await page.waitForTimeout(300);
      await shot(page, `settings-account-desktop-${mode}`);
    });

    test('mobile surfaces', async ({ page }) => {
      await page.setViewportSize({ width: 393, height: 852 });
      await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
      await gotoAndSettle(page, '/');
      await waitForAppShell(page);
      await page.addStyleTag({ content: FONT_PIN });
      await page.evaluate(() => document.fonts.ready);
      await shot(page, `home-mobile-${mode}`);

      await page.locator('#sidebarOpenBtn').click();
      await page.waitForTimeout(400);
      await shot(page, `sidebar-mobile-${mode}`);
      await page.keyboard.press('Escape');

      await page.goto('/settings', { waitUntil: 'commit' });
      await waitForAppShell(page);
      await page.waitForTimeout(600);
      await shot(page, `settings-mobile-${mode}`);
    });
  });
}
