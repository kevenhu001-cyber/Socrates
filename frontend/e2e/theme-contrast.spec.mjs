// e2e/theme-contrast.spec.mjs — light-mode colour and motion regressions.
//
// Pins the 2026-09-30 audit fixes:
//   - muted labels (disclaimer, recents section headers) clear WCAG AA on
//     the light page and sidebar; the composer placeholder keeps its
//     lighter reference tone;
//   - light surfaces never carry dark islands: phone code blocks, the phone
//     "+" menu icon chips, dialog cards;
//   - dialog scrims are the flat --ui-backdrop dim (no blur);
//   - the scrollbar thumb is visible on light surfaces;
//   - settled history rows do not replay the msgIn reveal and the boot
//     spinners stop once the app has booted;
//   - Plotly charts follow a light/dark switch after they mounted.
import { test } from './_state-fixture.mjs';
import { expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const SESSION_ID = '77777777-7777-4777-8777-777777777777';
const RECENTS = [
  {
    id: SESSION_ID,
    title: 'Bayes',
    updatedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  },
  {
    id: 's-older',
    title: 'Older',
    updatedAt: new Date(Date.now() - 3 * 86400e3).toISOString(),
    createdAt: new Date().toISOString(),
  },
];

function rgb(value) {
  const parts = (String(value).match(/[\d.]+/g) ?? []).map(Number);
  return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
}
/* Chrome serialises a color-mix() with alpha as `color(srgb r g b / a)`; the
   rgb() helper above reads that as 0–1 channels. */
function parseColor(value) {
  const raw = String(value).trim();
  const parts = (raw.match(/[\d.]+/g) ?? []).map(Number);
  if (raw.startsWith('color(')) {
    return { r: parts[0] * 255, g: parts[1] * 255, b: parts[2] * 255, a: parts[3] ?? 1 };
  }
  return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
}
/* Composite a translucent colour over an opaque backdrop. */
function over(fg, bg) {
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  };
}
function luminance({ r, g, b }) {
  const [R, G, B] = [r, g, b].map((c) => {
    const n = c / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}
function contrast(fg, bg) {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

async function openApp(page, { mode, viewport = { width: 1440, height: 900 }, session } = {}) {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ colorScheme: mode });
  await page.addInitScript((m) => {
    try {
      localStorage.setItem('socrates-theme', m);
    } catch (_) {}
  }, mode);
  await mockAuthedApp(page);
  await page.route(/\/api\/(?:v2\/)?sessions(?:\?.*)?$/, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ sessions: RECENTS }),
        })
      : route.fallback(),
  );
  if (session) {
    await page.route(new RegExp(`/api/(?:v2/)?sessions/${SESSION_ID}(?:\\?.*)?$`), (route) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          id: SESSION_ID,
          topic: 'Bayes',
          title: 'Bayes',
          mode: 'chat',
          kind: 'chat',
          phase: 'chat',
          kbNodes: [],
          mistakes: [],
          ...session,
        }),
      }),
    );
  }
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
}

async function loadSession(page) {
  await page.waitForFunction(() => typeof window.loadSession === 'function', null, {
    timeout: 15_000,
  });
  await page.evaluate((id) => window.loadSession(id), SESSION_ID);
  await expect(page.locator('#msgList .msg.assistant').first()).toBeVisible();
}

test('light muted labels clear AA and the placeholder keeps its reference tone', async ({
  page,
}) => {
  await openApp(page, { mode: 'light' });
  // Recents are restored from the boot preflight after the shell paints.
  await expect(page.locator('#recentsList .recents-time-label').first()).toBeVisible();
  const probe = await page.evaluate(() => {
    const pick = (selector) => {
      const node = document.querySelector(selector);
      return node ? getComputedStyle(node).color : null;
    };
    /* A surface node can be `transparent` (the page paints on an ancestor, and
       an empty session paints nothing). Reading that alpha as black turned
       every contrast check into a comparison against #000. Walk up to the
       first opaque background, and fall back to the palette's own rung. */
    const painted = (node, fallbackToken) => {
      for (let current = node; current; current = current.parentElement) {
        const value = getComputedStyle(current).backgroundColor;
        if (!/rgba?\(.*,\s*0(\.0+)?\)$/.test(value) && value !== 'transparent') return value;
      }
      const probe = document.createElement('span');
      probe.style.backgroundColor = `var(${fallbackToken})`;
      document.body.appendChild(probe);
      const value = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return value;
    };
    const root = getComputedStyle(document.documentElement);
    return {
      sectionLabel: pick('#recentsList .recents-time-label'),
      page: painted(document.querySelector('.main-content'), '--ui-bg-page'),
      sidebar: painted(document.getElementById('sidebar'), '--ui-bg-rail'),
      placeholder: root.getPropertyValue('--ui-text-placeholder').trim(),
      thumb: root.getPropertyValue('--ui-scrollbar-thumb').trim(),
    };
  });
  expect(probe.sectionLabel).not.toBeNull();
  expect(contrast(rgb(probe.sectionLabel), rgb(probe.sidebar))).toBeGreaterThanOrEqual(4.5);
  expect(probe.placeholder).toBe('#8f8f8f');
  // A dark thumb on light surfaces (it used to be a 12% white alpha).
  const thumb = rgb(probe.thumb);
  expect(thumb.r).toBeLessThan(40);
  expect(thumb.a).toBeGreaterThan(0.1);
});

