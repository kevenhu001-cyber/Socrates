// e2e/composer-tools-compat.spec.mjs — Batch 3 of the React + TypeScript migration
// Spec: the Composer "+" tools menu, including disclosure state, dismissal,
// placement and action dispatch, is owned by React.

import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { completeFrame, textFrame } from './_chat-workbench.mjs';

test('Composer tools menu React mode hydrates #composerToolsMenu eagerly', async ({ page }) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);
  expect(await page.evaluate(() => 'openMediaPicker' in window)).toBe(false);
  expect(await page.evaluate(() => '__socratesExtensionDispatch' in window)).toBe(false);

  // Eager creation: the menu element exists at boot without a DOM sentinel.
  const menu = page.locator('#composerToolsMenu');
  await expect(menu).toBeAttached();
  await expect(menu).not.toHaveAttribute('data-mounted-by', /.+/);
  await expect(menu).toHaveClass(/hidden/);

  const desktopActions = menu.locator('.composer-tools-desktop-items [data-composer-action]');
  const mobileActions = menu.locator('.composer-tools-mobile-items [data-composer-action]');
  const actionKeys = (items) =>
    items.evaluateAll((elements) => elements.map((el) => el.dataset.composerAction));
  expect(await actionKeys(desktopActions)).toEqual([
    'upload',
    'webSearch',
    'createImage',
    'deepResearch',
  ]);
  await expect(mobileActions).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(desktopActions).toHaveCount(0);
  await expect(mobileActions).toHaveCount(8);
  expect(await actionKeys(mobileActions)).toEqual([
    'photos',
    'upload',
    'libraryAttachment',
    'createImage',
    'webSearch',
    'projectChat',
    'deepResearch',
    'camera',
  ]);
  const trigger = page.locator('#composerToolsBtn');
  await trigger.click();
  const more = menu.getByRole('menuitem', { name: 'More tools' });
  const model = menu.getByRole('menuitem', { name: 'Model and reasoning' });
  const incognito = menu.getByRole('menuitemcheckbox', { name: 'Incognito chat' });
  await expect(model).toBeHidden();
  await expect(incognito).toBeHidden();
  await more.click();
  await expect(model).toBeVisible();
  await expect(incognito).toBeVisible();
  expect(await actionKeys(mobileActions)).toEqual([
    'studyOutline',
    'exam',
    'write',
    'analyze',
    'createSite',
    'extensiveThinking',
    'skills',
    'managePlugins',
  ]);
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('#composerToolsBtn').click();
  await menu.getByRole('menuitem', { name: 'More tools' }).click();
  expect(await actionKeys(desktopActions)).toEqual([
    'studyOutline',
    'exam',
    'write',
    'analyze',
    'createSite',
    'skills',
  ]);
});

test('Composer tools menu highlights the active template ahead of mode flags', async ({ page }) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.locator('#composerToolsBtn').click();
  await page.locator('#composerToolsMenu .composer-tools-more').click();
  await page
    .locator('#composerToolsMenu .composer-tools-desktop-items [data-composer-action="write"]')
    .click();
  await expect
    .poll(() => page.evaluate(() => window.__socratesTestState.activeTemplate()?.extensionKey))
    .toBe('write');
  expect(await page.evaluate(() => '_activeTemplate' in window)).toBe(false);
  await page.locator('#composerToolsBtn').click();

  const menu = page.locator('#composerToolsMenu .composer-tools-desktop-items');
  await expect(menu.locator('[data-composer-action="deepResearch"]')).not.toHaveClass(/is-active/);
  await page.locator('#composerToolsMenu .composer-tools-more').click();
  await expect(menu.locator('[data-composer-action="write"]')).toHaveClass(/is-active/);
});

