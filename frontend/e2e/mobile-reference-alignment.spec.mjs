import { test } from './_state-fixture.mjs';
import { expect } from '@playwright/test';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { rgbChannels } from './_lib.mjs';

const SESSION = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  title: '分析与学习计划',
  topic: '分析与学习计划',
  mode: 'chat',
  updatedAt: '2026-11-01T12:00:00Z',
};
const FILES = [
  {
    id: 'reference-image',
    name: 'chart-1(2).png',
    kind: 'image',
    size: 1024,
    uploadedAt: '2026-11-01T12:00:00Z',
  },
  {
    id: 'reference-doc',
    name: 'research-synthesis.md',
    kind: 'text',
    size: 2048,
    uploadedAt: '2026-11-01T12:00:00Z',
  },
];

async function openNav(page, id) {
  const mobileRail = {
    navNew: 'sidebarRailHome',
    navLibrary: 'sidebarRailLibrary',
    navScheduled: 'sidebarRailScheduled',
    navPlugins: 'sidebarRailPlugins',
  }[id];
  if (mobileRail && (await page.evaluate(() => innerWidth <= 768))) {
    if (await page.locator('#sidebar').evaluate((node) => node.classList.contains('collapsed'))) {
      await page
        .locator('#sidebarOpenBtn:visible, .ui-page-sidebar-toggle:visible')
        .first()
        .click();
      await expect(page.locator('#sidebar')).not.toHaveClass(/collapsed/);
    }
    await page.locator(`#${mobileRail}`).click();
    return;
  }
  await page.evaluate((id) => document.getElementById(id)?.click(), id);
}

async function assertNoOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