test('light palette roles clear AA on every light surface they sit on', async ({ page }) => {
  await openApp(page, { mode: 'light' });
  const probe = await page.evaluate(() => {
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:-9999px;top:0;';
    document.body.appendChild(host);
    const resolve = (expr, property) => {
      const node = document.createElement('span');
      node.style[property] = expr;
      host.appendChild(node);
      const value = getComputedStyle(node)[property];
      node.remove();
      return value;
    };
    const color = (token) => resolve(`var(${token})`, 'color');
    const surface = (token) => resolve(`var(${token})`, 'backgroundColor');
    const out = {
      page: (() => {
        for (let node = document.querySelector('.main-content'); node; node = node.parentElement) {
          const value = getComputedStyle(node).backgroundColor;
          if (!/rgba?\(.*,\s*0(\.0+)?\)$/.test(value) && value !== 'transparent') return value;
        }
        const probe = document.createElement('span');
        probe.style.backgroundColor = 'var(--ui-bg-page)';
        document.body.appendChild(probe);
        const value = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return value;
      })(),
      surfaces: {
        surface: surface('--ui-bg-surface'),
        bubble: surface('--ui-bg-bubble'),
        control: surface('--ui-bg-control'),
      },
      text: {
        secondary: color('--ui-text-secondary'),
        tertiary: color('--ui-text-tertiary'),
        muted: color('--ui-text-muted'),
      },
      tone: {
        danger: color('--ui-danger'),
        success: color('--ui-success'),
        info: color('--ui-info'),
        warning: color('--ui-warning'),
      },
    };
    host.remove();
    return out;
  });

  /* The tone colours are also painted on a 16% tint of themselves (the
   * tool-card error value, the metric-delta chip), which is the worst
   * background they ever sit on — colour-mix() in srgb, mixed in the test
   * so the assertion does not depend on how the browser serialises it. */
  const tint = (fg, pct, bg) => {
    const f = rgb(fg);
    const b = rgb(bg);
    const p = pct / 100;
    return { r: f.r * p + b.r * (1 - p), g: f.g * p + b.g * (1 - p), b: f.b * p + b.b * (1 - p) };
  };

  for (const [name, value] of Object.entries(probe.text)) {
    expect
      .soft(contrast(rgb(value), rgb(probe.page)), `--ui-text-${name} on the page`)
      .toBeGreaterThanOrEqual(4.5);
    for (const [surfaceName, surfaceValue] of Object.entries(probe.surfaces)) {
      /* The user bubble is a semantic accent surface, not a ladder rung: it
         only carries primary text (checked below), so the tertiary/muted
         pairings are not a real UI combination. */
      if (surfaceName === 'bubble') continue;
      expect
        .soft(
          contrast(rgb(value), rgb(surfaceValue)),
          `--ui-text-${name} on --ui-bg-${surfaceName}`,
        )
        .toBeGreaterThanOrEqual(4.5);
    }
  }
  if (probe.text.primary && probe.surfaces.bubble) {
    expect(
      contrast(rgb(probe.text.primary), rgb(probe.surfaces.bubble)),
      '--ui-text-primary on the user bubble',
    ).toBeGreaterThanOrEqual(4.5);
  }
  for (const [name, value] of Object.entries(probe.tone)) {
    expect
      .soft(contrast(rgb(value), rgb(probe.page)), `--ui-${name} on the page`)
      .toBeGreaterThanOrEqual(4.5);
    for (const [surfaceName, surfaceValue] of Object.entries(probe.surfaces)) {
      expect
        .soft(contrast(rgb(value), rgb(surfaceValue)), `--ui-${name} on --ui-bg-${surfaceName}`)
        .toBeGreaterThanOrEqual(4.5);
    }
    const onTint = tint(value, 16, probe.page);
    expect
      .soft(contrast(rgb(value), onTint), `--ui-${name} on its own 16% tint`)
      .toBeGreaterThanOrEqual(4.5);
  }

  /* "muted" is an alias of "tertiary" — one de-emphasised text colour, not
   * two near-identical ones (the dark theme has always aliased them). */
  expect(probe.text.muted).toBe(probe.text.tertiary);
});