test('Composer tools menu opens and dismisses from React controls', async ({ page }) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  const trigger = page.locator('#composerToolsBtn');
  await trigger.click();

  const menu = page.locator('#composerToolsMenu');
  await expect(menu).not.toHaveClass(/hidden/);
  await expect(menu).toHaveAccessibleName('Add to chat');
  await expect(
    menu.getByRole('menuitem', { name: 'Upload files', exact: true }),
  ).toHaveAccessibleDescription(/photos|images|PDF/i);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(menu).toHaveAttribute('data-mode', 'topic');
  const desktopItems = menu.locator('.composer-tools-desktop-items [data-composer-action]');
  await expect(desktopItems).toHaveCount(4);
  await expect(desktopItems.first()).toContainText('Upload files');
  await expect(desktopItems.filter({ hasText: 'Generate exam' })).toHaveCount(0);
  const card = await menu.evaluate((node) => ({
    width: Math.round(node.getBoundingClientRect().width),
    radius: getComputedStyle(node).borderTopLeftRadius,
    rowHeight: Math.round(
      node.querySelector('[data-composer-action="upload"]').getBoundingClientRect().height,
    ),
  }));
  expect(card.width).toBe(272);
  expect(card.radius).toBe('12px');
  expect(card.rowHeight).toBe(36);
  const more = menu.getByRole('menuitem', { name: 'More tools' });
  await more.click();
  await expect(desktopItems.filter({ hasText: 'Generate exam' })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await page.screenshot({
    path: 'test-results/visual-qa/composer-workflows-menu.png',
    fullPage: true,
  });

  // Clicking outside closes the menu and resets its active trigger.
  await page.locator('#sidebar').click({ position: { x: 5, y: 5 } });
  await expect(menu).toHaveClass(/hidden/);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

test('Composer tools menu items dispatch through legacy window.* actions', async ({ page }) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  // Capture calls to composeAction (write) and toggleExtensionByKey (exam).
  await page.evaluate(() => {
    window.__composerCalls = [];
    window.__socratesLegacy.composer.composeAction = () => window.__composerCalls.push('write');
    window.__socratesLegacy.composer.openAttachmentPicker = () =>
      window.__composerCalls.push('upload');
    window.__socratesLegacy.composer.toggleExtensionByKey = (key) =>
      window.__composerCalls.push(key);
    window.__socratesLegacy.navigation.openPromptTemplatesModal = () =>
      window.__composerCalls.push('skills');
  });

  // Open the menu from a live chat composer.
  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
  });
  await page.locator('#composerToolsBtn').click();
  const menu = page.locator('#composerToolsMenu');
  await expect(menu).not.toHaveClass(/hidden/);

  await menu.locator('.composer-tools-more').click();
  // Click the "write" item (React closes before dispatching the action).
  await page
    .locator('#composerToolsMenu .composer-tools-desktop-items [data-composer-action="write"]')
    .click();
  await expect(menu).toHaveClass(/hidden/);

  // Re-open and click the "exam" item.
  await page.locator('#composerToolsBtn').click();
  await expect(menu).not.toHaveClass(/hidden/);
  await menu.locator('.composer-tools-more').click();
  await page
    .locator('#composerToolsMenu .composer-tools-desktop-items [data-composer-action="exam"]')
    .click();
  await expect(menu).toHaveClass(/hidden/);

  const calls = await page.evaluate(() => window.__composerCalls);
  expect(calls).toContain('write');
  expect(calls).toContain('exam');
});

test('React composer selection activates the registered extension', async ({ page }) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);
  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
  });

  await page.locator('#composerToolsBtn').click();
  const menu = page.locator('#composerToolsMenu');
  await menu.locator('.composer-tools-more').click();
  await page
    .locator('#composerToolsMenu .composer-tools-desktop-items [data-composer-action="write"]')
    .click();
  await expect(menu).toHaveClass(/hidden/);
  await expect
    .poll(() => page.evaluate(() => window.__socratesTestState.activeTemplate()?.extensionKey))
    .toBe('write');
});

test('Composer tools menu React mode always loads (no ?react=1 flag needed)', async ({ page }) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  const menu = page.locator('#composerToolsMenu');
  await expect(menu).toBeAttached();
  await expect(menu).not.toHaveAttribute('data-mounted-by', /.+/);

  await expect(menu.locator('.composer-tools-desktop-items [data-composer-action]')).toHaveCount(4);
});

