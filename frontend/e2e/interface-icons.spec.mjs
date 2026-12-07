import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

// Scheduled, Sites, and Plugins live under More, rather than taking phone rows.
const phoneNav = ['navNew', 'navSearch', 'navLibrary', 'navProjects', 'navImages', 'navMore'];

async function expectNavIconAlignment(page, size = 20) {
  const geometry = await page
    .locator('#sidebarNav [data-part="nav-glyph"] svg')
    .evaluateAll((icons) =>
      icons
        .filter((icon) => icon.getClientRects().length)
        .map((icon) => {
          const glyph = icon.getBoundingClientRect();
          const row = icon.closest('.sidebar-nav-btn').getBoundingClientRect();
          const { width, height } = getComputedStyle(icon);
          return {
            x: glyph.x,
            offsetY: glyph.y + glyph.height / 2 - row.y - row.height / 2,
            width,
            height,
          };
        }),
    );
  expect(geometry.length).toBeGreaterThanOrEqual(5);
  for (const { x, offsetY, width, height } of geometry) {
    expect(width).toBe(`${size}px`);
    expect(height).toBe(`${size}px`);
    expect(Math.abs(x - geometry[0].x)).toBeLessThan(0.5);
    expect(Math.abs(offsetY)).toBeLessThan(0.5);
  }
  await expect(page.locator('#navProjects svg')).toHaveAttribute('viewBox', '0 0 24 24');
}

async function expectCenteredIcon(icon, size) {
  await expect(icon).toHaveCSS('width', `${size}px`);
  await expect(icon).toHaveCSS('height', `${size}px`);
  const { x, y } = await icon.evaluate((svg) => {
    const glyph = svg.getBoundingClientRect();
    const button = svg.closest('button').getBoundingClientRect();
    return {
      x: glyph.x + glyph.width / 2 - button.x - button.width / 2,
      y: glyph.y + glyph.height / 2 - button.y - button.height / 2,
    };
  });
  expect(Math.abs(x)).toBeLessThan(0.5);
  expect(Math.abs(y)).toBeLessThan(0.5);
}

test('React-owned navigation renders a glyph for every primary destination', async ({ page }) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page);
  await waitForAppShell(page);
  for (const id of [
    'navNew',
    'navSearch',
    'navLibrary',
    'navProjects',
    'navScheduled',
    'navPlugins',
    'navSites',
    'navMore',
  ]) {
    /* RN 侧栏：每行的图标放在 data-part="nav-glyph" 槽里。 */
    const icon = page.locator(`#${id} [data-part="nav-glyph"] svg`);
    await expect(icon, id).toBeVisible();
    const filled = id === 'navMore';
    await expect(icon, id).toHaveAttribute(
      'data-icon-source',
      filled ? 'openai-apps-sdk' : 'socrates-outline',
    );
    await expect(icon, id).toHaveAttribute('fill', filled ? 'currentColor' : 'none');
    await expect(icon, id).toHaveAttribute('stroke', filled ? 'none' : 'currentColor');
    if (!filled) {
      await expect(icon, id).toHaveCSS('stroke-width', '1.5px');
      await expect(icon, id).toHaveAttribute('stroke-linecap', 'round');
      await expect(icon, id).toHaveAttribute('stroke-linejoin', 'round');
      const shapes = icon.locator('path, circle, rect, line');
      for (const shape of await shapes.all()) {
        await expect(shape).toHaveAttribute('vector-effect', 'non-scaling-stroke');
      }
    }
    expect(
      await icon.locator('path, circle, rect, line, polyline, polygon').count(),
      id,
    ).toBeGreaterThan(0);
  }
  const newChat = page.locator('#navNew [data-part="nav-glyph"] svg path').first();
  await expect(newChat).toHaveAttribute('d', /A3\.5 3\.5/);
  const folder = page.locator('#navProjects [data-part="nav-glyph"] svg path').first();
  await expect(folder).toHaveAttribute('d', /[aA]3\.25 3\.25/);
  await expectNavIconAlignment(page);
});

test('sidebar history and desktop footer use Apps SDK glyphs', async ({ page }) => {
  const timestamp = new Date().toISOString();
  await mockAuthedApp(page, {
    sessions: {
      sessions: [
        {
          id: 'sidebar-icon-history',
          title: 'History icon',
          updatedAt: timestamp,
          createdAt: timestamp,
        },
      ],
    },
  });
  await gotoAndSettle(page);
  await waitForAppShell(page);
  for (const selector of [
    '#recentsList .recent-item-glyph',
    '#themeToggle .theme-sun',
    '#themeToggle .theme-moon',
    '#displayPrefsBtn svg',
    '#apiSettingsBtn svg',
  ]) {
    const glyph = page.locator(selector);
    await expect(glyph, selector).toHaveAttribute('data-icon-source', 'openai-apps-sdk');
    await expect(glyph, selector).toHaveAttribute('stroke', 'none');
  }
  for (const selector of [
    '#themeToggle .theme-sun',
    '#themeToggle .theme-moon',
    '#displayPrefsBtn svg',
    '#apiSettingsBtn svg',
  ]) {
    await expectCenteredIcon(page.locator(selector), 16);
  }
});