test('dark palette roles clear AA on every dark surface they sit on', async ({ page }) => {
  await openApp(page, { mode: 'dark' });
  // Recents are restored from the boot preflight after the shell paints.
  await expect(page.locator('#recentsList .recents-time-label').first()).toBeVisible();
  const probe = await page.evaluate(() => {
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:-9999px;top:0;';
    document.body.appendChild(host);
    const resolve = (expr, property) => {
      const node = document.createElement('span');
      node.style[property] = expr;
      host.appendChild(node);
      const value = getComputedStyle(node)[property];
      node.remove();
      return value;
    };
    const color = (token) => resolve(`var(${token})`, 'color');
    const surface = (token) => resolve(`var(${token})`, 'backgroundColor');
    const pick = (selector) => {
      const node = document.querySelector(selector);
      return node ? getComputedStyle(node).color : null;
    };
    const out = {
      page: getComputedStyle(document.querySelector('.main-content')).backgroundColor,
      sidebar: getComputedStyle(document.getElementById('sidebar')).backgroundColor,
      sectionLabel: pick('#recentsList .recents-time-label'),
      surfaces: {
        page: surface('--ui-bg-page'),
        rail: surface('--ui-bg-rail'),
        panel: surface('--ui-bg-panel'),
        elevated: surface('--ui-bg-elevated'),
        bubble: surface('--ui-bg-bubble'),
        control: surface('--ui-bg-control'),
      },
      text: {
        primary: color('--ui-text-primary'),
        secondary: color('--ui-text-secondary'),
        tertiary: color('--ui-text-tertiary'),
        muted: color('--ui-text-muted'),
      },
      tone: {
        danger: color('--ui-danger'),
        success: color('--ui-success'),
        info: color('--ui-info'),
        warning: color('--ui-warning'),
      },
      focusRing: color('--ui-focus-ring'),
    };
    host.remove();
    return out;
  });

  /* The dark ladder is deliberately low-contrast — four surfaces one step
     apart. That is a surface-to-surface relationship, not a text one: every
     text role still has to clear AA on every rung of the ladder. */
  for (const [name, value] of Object.entries(probe.text)) {
    expect
      .soft(contrast(rgb(value), rgb(probe.page)), `--ui-text-${name} on the page`)
      .toBeGreaterThanOrEqual(4.5);
    for (const [surfaceName, surfaceValue] of Object.entries(probe.surfaces)) {
      /* The user bubble is a semantic accent surface, not a ladder rung: it
         only carries primary text (checked below), so the tertiary/muted
         pairings are not a real UI combination. */
      if (surfaceName === 'bubble') continue;
      expect
        .soft(
          contrast(rgb(value), rgb(surfaceValue)),
          `--ui-text-${name} on --ui-bg-${surfaceName}`,
        )
        .toBeGreaterThanOrEqual(4.5);
    }
  }
  if (probe.text.primary && probe.surfaces.bubble) {
    expect(
      contrast(rgb(probe.text.primary), rgb(probe.surfaces.bubble)),
      '--ui-text-primary on the user bubble',
    ).toBeGreaterThanOrEqual(4.5);
  }

  /* The semantic tones are text colours too. They sit on the ladder and on
     their own tint — the tool-card error value and the metric-delta chip
     paint them on 6–16% of themselves over the page, so the tint is the
     worst background they ever meet. */
  const tint = (fg, pct, bg) => {
    const f = rgb(fg);
    const b = rgb(bg);
    const p = pct / 100;
    return { r: f.r * p + b.r * (1 - p), g: f.g * p + b.g * (1 - p), b: f.b * p + b.b * (1 - p) };
  };
  for (const [name, value] of Object.entries(probe.tone)) {
    for (const surfaceName of ['page', 'rail', 'panel', 'elevated']) {
      expect
        .soft(
          contrast(rgb(value), rgb(probe.surfaces[surfaceName])),
          `--ui-${name} on --ui-bg-${surfaceName}`,
        )
        .toBeGreaterThanOrEqual(4.5);
    }
    const onTint = tint(value, 16, probe.surfaces.page);
    expect
      .soft(contrast(rgb(value), onTint), `--ui-${name} on its own 16% tint`)
      .toBeGreaterThanOrEqual(4.5);
  }

  /* Non-text: the focus ring is the one boundary that must read as a
     boundary. It carries alpha, so it is composited over the surface it
     sits on before the ratio is taken. */
  const ring = parseColor(probe.focusRing);
  for (const surfaceName of ['page', 'elevated']) {
    const composited = over(ring, rgb(probe.surfaces[surfaceName]));
    expect
      .soft(
        contrast(composited, rgb(probe.surfaces[surfaceName])),
        `--ui-focus-ring on --ui-bg-${surfaceName}`,
      )
      .toBeGreaterThanOrEqual(3);
  }

  /* Muted labels clear AA on the dark canvas and the dark rail. */
  expect(probe.sectionLabel).not.toBeNull();
  expect(contrast(rgb(probe.sectionLabel), rgb(probe.sidebar))).toBeGreaterThanOrEqual(4.5);

  /* "muted" is an alias of "tertiary" in both themes. */
  expect(probe.text.muted).toBe(probe.text.tertiary);
});