test('mobile plus menu opens without expanding the chat composer', async ({ page }) => {
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
  });

  const wrap = page.locator('#composerInputWrap');
  const plus = page.locator('#composerToolsBtn');
  const before = await wrap.boundingBox();
  expect(before).not.toBeNull();

  await plus.click();
  const menu = page.locator('#composerToolsMenu');
  await expect(menu).not.toHaveClass(/hidden/);
  const after = await wrap.boundingBox();
  expect(after).not.toBeNull();

  expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(2);
  await expect(plus).toBeFocused();
  await expect(wrap).not.toHaveCSS('min-height', '116px');

  const mobileMenuStyle = await menu.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      border: style.borderTopWidth,
      shadow: style.boxShadow,
      radius: style.borderTopLeftRadius,
      bottomRadius: style.borderBottomLeftRadius,
    };
  });
  expect(mobileMenuStyle.background).not.toBe('rgba(0, 0, 0, 0)');
  expect(mobileMenuStyle.border).toBe('1px');
  expect(mobileMenuStyle.shadow).not.toBe('none');
  expect(mobileMenuStyle.radius).toBe('20px');
  expect(mobileMenuStyle.bottomRadius).toBe('20px');
  await menu.evaluate((element) => Promise.all(element.getAnimations().map((a) => a.finished)));
  const sheetBox = await menu.boundingBox();
  // 2026-11-30 phone reference: flat sheet flush with [data-composer-frame],
  // ending 4px above the actual composer capsule.
  const frame = await wrap.locator('[data-composer-frame]').boundingBox();
  expect(Math.abs(sheetBox.x - frame.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(sheetBox.width - frame.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(frame.y - sheetBox.y - sheetBox.height - 4)).toBeLessThanOrEqual(1);
  const rows = await menu.locator('.composer-tools-row-item').evaluateAll((items) =>
    items.map((item) => {
      const { x, y, width, height } = item.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );
  expect(rows.every((row) => row.height === 40 && row.width >= 44)).toBe(true);
  expect(rows.every((row) => Math.abs(row.x - rows[0].x) <= 1)).toBe(true);
  expect(rows.every((row, i) => !i || row.y > rows[i - 1].y)).toBe(true);
  await expect(
    menu.locator('[data-composer-action="libraryAttachment"] .composer-tools-row-subtitle'),
  ).toBeVisible();
  const photos = menu.locator('.composer-tools-mobile-items [data-composer-action="photos"]');
  await expect(photos).toHaveAccessibleName(/photos/i);
  expect(sheetBox.height).toBeLessThanOrEqual(844 * 0.53 + 1);
  await expect(menu.getByRole('menuitem', { name: 'More tools' })).toBeVisible();
  await expect(page.locator('.composer-tools-backdrop')).toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  );
  await page.screenshot({
    path: 'test-results/visual-qa/composer-workflows-menu-mobile.png',
    fullPage: true,
  });
});

test('mobile add menu keeps reference accents on icons, not on utility labels', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('socrates-theme', 'dark'));
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  const menu = page.locator('#composerToolsMenu');
  const color = (action) =>
    menu.locator(`[data-composer-action="${action}"] .composer-tools-row-icon`);
  const canvas = page.locator('body');
  const frame = page.locator('#topicSetup [data-composer-frame]');
  await expect(canvas).toHaveCSS('background-color', 'rgb(14, 14, 14)');
  await expect(frame).toHaveCSS('background-color', 'rgb(33, 33, 33)');
  await page.locator('#composerToolsBtn').click();
  await expect(menu).toHaveCSS('background-color', 'rgb(33, 33, 33)');
  await expect(color('webSearch')).toHaveCSS('color', 'rgb(96, 204, 244)');
  await expect(color('deepResearch')).toHaveCSS('color', 'rgb(97, 167, 250)');
  await expect(color('createImage').locator('rect')).toHaveCSS('fill', 'rgb(112, 203, 245)');
  await expect(color('createImage').locator('path')).toHaveCSS('fill', 'rgb(248, 220, 143)');
  await expect(color('photos')).toHaveCSS(
    'color',
    await color('upload').evaluate((el) => getComputedStyle(el).color),
  );
  await expect(
    menu.locator('[data-composer-action="webSearch"] .composer-tools-row-title'),
  ).toHaveCSS(
    'color',
    await menu
      .locator('[data-composer-action="photos"] .composer-tools-row-title')
      .evaluate((el) => getComputedStyle(el).color),
  );
  await page.emulateMedia({ forcedColors: 'active' });
  const utilityColor = await color('upload').evaluate((el) => getComputedStyle(el).color);
  await expect(color('webSearch')).toHaveCSS('color', utilityColor);
});

test('mobile photo action uses the typed composer media picker', async ({ page }) => {
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
    window.__mediaPickerCalls = [];
    window.__socratesLegacy.composer.openMediaPicker = (kind) =>
      window.__mediaPickerCalls.push(kind);
  });
  await page.locator('#composerToolsBtn').click();
  const photos = page.locator(
    '#composerToolsMenu .composer-tools-mobile-items [data-composer-action="photos"]',
  );
  await expect(photos).toBeVisible();
  await photos.click();
  await expect.poll(() => page.evaluate(() => window.__mediaPickerCalls)).toEqual(['photos']);
});