for (const theme of ['light', 'dark']) {
  test(`phone ${theme} icons inherit their theme and stay inside their viewBox`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((value) => localStorage.setItem('socrates-theme', value), theme);
    await mockAuthedApp(page);
    await gotoAndSettle(page);
    await waitForAppShell(page);
    await expect(page.locator('#sidebar')).toHaveClass(/collapsed/);
    await page.locator('#sidebarOpenBtn').click();
    await expect(page.locator('#sidebar')).not.toHaveClass(/collapsed/);
    /* The filled geometry inherits the navigation ink in both themes. */
    const ink = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--ui-ink)';
      (document.querySelector('#sidebar') || document.body).append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    });
    const [r, g, b] = ink.match(/\d+/g).map(Number);
    /* 浅色主题的 ink 接近黑，深色主题接近白：确认颜色确实跟着主题走。 */
    if (theme === 'light') expect(r + g + b).toBeLessThan(3 * 64);
    else expect(r + g + b).toBeGreaterThan(3 * 192);
    for (const id of phoneNav) {
      const glyph = page.locator(`#${id} [data-part="nav-glyph"] svg`);
      await expect(glyph).toHaveAttribute(
        'data-icon-source',
        id === 'navMore' ? 'openai-apps-sdk' : 'socrates-outline',
      );
      await expect(glyph).toHaveAttribute('stroke', id === 'navMore' ? 'none' : 'currentColor');
      if (id !== 'navMore') await expect(glyph).toHaveCSS('stroke-width', '1.5px');
    }
    await expectNavIconAlignment(page, 22);
    await expectCenteredIcon(page.locator('#sidebarSearchBtn svg'), 20);
    await expectCenteredIcon(page.locator('#sidebarCloseBtn svg'), 20);
    const icons = await page
      .locator('#sidebarNav .sidebar-nav-btn [data-part="nav-glyph"] svg')
      .evaluateAll((elements) =>
        elements
          .filter((svg) => svg.getBoundingClientRect().width > 0)
          .map((svg) => {
            const style = getComputedStyle(svg);
            const box = svg.getBBox();
            const viewBox = svg.viewBox.baseVal;
            return {
              source: svg.getAttribute('data-icon-source'),
              fill: style.fill,
              color: style.stroke,
              decorative: svg.getAttribute('aria-hidden'),
              focusable: svg.getAttribute('focusable'),
              fits:
                box.x >= viewBox.x &&
                box.y >= viewBox.y &&
                box.x + box.width <= viewBox.x + viewBox.width &&
                box.y + box.height <= viewBox.y + viewBox.height,
            };
          }),
      );
    expect(icons.length).toBeGreaterThanOrEqual(5);
    for (const icon of icons) {
      expect(['socrates-outline', 'openai-apps-sdk']).toContain(icon.source);
      expect(icon.color).toBe(icon.source === 'socrates-outline' ? ink : 'none');
      expect(icon.fill).toBe(icon.source === 'socrates-outline' ? 'none' : ink);
      expect(icon.decorative).toBe('true');
      expect(icon.focusable).toBe('false');
      expect(icon.fits).toBe(true);
    }
    await page.locator('#sidebarCloseBtn').click();
    await page.locator('#composerToolsBtn').click();
    await expect(page.locator('#composerToolsMenu')).toBeVisible();
    for (const action of [
      'camera',
      'photos',
      'upload',
      'createImage',
      'webSearch',
      'extensiveThinking',
    ]) {
      if (action === 'extensiveThinking') {
        await page.locator('#composerToolsMenu .composer-tools-more').click();
      }
      const glyph = page.locator(
        `.composer-tools-mobile-items [data-composer-action="${action}"] :is(.composer-tools-icon, .composer-tools-tile-icon) svg`,
      );
      await expect(glyph).toBeVisible();
      await expect(glyph).toHaveAttribute('viewBox', '0 0 24 24');
      if (action === 'createImage') {
        // This is Socrates' intentionally colored image-creation artwork.
        await expect(glyph.locator('circle')).toHaveAttribute(
          'fill',
          /--ui-composer-tool-image-sun/,
        );
        await expect(glyph.locator('rect')).toHaveAttribute('fill', /--ui-composer-tool-image-sky/);
      } else {
        await expect(glyph).toHaveAttribute('data-icon-source', 'openai-apps-sdk');
        await expect(glyph).toHaveAttribute('fill', 'currentColor');
        await expect(glyph).toHaveCSS('stroke', 'none');
      }
      await expect(glyph).toHaveAttribute('aria-hidden', 'true');
      await expect(glyph).toHaveAttribute('focusable', 'false');
      const fits = await glyph.evaluate((svg) => {
        const box = svg.getBBox();
        return box.x >= 0 && box.y >= 0 && box.x + box.width <= 24 && box.y + box.height <= 24;
      });
      expect(fits).toBe(true);
    }
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('#composerToolsBtn')).toBeFocused();
  });
}

test('desktop workflows use the registered glyph renderer and an 18px footprint', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAuthedApp(page);
  await gotoAndSettle(page);
  await waitForAppShell(page);
  await page.locator('#composerToolsBtn').click();
  const menu = page.locator('#composerToolsMenu .composer-tools-desktop-items');
  for (const action of [
    'upload',
    'webSearch',
    'deepResearch',
    'createImage',
    'write',
    'createSite',
    'exam',
    'skills',
    'analyze',
    'studyOutline',
  ]) {
    if (action === 'write') await page.locator('#composerToolsMenu .composer-tools-more').click();
    const svg = menu.locator(`[data-composer-action="${action}"] .composer-tools-icon > svg`);
    await expect(svg).toHaveAttribute('data-icon-source', 'openai-apps-sdk');
    await expect(svg).toHaveAttribute('stroke', 'none');
    await expect(svg).toHaveAttribute('focusable', 'false');
    await expect(svg).toHaveCSS('width', '18px');
    await expect(svg).toHaveCSS('height', '18px');
  }
});