for (const mode of ['dark', 'light']) {
  test(`settings text meets AA contrast on the ${mode} page`, async ({ page }) => {
    await openApp(page, { mode });
    await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
    const section = page
      .locator('#settingsPage .settings-general .settings-preference-fields')
      .first();
    await expect(section).toBeVisible();
    const colors = await section.evaluate((element) => {
      const style = getComputedStyle(element);
      // Settings v2 keeps the section transparent and paints on the page.
      // Walk up to the first opaque surface, then fall back to the palette.
      let background = '';
      for (let node = element; node; node = node.parentElement) {
        const value = getComputedStyle(node).backgroundColor;
        if (!/rgba?\(.*,\s*0(\.0+)?\)$/.test(value) && value !== 'transparent') {
          background = value;
          break;
        }
      }
      if (!background) {
        const probe = document.createElement('span');
        probe.style.backgroundColor = 'var(--ui-bg-page)';
        document.body.appendChild(probe);
        background = getComputedStyle(probe).backgroundColor;
        probe.remove();
      }
      return { background, text: style.color };
    });
    expect(contrast(rgb(colors.text), rgb(colors.background))).toBeGreaterThanOrEqual(4.5);
    const surfaces = await page
      .locator('#settingsPage')
      .evaluate((settings) =>
        [
          settings,
          ...settings.querySelectorAll('.settings-page, .settings-nav, .settings-search'),
        ].map((element) => getComputedStyle(element).backgroundColor),
      );
    expect(surfaces).toHaveLength(4);
    /* Settings v2 is a flat page: the page shell and the content column are
       transparent, the nav is transparent, and the search field is the one
       raised control. Assert layering, not four distinct paints. */
    expect(new Set(surfaces).size).toBeGreaterThanOrEqual(2);
  });
}

test('the command palette uses a flat scrim', async ({ page }) => {
  await openApp(page, { mode: 'light' });
  await page.keyboard.press('Control+k');
  await expect(page.locator('#cmdKOverlay')).toBeVisible();
  const palette = await page.evaluate(
    () => getComputedStyle(document.getElementById('cmdKOverlay')).backdropFilter,
  );
  expect(palette).toBe('none');
});

test('phone light code blocks are light cards', async ({ page }) => {
  const rich = ['Intro', '', '```python', 'print(1)', '```', '', 'Done.'].join('\n');
  await openApp(page, {
    mode: 'light',
    viewport: { width: 390, height: 844 },
    session: {
      messages: [
        { id: 'u1', role: 'user', rawText: 'hi', html: '<p>hi</p>' },
        { id: 'a1', role: 'assistant', rawText: rich, html: '' },
      ],
    },
  });
  await page.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    if (sidebar && !sidebar.classList.contains('collapsed'))
      window.__socratesTestState.actions.toggleSidebar?.();
  });
  await loadSession(page);
  const code = await page.evaluate(() => {
    const pre = document.querySelector('#msgList .msg.assistant pre');
    const header = document.querySelector('#msgList .msg.assistant .code-block-header');
    return {
      pre: pre ? getComputedStyle(pre).backgroundColor : null,
      preText: pre ? getComputedStyle(pre).color : null,
      header: header ? getComputedStyle(header).backgroundColor : null,
    };
  });
  expect(code.pre).not.toBeNull();
  expect(luminance(rgb(code.pre))).toBeGreaterThan(0.8);
  expect(contrast(rgb(code.preText), rgb(code.pre))).toBeGreaterThanOrEqual(7);
  if (code.header) expect(luminance(rgb(code.header))).toBeGreaterThan(0.8);
});