test('desktop workflow selection embeds a themed token in the editable content', async ({
  page,
}) => {
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  const plus = page.locator('#composerToolsBtn');
  expect(await plus.count()).toBe(1);
  await plus.click();

  const menu = page.locator('#composerToolsMenu');
  await menu.locator('.composer-tools-more').click();
  const write = menu.locator('.composer-tools-desktop-items [data-composer-action="write"]');
  expect(await write.count()).toBe(1);
  await write.click();

  await expect(menu).toHaveClass(/hidden/);
  const editor = page.locator('#composerRoot .rich-composer-editor');
  const token = editor.locator('.composer-extension-token');
  await expect(token).toBeVisible();
  const tokenBox = await token.boundingBox();
  expect(tokenBox).not.toBeNull();
  expect(tokenBox.height).toBeGreaterThanOrEqual(18);
  await expect(token.locator('.composer-extension-token-icon')).toHaveCSS('color', /rgb/);
  await expect(token.locator('.composer-extension-token-label')).toHaveCSS('color', /rgb/);
  // The workflow token is an inline node inside the editable content.
  expect(
    await token.evaluate((element) =>
      element.closest('.rich-composer-editor')?.getAttribute('contenteditable'),
    ),
  ).toBe('true');
  // Dismissing the token clears the workflow itself, not just its styling.
  await token.locator('.composer-extension-token-remove').click();
  await expect(editor.locator('.composer-extension-token')).toHaveCount(0);
  await expect(editor).toHaveText('');
  await plus.click();
  await menu.locator('.composer-tools-more').click();
  await menu.locator('.composer-tools-desktop-items [data-composer-action="write"]').click();

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
  });
  const chatEditor = page.locator('#composerRoot .rich-composer-editor');
  const chatToken = chatEditor.locator('.composer-extension-token');
  await expect(chatToken).toBeVisible();
  expect(
    await chatToken.evaluate((element) =>
      element.closest('.rich-composer-editor')?.getAttribute('contenteditable'),
    ),
  ).toBe('true');
  await page.screenshot({
    path: 'test-results/visual-qa/composer-workflow-selected-desktop.png',
    fullPage: true,
  });
});

test('composer plus menu lists only connected plugins', async ({ page }) => {
  await mockAuthedApp(page);
  await page.route(/\/api\/(v2\/)?project-connectors(\?|$)/, (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        mode: 'oomol-project-connector',
        configured: true,
        connectors: [
          {
            id: 'github',
            name: 'GitHub',
            description: 'Repos.',
            capabilities: ['Repos'],
            authType: 'oauth',
            configured: true,
            connection: { status: 'connected' },
          },
          {
            id: 'notion',
            name: 'Notion',
            description: 'Pages.',
            capabilities: ['Pages'],
            authType: 'oauth',
            configured: true,
            connection: null,
          },
        ],
      }),
    });
  });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.locator('#composerToolsBtn').click();
  const menu = page.locator('#composerToolsMenu');
  await expect(menu).toBeVisible();

  await menu.locator('.composer-tools-more').click();

  // Connected plugin present; unconfigured plugin absent entirely.
  const github = menu.locator('[data-composer-plugin="github"]');
  await expect(github).toBeVisible();
  await expect(github.locator('.composer-plugin-mark svg')).toHaveCount(1);
  await expect(menu.locator('[data-composer-plugin="notion"]')).toHaveCount(0);

  // The row toggles the plugin selection and shows the check affordance.
  await github.click();
  await expect(github).toHaveClass(/is-selected/);
  await expect(github.locator('.composer-tools-check')).toHaveCount(1);
  await expect(github).toHaveAttribute('role', 'menuitemcheckbox');
  await expect(github).toHaveAttribute('aria-checked', 'true');
  const remove = page.locator('.composer-plugin-chip-remove');
  await expect(remove).toHaveAttribute('aria-label', 'Remove GitHub');
  await page.evaluate(() => window.__socratesLegacy.profile.setLang('zh'));
  await expect(github).toHaveAttribute('aria-label', 'GitHub：已添加');
  await expect(remove).toHaveAttribute('aria-label', '移除 GitHub');
  await page.evaluate(() => window.__socratesLegacy.profile.setLang('en'));
  await expect(remove).toHaveAttribute('aria-label', 'Remove GitHub');
});

