/*
 * Design-system visual regression (DESIGN.md §8).
 *
 * Locks the ChatGPT-aligned look of the key surfaces with pixel baselines:
 * home, a conversation with rich content, the sidebar / drawer, library,
 * plugins, settings, the composer tools menu and the confirm dialog — each in
 * dark and light, at a 393px phone and a 1440px desktop.
 *
 * Determinism: every API call is mocked (mockAuthedApp + the routes below),
 * the clock is frozen, animations and the caret are disabled, web fonts are
 * awaited, and anything that renders a relative time is masked. Fonts are
 * self-hosted (foundations/fonts*.css), so rendering does not depend on system
 * fonts. Baselines are named `-chromium-linux.png` (OS only, no CPU arch), so
 * the same files serve linux-arm64 and the ubuntu-x64 CI runner; the 1%
 * maxDiffPixelRatio plus the per-pixel threshold absorb the anti-aliasing
 * drift between the two. Regenerate after an intentional change with
 * `npm run test:visual:update`, or — to match CI exactly from macOS / Windows /
 * arm64 — `npm run test:visual:update:docker` (Playwright's x64 image), or take
 * the `*-actual.png` attachments from the CI `playwright-report` artifact.
 */
import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const SESSION_ID = '44444444-4444-4444-8444-444444444444';
const FROZEN_NOW = new Date('2026-12-07T09:00:00+08:00');

const RICH_ANSWER = [
  'A **derivative** measures how fast a function changes. For $f(x)=x^2$ the slope at any point is $f\'(x)=2x$.',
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
    { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', topic: 'Newton’s second law', title: 'Newton’s second law', mode: 'chat' },
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', topic: '二次函数的顶点式', title: '二次函数的顶点式', mode: 'chat' },
  ],
};

const SIZES = [
  { name: 'mobile', width: 393, height: 852 },
  { name: 'desktop', width: 1440, height: 900 },
];
const MODES = ['dark', 'light'];

/* Relative times, avatars with initials and the model badge depend on the
 * clock or the account; mask them so a baseline never encodes the run time. */
const MASKS = ['time', '.msg-time', '.sidebar-session-time', '.library-row-date', '[data-relative-time]'];

const SHOT = { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.01, threshold: 0.2 };

async function prepare(page, mode, size) {
  await page.clock.setFixedTime(FROZEN_NOW);
  await page.setViewportSize({ width: size.width, height: size.height });
  await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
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
          { id: 'f1', name: 'Calculus notes.pdf', kind: 'pdf', size: 248_000 },
          { id: 'f2', name: '物理实验报告.docx', kind: 'doc', size: 51_200 },
          { id: 'f3', name: 'parabola.png', kind: 'image', size: 12_400 },
        ],
      },
    }),
  );
  await page.route(/\/api\/(?:v2\/)?artifacts(\?|$)/, (route) =>
    route.fulfill({ json: { artifacts: [] } }),
  );
}

async function go(page, path, mode) {
  await gotoAndSettle(page, path);
  await waitForAppShell(page);
  await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
}

const masks = (page) => MASKS.map((s) => page.locator(s));

for (const size of SIZES) {
  for (const mode of MODES) {
    test.describe(`${size.name} ${mode}`, () => {
      test.beforeEach(async ({ page }) => prepare(page, mode, size));

      test('home', async ({ page }) => {
        await go(page, '/', mode);
        await expect(page.locator('[data-composer-frame]').first()).toBeVisible();
        await expect(page).toHaveScreenshot(`home-${size.name}-${mode}.png`, {
          ...SHOT,
          mask: masks(page),
        });
      });

      test('conversation with rich content', async ({ page }) => {
        await go(page, '/', mode);
        await page.waitForFunction(
          () => typeof window.__socratesLegacy?.sessions?.loadSession === 'function',
        );
        await page.evaluate((id) => window.__socratesLegacy.sessions.loadSession(id), SESSION_ID);
        await expect(page.locator('#msgList .msg')).toHaveCount(2);
        await expect(page.locator('#msgList .msg.assistant table')).toBeVisible();
        await expect(page.locator('#msgList .msg.assistant .katex').first()).toBeVisible();
        await page.locator('#msgList').evaluate((el) => el.scrollTo(0, 0));
        await expect(page).toHaveScreenshot(`chat-${size.name}-${mode}.png`, {
          ...SHOT,
          mask: masks(page),
        });
      });

      test('sidebar', async ({ page }) => {
        await go(page, '/', mode);
        if (size.name === 'mobile') {
          await page.locator('#sidebarOpenBtn').click();
          await expect(page.locator('#sidebar')).toBeInViewport();
          await page.waitForTimeout(300);
          await expect(page).toHaveScreenshot(`sidebar-${size.name}-${mode}.png`, {
            ...SHOT,
            mask: masks(page),
          });
        } else {
          await expect(page.locator('#sidebar')).toHaveScreenshot(
            `sidebar-${size.name}-${mode}.png`,
            { ...SHOT, mask: masks(page) },
          );
        }
      });

      test('library', async ({ page }) => {
        await go(page, '/library', mode);
        await expect(page.locator('.library-directory')).toBeVisible();
        await expect(page).toHaveScreenshot(`library-${size.name}-${mode}.png`, {
          ...SHOT,
          mask: masks(page),
        });
      });

      test('plugins', async ({ page }) => {
        await go(page, '/plugins', mode);
        await expect(page.locator('.plugin-directory-settings-btn')).toBeVisible();
        await expect(page).toHaveScreenshot(`plugins-${size.name}-${mode}.png`, {
          ...SHOT,
          mask: masks(page),
        });
      });

      test('settings', async ({ page }) => {
        await go(page, '/settings', mode);
        await expect(page.locator('#settingsPage .settings-nav-item').first()).toBeVisible();
        await expect(page).toHaveScreenshot(`settings-${size.name}-${mode}.png`, {
          ...SHOT,
          mask: masks(page),
        });
      });

      test('composer tools menu', async ({ page }) => {
        await go(page, '/', mode);
        await page.locator('#composerToolsBtn').click();
        const menu = page.locator('#composerToolsMenu');
        await expect(menu).toBeVisible();
        await expect(page).toHaveScreenshot(`menu-${size.name}-${mode}.png`, {
          ...SHOT,
          mask: masks(page),
        });
      });

      test('confirm dialog', async ({ page }) => {
        await go(page, '/', mode);
        await page.waitForFunction(
          () => typeof window.__socratesLegacy?.confirm?.showConfirm === 'function',
        );
        await page.evaluate(() => {
          void window.__socratesLegacy.confirm.showConfirm('删除这个对话？', '删除后无法恢复。', true);
        });
        await expect(page.locator('#confirmDialog')).toBeVisible();
        await expect(page.locator('#confirmOkBtn')).toBeVisible();
        await page.locator('#confirmTitle').blur();
        await expect(page).toHaveScreenshot(`dialog-${size.name}-${mode}.png`, {
          ...SHOT,
          mask: masks(page),
        });
      });
    });
  }
}