for (const mode of ['dark', 'light']) {
  test(`${mode}: reference phone surfaces retain density, hierarchy and usable controls`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 769 });
    await mockAuthedApp(page, { lang: 'zh' });
    await page.addInitScript((theme) => localStorage.setItem('socrates-theme', theme), mode);
    await page.route(/\/api\/(?:v2\/)?sessions(?:\?|$)/, (route) =>
      route.fulfill({ json: { sessions: [SESSION] } }),
    );
    await page.route(/\/api\/(?:v2\/)?files(?:\?|$)/, (route) =>
      route.fulfill({ json: { files: FILES, hasMore: false } }),
    );
    await page.goto('/');
    await waitForAppShell(page);
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
    await page.evaluate(async () => {
      await document.fonts.ready;
    });

    const frame = page.locator('#composerInputWrap [data-composer-frame]');
    await expect(frame).toBeVisible();
    const frameStyle = await frame.evaluate((el) => {
      const css = getComputedStyle(el);
      return { background: css.backgroundColor, radius: css.borderTopLeftRadius };
    });
    /* Sampled field tone and a stable 28px corner on the two-row composer. */
    expect(rgbChannels(frameStyle.background)).toEqual(
      mode === 'dark' ? [33, 33, 33] : [244, 244, 244],
    );
    expect(frameStyle.radius).toBe('28px');
    const composerBox = await page.locator('#composerInputWrap').boundingBox();
    expect(composerBox.x).toBe(16);
    expect(composerBox.width).toBe(358);
    /* The two-row composer remains the same height before and after focus. */
    expect(composerBox.height).toBe(86);
    expect(Math.round(769 - composerBox.y - composerBox.height)).toBe(24);
    /* The landing shortcut rail and the phone suggestion line were removed
       on 2026-11-16; the composer is the last thing on the landing now. */
    await expect(page.locator('#topicTitle')).toBeVisible();
    await expect(page.locator('#homeHero img')).toHaveCount(0);
    const hero = page.locator('#homeHero');
    const fullHeight = (await hero.boundingBox()).height;
    await page.evaluate(() =>
      document.documentElement.style.setProperty('--keyboard-inset', '300px'),
    );
    await expect(page.locator('#topicTitle')).toBeInViewport();
    await expect.poll(async () => (await hero.boundingBox()).height).toBeLessThan(fullHeight);
    const [greetingBox, liftedComposer] = await Promise.all([
      page.locator('#topicTitle').boundingBox(),
      page.locator('#composerInputWrap').boundingBox(),
    ]);
    expect(greetingBox.y + greetingBox.height).toBeLessThan(liftedComposer.y);
    await page.evaluate(() => document.documentElement.style.removeProperty('--keyboard-inset'));
    await assertNoOverflow(page);
    await page.screenshot({
      path: `test-results/reference-alignment-${encodeURIComponent(mode)}-home.png`,
    });
    const editor = page.locator('#composerRoot .rich-composer-editor');
    await editor.fill('恢复主操作对比');
    await expect
      .poll(async () =>
        rgbChannels(
          await page
            .locator('#composerPrimaryBtn')
            .evaluate((el) => getComputedStyle(el).backgroundColor),
        ),
      )
      /* 11-26 / 11-29 references: a draft lights the send disc action blue. */
      .toEqual(mode === 'dark' ? [59, 111, 214] : [61, 102, 192]);
    await page.screenshot({
      path: `test-results/reference-alignment-${encodeURIComponent(mode)}-color-action.png`,
    });
    await editor.fill('');

    await page.locator('#sidebarOpenBtn').click();
    await expect
      .poll(async () => Math.round((await page.locator('#sidebar').boundingBox()).x))
      .toBe(0);
    const drawer = page.locator('#sidebar');
    const width = (await drawer.boundingBox()).width;
    expect(width).toBe(326);
    const rail = await page.locator('#sidebarMobileRailRoot').boundingBox();
    const panel = await page.locator('.sidebar-inner').boundingBox();
    expect(rail).toMatchObject({ x: 0, width: 50 });
    expect(panel).toMatchObject({ x: 50, width: 275 });
    const searchRow = page.locator('#sidebarSearchRow');
    /* Phones commit the row with display: none so the recents list never
       resizes frame by frame while the drawer opens. */
    await expect(searchRow).toBeHidden();
    await page.locator('#sidebarSearchBtn').click();
    await expect(searchRow).toBeVisible();
    await expect(page.locator('#sidebarSearch')).toBeVisible();
    await page.locator('#sidebarSearchBtn').click();
    await expect(searchRow).toBeHidden();
    const panelRows = await page
      .locator('#sidebarNav .sidebar-nav-btn:visible')
      .evaluateAll((nodes) => nodes.map((node) => node.id));
    expect(panelRows).toEqual(['navNew', 'navProjects']);
    const railIds = await page
      .locator('#sidebarMobileRailRoot nav button')
      .evaluateAll((nodes) => nodes.map((node) => node.id));
    expect(railIds).toEqual([
      'sidebarRailClose',
      'sidebarRailHome',
      'sidebarRailLibrary',
      'sidebarRailScheduled',
      'sidebarRailPlugins',
      'sidebarRailMore',
    ]);
    const recent = page.locator('.recent-item').filter({ hasText: SESSION.title });
    await expect(recent).toBeVisible();
    expect((await recent.boundingBox()).height).toBe(36);
    await expect(recent.locator('.recent-item-glyph')).toBeHidden();
    await expect(page.locator('.sidebar-logo [data-part="brand-name"]')).toBeVisible();
    await expect(page.locator('#sidebarCloseBtn')).toBeVisible();
    await expect(page.locator('#sidebarRailClose')).toBeVisible();
    await expect(page.locator('#sidebarFooter')).toBeHidden();
    const account = page.locator('#sidebarMobileRailRoot .sidebar-account-trigger');
    await expect(account).toBeInViewport();
    expect((await account.locator('.user-avatar').boundingBox()).width).toBe(24);
    await page.screenshot({
      path: `test-results/reference-alignment-${encodeURIComponent(mode)}-drawer.png`,
    });
    await recent.locator('.recent-item-overflow').click();
    const menu = page.locator('.recent-item-menu');
    await expect(menu).toBeInViewport();
    const menuRadius = await menu.evaluate((el) =>
      getComputedStyle(el).getPropertyValue('--ui-radius-xl').trim(),
    );
    await expect(menu).toHaveCSS('border-radius', menuRadius);
    await page.screenshot({
      path: `test-results/reference-alignment-${encodeURIComponent(mode)}-session-menu.png`,
    });
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    await page.keyboard.press('Control+k');
    await expect(page.locator('#cmdKOverlay')).toBeVisible();
    await expect(page.locator('#sidebar')).not.toHaveClass(/collapsed/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#cmdKOverlay')).toBeHidden();
    await account.click();
    await page.locator('.sidebar-account-menu').getByRole('menuitem', { name: '设置' }).click();
    const settings = page.locator('#settingsPage');
    await expect(settings).toBeVisible();
    const title = await settings.locator('#settingsTitle').boundingBox();
    expect(title.x + title.width / 2).toBeCloseTo(195, 0);
    await expect(settings.locator('.settings-index-identity')).toContainText('smoke@example.test');
    await expect(settings.locator('.settings-index-group')).toHaveCount(3);
    const appearance = settings.getByRole('radiogroup', { name: '颜色模式' });
    await expect(appearance.getByRole('radio')).toHaveCount(3);
    await page.screenshot({
      path: `test-results/reference-alignment-${encodeURIComponent(mode)}-settings.png`,
    });
    const nextMode = mode === 'light' ? 'dark' : 'light';
    const nextTheme = appearance.getByRole('radio', {
      name: nextMode === 'light' ? '浅色' : '深色',
    });
    await nextTheme.click();
    await expect(nextTheme).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-mode', nextMode);
    await page.emulateMedia({ colorScheme: mode });
    const systemTheme = appearance.getByRole('radio', { name: '跟随系统' });
    await systemTheme.click();
    await expect(systemTheme).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'system');
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
    await settings.getByRole('button', { name: '搜索设置' }).click();
    const settingsSearch = settings.getByRole('searchbox');
    await expect(settingsSearch).toBeFocused();
    await settingsSearch.fill('连接');
    await expect(settings.locator('.settings-nav [data-section]:visible')).toHaveCount(1);
    await settings.locator('[data-section=apps]').click();
    await expect(settings.locator('.settings-pane:visible h2')).toHaveText('应用与连接');
    await settings.locator('#settingsMobileBack').click();
    await expect(settingsSearch).toHaveValue('连接');
    await settings.locator('#settingsCloseBtn').click();
    await expect(settings).toBeHidden();

    await openNav(page, 'navPlugins');
    await expect(page.locator('.plugin-directory')).toBeVisible();
    await expect(page.locator('#topModelSwitcher')).toBeHidden();
    /* 2026-11-29 reference: 36px outlined search pill. */
    expect((await page.locator('.plugin-directory-search').boundingBox()).height).toBeCloseTo(
      36,
      1,
    );
    await expect(page.locator('.plugin-directory-search input')).toHaveCSS('font-size', '16px');
    await page.screenshot({
      path: `test-results/reference-alignment-${encodeURIComponent(mode)}-plugins.png`,
    });

    await openNav(page, 'navLibrary');
    await expect(page.locator('.library-row')).toHaveCount(FILES.length);
    const selectedView = page.locator(
      '.ui-page-view-toggle [data-slot="toggle-group-item"][aria-checked="true"]',
    );
    expect(await selectedView.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('999px');
    const primary = page.locator('.library-new-pill');
    await expect(primary).toHaveAttribute('aria-expanded', 'false');
    await primary.click();
    await expect(primary).toHaveAttribute('aria-expanded', 'true');
    const upload = page.getByRole('menuitem', { name: '上传文件' });
    await expect(upload).toBeInViewport();
    await primary.click();
    await expect(upload).toBeHidden();
    await page.mouse.move(385, 5);
    await assertNoOverflow(page);
    await page.screenshot({
      path: `test-results/reference-alignment-${encodeURIComponent(mode)}-library.png`,
    });

    await page.setViewportSize({ width: 320, height: 568 });
    const search = await page.locator('.library-search-pill').boundingBox();
    expect(search.width).toBeGreaterThanOrEqual(130);
    expect(search.x + search.width).toBeLessThanOrEqual(304);
    await assertNoOverflow(page);
    await page.screenshot({
      path: `test-results/reference-alignment-${encodeURIComponent(mode)}-library-320.png`,
    });
    await page.locator('.library-directory .ui-page-sidebar-toggle').click();
    await page.locator('#sidebarNav #navNew').click();
    await expect(page.locator('#sidebar')).toHaveClass(/collapsed/);
    await expect(page.locator('.library-row').first()).toBeHidden();
    await expect(page.locator('#topicTitle')).toBeVisible();

    // The phone cleanup must not remove desktop entry points.
    await page.setViewportSize({ width: 1440, height: 900 });
    await openNav(page, 'navNew');
    /* The landing entries under the composer were removed on 2026-11-16;
       going back to a new chat now lands on the greeting plus the composer. */
    await expect(page.locator('#topicTitle')).toBeVisible();
    await page.evaluate(() => {
      if (document.getElementById('sidebar')?.classList.contains('collapsed'))
        window.__socratesTestState.actions.toggleSidebar();
    });
    await expect(page.locator('.sidebar-logo [data-part="brand-name"]')).toBeVisible();
    await assertNoOverflow(page);
  });
}