test('composer plugin catalog exposes a retry after a failed request', async ({ page }) => {
  await mockAuthedApp(page);
  let requestCount = 0;
  await page.route(/\/api\/(?:v2\/)?project-connectors(?:\?|$)/, async (route) => {
    requestCount += 1;
    if (requestCount === 1) {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'offline' }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        configured: true,
        connectors: [
          {
            id: 'github',
            name: 'GitHub',
            description: 'Repository context.',
            capabilities: ['Repositories'],
            authType: 'oauth',
            configured: true,
            connection: { status: 'connected' },
          },
        ],
      }),
    });
  });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);
  await page.locator('#composerToolsBtn').click();

  const menu = page.locator('#composerToolsMenu');
  await menu.locator('.composer-tools-more').click();
  await expect(menu.locator('.composer-tools-plugin-state')).toContainText(
    /could not be loaded|加载失败/,
  );
  const retry = menu.getByRole('menuitem', { name: /Try again|重试/ });
  await expect(retry).toHaveAttribute('data-ui-variant', 'outline');
  await expect(retry).toHaveCSS('border-radius', '999px');
  await retry.click();
  await expect(menu.locator('[data-composer-plugin="github"]')).toBeVisible();
  expect(requestCount).toBe(2);
});

test('a pending plugin retry survives closing and reopening the tools menu', async ({ page }) => {
  await mockAuthedApp(page);
  let requestCount = 0;
  let releaseRetry;
  const retryGate = new Promise((resolve) => {
    releaseRetry = resolve;
  });
  await page.route(/\/api\/(?:v2\/)?project-connectors(?:\?|$)/, async (route) => {
    requestCount += 1;
    if (requestCount === 1) {
      await route.fulfill({ status: 503, json: { error: 'offline' } });
      return;
    }
    await retryGate;
    await route.fulfill({
      json: {
        configured: true,
        connectors: [{ id: 'github', name: 'GitHub', connection: { status: 'connected' } }],
      },
    });
  });
  try {
    await gotoAndSettle(page, '/');
    await waitForAppShell(page);
    const trigger = page.locator('#composerToolsBtn');
    const menu = page.locator('#composerToolsMenu');
    await trigger.click();
    await menu.locator('.composer-tools-more').click();
    await menu.getByRole('menuitem', { name: /Try again|重试/ }).click();
    await expect.poll(() => requestCount).toBe(2);
    await trigger.click();
    await expect(menu).toBeHidden();
    await trigger.click();
    await menu.locator('.composer-tools-more').click();
    await expect(menu.locator('.composer-tools-plugin-state')).toContainText(
      /Loading connected apps|正在加载/,
    );
    releaseRetry();
    await expect(menu.locator('[data-composer-plugin="github"]')).toBeVisible();
    expect(requestCount).toBe(2);
  } finally {
    releaseRetry();
  }
});

