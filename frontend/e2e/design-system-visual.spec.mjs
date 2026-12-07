/*
 * Design-system visual regression (DESIGN.md §8).
 *
 * Locks the ChatGPT-aligned look of the key surfaces with pixel baselines:
 * home, a conversation with rich content, the sidebar / drawer, library,
 * plugins, settings, the composer tools menu and the confirm dialog — each in
 * dark and light, at a 393px phone and a 1440px desktop.
 *
 * Determinism: every API call is mocked (mockAuthedApp + the routes below),
 * the clock is frozen, Math.random is seeded (the home greeting is drawn at
 * random), animations and the caret are disabled, web fonts are awaited, and
 * anything that renders a relative time is masked.
 *
 * Cross-platform: the product font tokens are ChatGPT's *system* stacks, which
 * resolve to whatever the OS has (DejaVu on one Linux, Liberation on another,
 * SF on macOS). For pixel baselines only, FONT_PIN repoints the two font
 * tokens at the self-hosted Inter / Geist Mono / Noto Sans SC files, so the
 * glyphs are identical on every machine; the real stacks stay covered by the
 * computed-style contract (design-system-contract.spec.mjs). Baselines are
 * named `-chromium-linux.png` (OS only, no CPU arch), so the same files serve
 * linux-arm64 and the ubuntu-x64 CI runner; the 1%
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
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      topic: 'Newton’s second law',
      title: 'Newton’s second law',
      mode: 'chat',
    },
    {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      topic: '二次函数的顶点式',
      title: '二次函数的顶点式',
      mode: 'chat',
    },
  ],
};

const SIZES = [
  { name: 'mobile', width: 393, height: 852 },
  { name: 'desktop', width: 1440, height: 900 },
];
const MODES = ['dark', 'light'];

/* Relative times, avatars with initials and the model badge depend on the
 * clock or the account; mask them so a baseline never encodes the run time. */
const MASKS = [
  'time',
  '.msg-time',
  '.sidebar-session-time',
  '.library-row-date',
  '[data-relative-time]',
];

/* Self-hosted faces only (foundations/fonts.css, fonts-cjk.css). */
const FONT_PIN = `:root:root {
  --ui-font-ui: 'Inter', 'Noto Sans SC', sans-serif;
  --ui-font-ui-mono: 'Geist Mono', 'Noto Sans SC', monospace;
}`;

/* threshold is the per-pixel YIQ colour distance (0–1). Playwright's default
 * 0.2 lets a whole dark surface move from #212121 to #0d0d0d (≈0.08) without
 * a single "different" pixel, so the palette this spec exists to lock would
 * drift silently. 0.05 catches a ~12/255 surface shift; maxDiffPixelRatio
 * still absorbs glyph anti-aliasing between linux-arm64 and x64. */
const SHOT = { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.01, threshold: 0.05 };

async function prepare(page, mode, size) {
  await page.clock.setFixedTime(FROZEN_NOW);
  // The home greeting is drawn at random from a pool (app/lifecycle/greeting.ts);
  // a seeded PRNG keeps every run on the same line.
  await page.addInitScript(() => {
    let seed = 0x5eed;
    Math.random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  });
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
  await page.addStyleTag({ content: FONT_PIN });
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Inter');
  await page.mouse.move(0, 0);
}

const masks = (page) => MASKS.map((s) => page.locator(s));

/* The CJK faces are unicode-range subsets fetched on first use, and the
 * sandbox / CI images have no system CJK font, so a glyph painted before its
 * subset arrives is tofu. Load every face x weight for the text on screen,
 * then wait for the font set, right before each screenshot. */
async function settleFonts(page) {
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
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function snap(target, page, name) {
  await settleFonts(page);
  await expect(target).toHaveScreenshot(name, { ...SHOT, mask: masks(page) });
}

for (const size of SIZES) {
  for (const mode of MODES) {
    test.describe(`${size.name} ${mode}`, () => {
      test.beforeEach(async ({ page }) => prepare(page, mode, size));

      test('home', async ({ page }) => {
        await go(page, '/', mode);
        await expect(page.locator('[data-composer-frame]').first()).toBeVisible();
        await snap(page, page, `home-${size.name}-${mode}.png`);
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
        await snap(page, page, `chat-${size.name}-${mode}.png`);
      });

      test('sidebar', async ({ page }) => {
        await go(page, '/', mode);
        if (size.name === 'mobile') {
          await page.locator('#sidebarOpenBtn').click();
          await expect(page.locator('#sidebar')).toBeInViewport();
          await page.waitForTimeout(300);
          await snap(page, page, `sidebar-${size.name}-${mode}.png`);
        } else {
          await snap(page.locator('#sidebar'), page, `sidebar-${size.name}-${mode}.png`);
        }
      });

      test('library', async ({ page }) => {
        await go(page, '/library', mode);
        await expect(page.locator('.library-directory')).toBeVisible();
        await snap(page, page, `library-${size.name}-${mode}.png`);
      });

      test('plugins', async ({ page }) => {
        await go(page, '/plugins', mode);
        await expect(page.locator('.plugin-directory-settings-btn')).toBeVisible();
        await snap(page, page, `plugins-${size.name}-${mode}.png`);
      });

      test('settings', async ({ page }) => {
        await go(page, '/settings', mode);
        await expect(page.locator('#settingsPage .settings-nav-item').first()).toBeVisible();
        await snap(page, page, `settings-${size.name}-${mode}.png`);
      });

      test('composer tools menu', async ({ page }) => {
        await go(page, '/', mode);
        await page.locator('#composerToolsBtn').click();
        const menu = page.locator('#composerToolsMenu');
        await expect(menu).toBeVisible();
        await snap(page, page, `menu-${size.name}-${mode}.png`);
      });

      test('confirm dialog', async ({ page }) => {
        await go(page, '/', mode);
        await page.waitForFunction(
          () => typeof window.__socratesLegacy?.confirm?.showConfirm === 'function',
        );
        await page.evaluate(() => {
          void window.__socratesLegacy.confirm.showConfirm(
            '删除这个对话？',
            '删除后无法恢复。',
            true,
          );
        });
        await expect(page.locator('#confirmDialog')).toBeVisible();
        await expect(page.locator('#confirmOkBtn')).toBeVisible();
        await page.locator('#confirmTitle').blur();
        await snap(page, page, `dialog-${size.name}-${mode}.png`);
      });
    });
  }
}
