import { test } from './_state-fixture.mjs';
import { expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

test('mobile drawer search focuses immediately and Escape restores focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  const drawer = page.locator('#sidebar');
  const opener = page.locator('#sidebarOpenBtn');
  const searchButton = page.locator('#sidebarSearchBtn');
  const search = page.locator('#sidebarSearch');

  await expect(drawer).toHaveAttribute('inert', '');
  await opener.press('Enter');
  await expect(page.locator('#sidebarCloseBtn')).toBeFocused();
  await expect(drawer).not.toHaveAttribute('inert', '');

  const focusDuringClick = await searchButton.evaluate((button) => {
    button.click();
    return document.activeElement?.id;
  });
  expect(focusDuringClick).toBe('sidebarSearch');
  await search.fill('calculus');
  await search.press('Escape');
  await expect(search).toBeHidden();
  const searchRowHeight = await drawer
    .locator('.sidebar-search-row')
    .evaluate((row) => row.getBoundingClientRect().height);
  expect(searchRowHeight).toBe(0);
  await expect(searchButton).toBeFocused();
  await searchButton.press('Escape');
  await expect(drawer).toHaveAttribute('inert', '');
  await expect(opener).toBeFocused();

  await opener.click();
  const backdrop = page.locator('#sidebarBackdrop');
  await expect(backdrop).toHaveClass(/show/);
  await backdrop.click({ position: { x: 375, y: 400 } });
  await expect(drawer).toHaveAttribute('inert', '');
  await expect(opener).toBeFocused();
});

test('mobile drawer traps Tab and Escape closes a click-opened drawer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  const drawer = page.locator('#sidebar');
  const opener = page.locator('#sidebarOpenBtn');
  const backdrop = page.locator('#sidebarBackdrop');

  await expect(drawer).toHaveAttribute('inert', '');
  await opener.click();
  await expect(backdrop).toHaveClass(/show/);

  /* A click-opened drawer leaves focus on the opener, outside the panel. */
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveAttribute('inert', '');
  await expect(opener).toBeFocused();

  await opener.click();
  await expect(backdrop).toHaveClass(/show/);
  await page.keyboard.press('Tab');
  expect(
    await page.evaluate(() => document.getElementById('sidebar')?.contains(document.activeElement)),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveAttribute('inert', '');
  await expect(opener).toBeFocused();
});