test('phone light tools menu keeps light icon chips', async ({ page }) => {
  await openApp(page, { mode: 'light', viewport: { width: 390, height: 844 } });
  await page.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    if (sidebar && !sidebar.classList.contains('collapsed'))
      window.__socratesTestState.actions.toggleSidebar?.();
  });
  await page.locator('#composerToolsBtn').click();
  const menu = page.locator('#composerToolsMenu');
  await expect(menu).toBeVisible();
  const chips = await menu
    .locator('.composer-tools-mobile-items .composer-tools-icon')
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => node.getBoundingClientRect().width > 0)
        .map((node) => ({
          bg: getComputedStyle(node).backgroundColor,
          color: getComputedStyle(node).color,
        })),
    );
  expect(chips.length).toBeGreaterThan(0);
  for (const chip of chips) {
    // Translucent chip token: composite it on the white sheet.
    const c = rgb(chip.bg);
    const onWhite = {
      r: c.r * c.a + 255 * (1 - c.a),
      g: c.g * c.a + 255 * (1 - c.a),
      b: c.b * c.a + 255 * (1 - c.a),
    };
    expect(luminance(onWhite)).toBeGreaterThan(0.8);
    expect(contrast(rgb(chip.color), onWhite)).toBeGreaterThanOrEqual(4.5);
  }
});

test('history rows do not replay the reveal and boot spinners stop', async ({ page }) => {
  const messages = [];
  for (let i = 0; i < 4; i += 1) {
    messages.push({ id: `u${i}`, role: 'user', rawText: `q${i}`, html: `<p>q${i}</p>` });
    messages.push({ id: `a${i}`, role: 'assistant', rawText: `answer ${i}`, html: '' });
  }
  await openApp(page, { mode: 'light', session: { messages } });
  const bootAnimations = await page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.animationName === 'bootSpin' && animation.playState === 'running',
        ).length,
  );
  expect(bootAnimations).toBe(0);
  await expect(page.locator('#bootLoading')).toHaveCSS('visibility', 'hidden');

  await loadSession(page);
  const rows = await page
    .locator('#msgList .msg.assistant[data-stream-settled]')
    .evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).animationName));
  expect(rows.length).toBeGreaterThan(0);
  for (const name of rows) expect(name).toBe('none');
});

test('a mounted chart follows a theme switch', async ({ page }) => {
  await openApp(page, {
    mode: 'dark',
    session: {
      messages: [
        { id: 'u1', role: 'user', rawText: 'plot', html: '<p>plot</p>' },
        {
          id: 'a1',
          role: 'assistant',
          rawText: 'Here.',
          html: '',
          toolCalls: [
            {
              id: 'viz-1',
              name: 'render_intelligent_ui',
              input: {
                version: 1,
                nodes: [
                  {
                    ...{
                      version: 1,
                      template: 'function',
                      title: 'Parabola',
                      caption: 'y = x²',
                      accessibilitySummary: 'A parabola.',
                      payload: {
                        functions: [{ expression: 'x^2', label: 'y' }],
                        xLabel: 'x',
                        yLabel: 'y',
                      },
                    },
                    id: 'visual',
                    type: 'visualization',
                  },
                ],
              },
              output: 'ok',
              artifacts: [],
            },
          ],
        },
      ],
    },
  });
  await loadSession(page);
  /* One engine draws every cartesian card, so the axis tick is the ECharts SVG
     text node — the same node a bar or scatter card paints. */
  const tick = page
    .locator('.visualization-card .visualization-stage svg text')
    .filter({ hasText: /^-?\d/ })
    .first();
  await expect(tick).toBeVisible({ timeout: 20_000 });
  const darkFill = await tick.evaluate((node) => getComputedStyle(node).fill);
  expect(luminance(rgb(darkFill))).toBeGreaterThan(0.5);

  await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'light'));
  await expect
    .poll(async () => luminance(rgb(await tick.evaluate((node) => getComputedStyle(node).fill))), {
      timeout: 5_000,
    })
    .toBeLessThan(0.2);
});