test('compact menu supports keyboard navigation and returns focus on Escape', async ({ page }) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  const trigger = page.locator('#composerToolsBtn');
  await trigger.click();
  const rows = page.locator(
    '#composerToolsMenu .composer-tools-desktop-items [data-composer-action]',
  );
  await page.keyboard.press('ArrowDown');
  await expect(rows.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(rows.first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#composerToolsMenu')).toBeHidden();
  await expect(page.locator('#composerToolsMenu')).toHaveAttribute('inert', '');
  await expect(trigger).toBeFocused();
});

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`mobile menu animates from the composer without blocking the next click (${reducedMotion})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 390, height: 844 });
    await mockAuthedApp(page);
    await gotoAndSettle(page, '/');
    await waitForAppShell(page);
    const trigger = page.locator('#composerToolsBtn');
    const menu = page.locator('#composerToolsMenu');
    const frame = page.locator('#topicSetup [data-composer-frame]');
    const before = await frame.boundingBox();
    await trigger.click();
    await expect(menu).toHaveAttribute('data-menu-side', 'sheet');
    await expect(menu).toHaveCSS(
      'transition-property',
      reducedMotion === 'reduce' ? 'none' : 'opacity, transform, display',
    );
    await expect(menu).toHaveCSS('opacity', '1');
    await menu.evaluate((el) =>
      Promise.allSettled(el.getAnimations().map((animation) => animation.finished)),
    );
    const openBox = await menu.boundingBox();
    expect(await frame.boundingBox()).toEqual(before);
    expect(Math.abs(before.y - openBox.y - openBox.height - 4)).toBeLessThanOrEqual(1);
    const more = menu.getByRole('menuitem', { name: 'More tools' });
    await more.click();
    const pane = menu.locator('.composer-tools-view');
    await expect(pane).toHaveAttribute('data-pane-transition', 'forward');
    await expect(pane).toHaveCSS(
      'transition-property',
      reducedMotion === 'reduce' ? 'none' : 'opacity, transform',
    );
    await expect(menu.getByRole('menuitem', { name: 'Back to tools' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(pane).toHaveAttribute('data-pane-transition', 'back');
    await expect(more).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveAttribute('inert', '');
    await expect(menu).toHaveCSS('pointer-events', 'none');
    // A quick second tap is not swallowed by the old fading panel.
    await trigger.click();
    await expect(menu).toHaveAttribute('aria-hidden', 'false');
    await expect(pane).not.toHaveAttribute('data-pane-transition', /.+/);
    await expect(menu.getByRole('menuitem', { name: 'Photos' })).toHaveCount(1);
    expect(await frame.boundingBox()).toEqual(before);
  });
}

test('study outline sets a real workflow without replacing or sending the draft', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAuthedApp(page);
  const sent = [];
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({
      contentType: 'text/event-stream',
      body: textFrame('复习提纲：先区分固定端和自由端。') + completeFrame(),
    });
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  const input = page.locator('#composerRoot .rich-composer-editor');
  await input.fill('复习弦振动的边界条件');
  await page.locator('#composerToolsBtn').click();
  const menu = page.locator('#composerToolsMenu');
  await menu.getByRole('menuitem', { name: 'More tools' }).click();
  const study = menu.getByRole('group', { name: 'Study', exact: true });
  await expect(study.getByRole('menuitem')).toHaveCount(2);
  await expect(
    menu.locator('[data-composer-action="explore"], [data-composer-action="wechatFiles"]'),
  ).toHaveCount(0);
  await study.getByRole('menuitem', { name: 'Study outline', exact: true }).click();
  await expect(input).toContainText('复习弦振动的边界条件');
  await expect(page.locator('#topicSetup')).toBeVisible();
  const template = await page.evaluate(() => window.__socratesTestState.activeTemplate());
  expect(template.extensionKey).toBe('studyOutline');
  expect(template.systemPrompt).toContain('answer key after the questions');
  expect(sent).toHaveLength(0);

  await page.locator('#composerPrimaryBtn').click();
  await expect.poll(() => sent.length).toBe(1);
  const system = sent[0].messages.find(
    (message) =>
      message.role === 'system' && message.content.startsWith('[template:tpl-studyOutline]'),
  );
  expect(system.content).toContain('answer key after the questions');
  await expect(
    page.locator('#msgList').getByText('复习提纲：先区分固定端和自由端。', { exact: true }),
  ).toBeVisible();
});

for (const colorScheme of ['dark', 'light']) {
  test(`quiet keyboard focus stays visible without a blue frame (${colorScheme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.addInitScript((mode) => localStorage.setItem('socrates-theme', mode), colorScheme);
    await mockAuthedApp(page);
    await gotoAndSettle(page, '/');
    await waitForAppShell(page);
    await page.locator('#composerToolsBtn').click();
    const item = page.locator('#composerToolsMenu [data-composer-action="upload"]');
    await page.keyboard.press('Home');
    await expect(item).toBeFocused();
    const colors = await item.evaluate((el) =>
      getComputedStyle(el).boxShadow.match(/rgba?\([^)]*\)/g),
    );
    expect(colors.length).toBeGreaterThan(0);
    for (const paint of colors) {
      const [r, g, b] = paint
        .match(/[.\d]+/g)
        .slice(0, 3)
        .map(Number);
      expect(r).toBe(g);
      expect(g).toBe(b);
    }
  });
}

test('attachment menu arrows reach Back and Close and outside focus is preserved', async ({
  page,
}) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  const trigger = page.locator('#composerToolsBtn');
  const menu = page.getByRole('menu', { name: 'Add to chat' });
  await trigger.focus();
  await trigger.press('Enter');
  const close = menu.getByRole('menuitem', { name: 'Close' });
  const more = menu.getByRole('menuitem', { name: 'More tools' });
  await expect(close).toBeFocused();
  await page.keyboard.press('End');
  await expect(close).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(more).toBeFocused();
  await page.keyboard.press('Enter');
  const secondary = page.getByRole('menu', { name: 'More tools' });
  const back = secondary.getByRole('menuitem', { name: 'Back to tools' });
  await expect(back).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(secondary.getByRole('menuitem', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(back).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();

  await trigger.press('Enter');
  await expect(close).toBeFocused();
  const editor = page.locator('#composerRoot .rich-composer-editor');
  await editor.focus();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(editor).toBeFocused();
});