test('mobile conversation home matches the compact dark reference layout', async ({ page }) => {
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  await page.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    if (sidebar && !sidebar.classList.contains('collapsed'))
      window.__socratesTestState.actions.toggleSidebar?.();
  });
  await page.waitForTimeout(350);

  const leftButton = page.locator('#sidebarOpenBtn');
  const landingNewChat = page.locator('#mobileNewChatBtn');
  const composer = page.locator('#composerInputWrap');
  const editor = page.locator('#composerRoot .rich-composer-editor');

  /* The landing surface intentionally has no hardcoded prompt suggestions. */
  await expect(page.locator('.mobile-starter-prompt')).toHaveCount(0);
  await expect(page.locator('.home-ideas, .chat-suggestions, #topicQuickActions')).toHaveCount(0);
  await expect(leftButton).toBeVisible();
  await expect(landingNewChat).toBeHidden();
  await expect(composer).toBeVisible();

  const geometry = await page.evaluate(() => {
    const rect = (selector) => {
      const box = document.querySelector(selector)?.getBoundingClientRect();
      return box
        ? { x: box.x, y: box.y, width: box.width, height: box.height, bottom: box.bottom }
        : null;
    };
    return {
      left: rect('#sidebarOpenBtn'),
      composer: rect('#composerInputWrap'),
      frame: rect('[data-composer-frame]'),
      editorSlot: rect('[data-composer-slot="body"]'),
      tool: rect('#composerToolsBtn'),
      primary: rect('#composerMicBtn'),
      topicFontSize: parseFloat(
        getComputedStyle(document.querySelector('#composerRoot .rich-composer-editor')).fontSize,
      ),
      viewportHeight: window.innerHeight,
      /* .main is a transparent layout box; the painted surface is
         .main-content (the shell's canonical page colour). */
      background: getComputedStyle(document.querySelector('.main-content')).backgroundColor,
      pageToken: getComputedStyle(document.getElementById('appShell'))
        .getPropertyValue('--ui-bg-page')
        .trim(),
    };
  });

  /* The drawer opener is a 40px painted chip on the phone header; its
     pseudo-element hit slop reaches the 44px touch target without making
     the visible glyph larger than the reference. */
  expect(geometry.left?.width).toBe(40);
  expect(geometry.left?.height).toBe(40);
  expect(geometry.composer?.width).toBeGreaterThanOrEqual(320);
  /* The current phone target is a stable two-row frame, including idle. */
  expect(geometry.composer?.height).toBe(86);
  expect(geometry.frame?.height).toBe(86);
  expect(geometry.frame?.y).toBe(geometry.composer?.y);
  expect(geometry.editorSlot?.bottom).toBeLessThanOrEqual(geometry.tool?.y ?? 0);
  expect(geometry.tool?.y).toBe(geometry.primary?.y);
  expect(geometry.composer?.bottom).toBeLessThanOrEqual((geometry.viewportHeight ?? 844) - 16);
  /* The empty-state capsule pins to the bottom action band: its foot rests
     on the safe-area inset above the viewport bottom, not in the old
     centred band. */
  expect(geometry.composer?.bottom).toBeGreaterThanOrEqual((geometry.viewportHeight ?? 844) - 24);
  expect(geometry.topicFontSize).toBeGreaterThanOrEqual(16);
  expect(geometry.topicFontSize).toBeLessThanOrEqual(18);
  expect(geometry.composer?.y).toBeGreaterThan(550);
  /* The mobile canvas shares the sampled November page token with desktop. */
  expect(geometry.background).toBe('rgb(14, 14, 14)');
  expect(geometry.pageToken).toBe('#0e0e0e');

  /* Center the greeting in the live space above the bottom composer. */
  const centering = await page.evaluate(() => {
    const greet = document.querySelector('#topicTitle');
    const box = greet.getBoundingClientRect();
    const hero = document.getElementById('homeHero').getBoundingClientRect();
    return {
      x: box.x,
      width: box.width,
      centerY: box.top + box.height / 2,
      heroCenterY: hero.top + hero.height / 2,
      viewportWidth: window.innerWidth,
      textAlign: getComputedStyle(greet).textAlign,
      mark: getComputedStyle(greet, '::before').backgroundImage,
    };
  });
  expect(centering.textAlign).toBe('center');
  expect(centering.mark).toBe('none');
  /* ±1px slack covers browser sub-pixel rendering and any safe-area
     asymmetry on the top-bar that does not propagate into the
     greeting's parent flex column. */
  expect(
    Math.abs(centering.x + centering.width / 2 - centering.viewportWidth / 2),
  ).toBeLessThanOrEqual(1);
  expect(Math.abs(centering.centerY - centering.heroCenterY)).toBeLessThanOrEqual(1);

  await page.screenshot({
    path: 'test-results/mobile-home-reference-collapsed.png',
    fullPage: true,
  });

  /* Open the conversation action state without invoking the share API. */
  await page.evaluate(() => {
    document.body.dataset.conversationActive = 'true';
    window.__testShowConversationActions(true);
  });
  await expect(page.locator('#mobileConversationMore')).toBeVisible();
  await expect(page.locator('#findBtn')).toBeHidden();
  await expect(page.locator('#shareBtn')).toBeHidden();
  const headerVisual = await page.evaluate(() => {
    const measure = (selector) => {
      const el = document.querySelector(selector);
      const rect = el?.getBoundingClientRect();
      const style = el ? getComputedStyle(el) : null;
      return rect && style
        ? {
            x: rect.x,
            right: rect.right,
            width: rect.width,
            height: rect.height,
            borderStyle: style.borderStyle,
            borderWidth: style.borderWidth,
            background: style.backgroundColor,
          }
        : null;
    };
    return {
      sidebar: measure('#sidebarOpenBtn'),
      modelSwitcher: measure('#topModelSwitcher'),
      newChat: measure('#mobileNewChatBtn'),
      more: measure('#mobileConversationMore'),
      sidebarStatus: measure('.mobile-sidebar-status'),
      actionGroup: measure('.top-bar-right'),
      moreIcon: measure('#mobileConversationMore svg'),
    };
  });
  expect(headerVisual.sidebar?.width).toBe(40);
  expect(headerVisual.more?.width).toBe(44);
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const boxes = await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
      const switcher = rect('#topModelSwitcher');
      const newChat = rect('#mobileNewChatBtn');
      return {
        switcherRight: switcher.right,
        newChatLeft: newChat.left,
        switcherWidth: switcher.width,
      };
    });
    expect(boxes.switcherWidth).toBe(0);
  }
  expect(headerVisual.more?.borderWidth).toBe('0px');
  expect(headerVisual.actionGroup?.borderWidth).toBe('0px');
  expect(headerVisual.actionGroup?.background).toBe('rgba(0, 0, 0, 0)');
  /* The reference header shows no always-on status dot next to the
     sidebar toggle, so it stays display:none on mobile. */
  expect(headerVisual.sidebarStatus?.width).toBe(0);
  expect(headerVisual.moreIcon?.width).toBe(18);

  /* The supplied visual's app-owned region normalizes to roughly 390×756
     after removing browser chrome. Capture that exact comparison viewport
     outside the repo for the design-QA pass. */
  await page.evaluate(() => {
    document.body.dataset.conversationActive = 'false';
  });
  await page.setViewportSize({ width: 390, height: 756 });
  await page.waitForTimeout(180);
  await page.screenshot({
    path: 'test-results/socrates-mobile-reference-implementation.png',
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(180);

  /* Set a non-default effort to exercise reactive preference updates. */
  await page.evaluate(() => {
    localStorage.setItem('socrates-reasoning-effort', 'high');
    window.dispatchEvent(
      new CustomEvent('socrates:chat-preferences', {
        detail: { effort: 'high', speed: 'standard' },
      }),
    );
  });
  await expect(composer.locator('[data-composer-control=effort]')).toBeVisible();

  /* Focus leaves both rows in place. */
  const beforeFocus = (await composer.boundingBox())?.height ?? 0;
  await editor.click();
  await expect(composer).toHaveClass(/composer-focused/);
  const afterFocus = (await composer.boundingBox())?.height ?? 0;
  expect(Math.abs(afterFocus - beforeFocus)).toBeLessThanOrEqual(1);
  /* The pill stays visible inside the idle capsule, like the reference. */
  await expect(composer.locator('[data-composer-control=effort]')).toBeVisible();

  await editor.fill(
    'This topic is deliberately long enough to wrap onto a second rendered line in the compact mobile field.',
  );
  await expect
    .poll(async () => (await composer.boundingBox())?.height ?? 0)
    .toBeGreaterThan(beforeFocus + 12);
  await expect(composer.locator('[data-composer-control=effort]')).toBeVisible();
  /* The phone rail keeps one mic entry point beside Send. */
  await expect(composer.locator('#composerMicBtn')).toHaveCount(1);
  await expect(composer.locator('#composerMicBtn')).toBeVisible();
  await expect(composer.locator('[data-composer-control=send]')).toBeVisible();
  await expect(composer.locator('[data-composer-control=send]')).toHaveAttribute(
    'aria-label',
    'Send',
  );

  await page.locator('#composerToolsBtn').click();
  const menu = page.locator('#composerToolsMenu');
  await expect(menu).toBeVisible();
  /* Grouped mobile actions retain the common capture, file, create, and
     search workflows. */
  await expect(menu.locator('.composer-tools-mobile-items [data-composer-action]')).not.toHaveCount(
    0,
  );
  await expect(menu).toContainText('Camera');
  await expect(menu).toContainText('Photos');
  await expect(menu).toContainText('Files');
  await expect(menu).toContainText('Create image');
  await expect(menu).toContainText('Web search');
  await expect(menu.locator('.composer-tools-disclosure')).toHaveCount(0);
  /* The phone add-content menu is an inset bottom sheet, not edge-to-edge. */
  const viewport = page.viewportSize();
  await expect(menu).toHaveAttribute('data-menu-side', 'sheet');
  const menuBox = await menu.boundingBox();
  expect(menuBox).not.toBeNull();
  expect(Math.round(menuBox?.x ?? 0)).toBeGreaterThanOrEqual(8);
  expect(Math.round((menuBox?.x ?? 0) + (menuBox?.width ?? 0))).toBeLessThanOrEqual(
    (viewport?.width ?? 390) - 8,
  );
  expect(Math.round((menuBox?.y ?? 0) + (menuBox?.height ?? 0))).toBeLessThanOrEqual(
    viewport?.height ?? 844,
  );
  expect(menuBox?.y ?? -1).toBeGreaterThanOrEqual(0);

  await page.screenshot({ path: 'test-results/mobile-home-reference-menu.png', fullPage: true });

  /* "Think deeper" is a toggle, so the tools menu gives it the checkable
     menu item role (aria-checked) rather than the plain one. */
  await menu.locator('.composer-tools-more').click();
  await menu.getByRole('menuitemcheckbox', { name: 'Think deeper' }).click();
  await expect(menu).toBeHidden();

  await page.locator('#composerToolsBtn').click();
  await menu.locator('.composer-tools-more').click();
  const activeThinking = menu.getByRole('menuitemcheckbox', { name: 'Think deeper' });
  await expect(activeThinking).toHaveClass(/is-active/);
  await expect(activeThinking.locator('.composer-tools-active-check')).toBeVisible();
});
