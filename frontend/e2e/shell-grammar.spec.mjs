// The shell reads as one system only if the roles share a ladder. These
// assertions pin the visible contract (row height/radius, icon stroke,
// control size, composer radius/gap) rather than a screenshot.
import { test, expect } from './_state-fixture.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const sessions = Array.from({ length: 6 }, (_, index) => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa${String(index).padStart(2, '0')}`,
  title: `会话 ${index + 1}`,
  topic: 'Topic',
  mode: 'chat',
  updatedAt: `2026-11-${String(20 - index).padStart(2, '0')}T12:00:00Z`,
}));

async function open(page) {
  await mockAuthedApp(page, { lang: 'zh' });
  await page.route(/\/api\/(?:v2\/)?sessions(?:\?|$)/, (route) =>
    route.fulfill({ json: { sessions } }),
  );
  await page.goto('/');
  await waitForAppShell(page);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // Let the row's background transition settle before reading its computed
  // paint; the first frame can still carry the pre-boot value.
  await page.waitForTimeout(250);
}

test('desktop shell shares one row, icon and control ladder', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('socrates-theme', 'dark'));
  await open(page);

  const rows = await page.evaluate(() => {
    const read = (id) => {
      const el = document.getElementById(id);
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const css = getComputedStyle(el);
      return {
        height: rect.height,
        radius: css.borderTopLeftRadius,
        background: css.backgroundColor,
      };
    };
    return { action: read('navNew'), destination: read('navLibrary') };
  });
  expect(rows.action).not.toBeNull();
  expect(rows.destination).not.toBeNull();
  expect(rows.action.height).toBe(36);
  expect(rows.destination.height).toBe(36);
  expect(rows.action.radius).toBe('10px');
  expect(rows.destination.radius).toBe('10px');
  expect(rows.action.background).toBe('rgba(0, 0, 0, 0)');

  const glyphStroke = await page.evaluate(() => {
    const svg = document.querySelector('#navLibrary [data-part="nav-glyph"] svg');
    return svg ? getComputedStyle(svg).strokeWidth : null;
  });
  expect(glyphStroke).toBe('1.5px');

  const footer = await page.evaluate(() =>
    [...document.querySelectorAll('#sidebarFooterActions > button')].map((el) => {
      const rect = el.getBoundingClientRect();
      return { w: rect.width, h: rect.height };
    }),
  );
  expect(footer.length).toBe(3);
  for (const button of footer) {
    expect(button.w).toBe(32);
    expect(button.h).toBe(32);
  }

  const model = await page.locator('#topModelSwitcher').boundingBox();
  expect(model?.height).toBe(36);
  const mode = await page.locator('#topModeSwitch').boundingBox();
  expect(mode?.height).toBe(32);

  const composer = await page.evaluate(() => {
    const frame = document.querySelector('#composerInputWrap [data-composer-frame]');
    const trailing = document.querySelector('#composerInputWrap [data-composer-slot="trailing"]');
    return {
      radius: frame ? getComputedStyle(frame).borderTopLeftRadius : null,
      gap: trailing ? getComputedStyle(trailing).columnGap : null,
      searchInShelf: Boolean(document.querySelector('.recents-top #sidebarSearchRow')),
    };
  });
  expect(composer.radius).toBe('28px');
  expect(composer.gap).toBe('8px');
  expect(composer.searchInShelf).toBe(true);
});

test('phone shell uses the touch rung and keeps the composer pinned', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.addInitScript(() => localStorage.setItem('socrates-theme', 'dark'));
  await open(page);

  const nav = await page.locator('#navLibrary').boundingBox();
  expect(nav?.height).toBe(44);

  const opener = await page.locator('#sidebarOpenBtn').boundingBox();
  expect(opener?.width).toBe(40);
  expect(opener?.height).toBe(40);

  await page.locator('#sidebarOpenBtn').click();
  await expect(page.locator('#sidebarBackdrop')).toHaveClass(/show/);

  const header = await page.evaluate(() => {
    const action = document.querySelector('#sidebarHeader [data-sidebar-action]');
    const rect = action?.getBoundingClientRect();
    return rect ? { w: rect.width, h: rect.height } : null;
  });
  expect(header).toEqual({ w: 40, h: 40 });

  const composer = await page.evaluate(() => {
    const frame = document.querySelector('#composerInputWrap [data-composer-frame]');
    if (!frame) return null;
    const rect = frame.getBoundingClientRect();
    return {
      height: rect.height,
      bottom: Math.round(innerHeight - rect.y - rect.height),
      radius: getComputedStyle(frame).borderTopLeftRadius,
    };
  });
  expect(composer).toEqual({ height: 86, bottom: 24, radius: '28px' });
});
