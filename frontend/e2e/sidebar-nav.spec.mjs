import { test } from './_state-fixture.mjs';
import { expect } from '@playwright/test';
import { openSecondaryDestination, gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

/* `active` is the shell's selected-state marker, not the primitive's press
   variant (`active:translate-y-0`), so match the class as a whole token. */
const NAV_ACTIVE = /(?:^|\s)active(?:\s|$)/;

test.beforeEach(async ({ page }) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);
});

test('sidebar exposes the primary destinations', async ({ page }) => {
  expect(
    await page.evaluate(() => ({
      ensure: 'ensureConnectorIcons' in window,
      markup: 'getConnectorIconMarkup' in window,
      hydrate: 'hydrateConnectorIcons' in window,
      setActiveNav: 'setActiveNav' in window,
    })),
  ).toEqual({ ensure: false, markup: false, hydrate: false, setActiveNav: false });

  const visibleIds = await page
    .locator('#sidebarNav .sidebar-nav-btn')
    .evaluateAll((buttons) =>
      buttons
        .filter((button) => getComputedStyle(button).display !== 'none')
        .map((button) => button.id),
    );
  expect(visibleIds).toEqual([
    'navNew',
    'navSearch',
    'navLibrary',
    'navProjects',
    'navMore',
  ]);

  await expect(page.locator('#sidebarNav .sidebar-nav-group-label')).toHaveCount(0);
  await expect(page.locator('.recents-title')).toHaveText('Conversations');
  await expect(page.locator('.sidebar-footer-actions')).toHaveCSS('gap', '4px');

  for (const id of ['navExam', 'navImages', 'navAssistants', 'navSkills']) {
    await expect(page.locator(`#${id}`)).toBeHidden();
  }
  await expect(page.locator('#navMore')).toHaveCount(1);
});

test('primary navigation remains available when the desktop rail folds and expands', async ({
  page,
}) => {
  await page.locator('#sidebarCloseBtn').click();
  await expect(page.locator('#sidebar')).toHaveClass(/collapsed/);
  await expect(page.locator('#navNew')).toBeVisible();
  await expect(page.locator('#navProjects')).toBeVisible();
  await page.locator('#sidebarCloseBtn').click();
  await expect(page.locator('#sidebar')).not.toHaveClass(/collapsed/);
  await expect(page.locator('#navNew')).toBeVisible();
  await expect(page.locator('#navProjects')).toBeVisible();
});

test('the recent-session window reuses its row observer across rapid scrolling', async ({
  page,
}) => {
  const sessions = Array.from({ length: 160 }, (_, index) => ({
    id: `59595959-0000-4000-8000-${String(index).padStart(12, '0')}`,
    title: `Recent session ${index}`,
    mode: 'chat',
    updatedAt: new Date(Date.UTC(2026, 9, 1, 0, 0, 160 - index)).toISOString(),
  }));
  await page.route(/\/api\/(?:v2\/)?sessions\?/, (route) => route.fulfill({ json: { sessions } }));
  await page.addInitScript(() => {
    const NativeObserver = window.ResizeObserver;
    const rowObservers = new WeakSet();
    window.__recentsObserverCount = 0;
    window.ResizeObserver = class extends NativeObserver {
      observe(target, options) {
        if (target.hasAttribute('data-timeline-index') && !rowObservers.has(this)) {
          rowObservers.add(this);
          window.__recentsObserverCount += 1;
        }
        return super.observe(target, options);
      }
    };
  });
  await gotoAndSettle(page, '/');
  const panel = page.locator('#recentsPanel');
  await expect(panel.getByText('Recent session 0', { exact: true })).toBeVisible();
  await panel.evaluate(async (host) => {
    for (let step = 0; step < 14; step++) {
      host.scrollTop += 560;
      await new Promise(requestAnimationFrame);
    }
  });
  await expect(panel.getByText('Recent session 159', { exact: true })).toBeInViewport();
  expect(await panel.locator('[data-timeline-index]').count()).toBeLessThan(45);
  expect(await page.evaluate(() => window.__recentsObserverCount)).toBe(1);
});

test('tutor sidebar panel selection is driven by React state', async ({ page }) => {
  await page.locator('#topModeTutor').click();
  await expect(page.locator('body')).toHaveAttribute('data-app-mode', 'tutor');

  const knowledge = page.locator('#tabKnowledge');
  const mistakes = page.locator('#tabMistakes');
  const knowledgePanel = page.locator('#knowledgePanel');
  const mistakesPanel = page.locator('#mistakesPanel');
  const recentsPanel = page.locator('#recentsPanel');

  await knowledge.click();
  await expect(knowledge).toHaveAttribute('aria-pressed', 'true');
  await expect(knowledgePanel).toBeVisible();
  await expect(recentsPanel).toBeHidden();

  await knowledge.click();
  await expect(knowledge).toHaveAttribute('aria-pressed', 'false');
  await expect(recentsPanel).toBeVisible();

  await mistakes.click();
  await expect(mistakes).toHaveAttribute('aria-pressed', 'true');
  await expect(mistakesPanel).toBeVisible();
  await expect(recentsPanel).toBeHidden();
});

test('Plugins opens from the workspace menu', async ({ page }) => {
  await openSecondaryDestination(page, 'plugins');
  await expect(page.locator('#navMore')).toHaveClass(NAV_ACTIVE);
  await expect(page.locator('#pluginsPanel')).toBeVisible();
  /* The React directory opens on the public scope (plugin-directory.spec
     owns the detailed scope/filter matrix). The default smoke catalog has
     no connected apps, so the landing view lists every plugin. */
  await expect(page.locator('.plugin-directory')).toBeVisible();
  await expect(page.locator('.plugin-directory-row')).toHaveCount(5);
  /* The static 插件 / 技能 switch was removed from the shell header. */
  await expect(page.locator('#pluginsPanel .plugins-panel-tabs')).toHaveCount(0);
});

test('direct workspace routes restore navigation and browser history', async ({ page }) => {
  await gotoAndSettle(page, '/projects');
  await waitForAppShell(page);
  await expect(page.locator('.projects-directory')).toBeVisible();
  await expect(page.locator('#navProjects')).toHaveClass(NAV_ACTIVE);

  await page.locator('#navLibrary').click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.locator('.library-directory')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.locator('.projects-directory')).toBeVisible();
  await expect(page.locator('#navProjects')).toHaveClass(NAV_ACTIVE);
  await page.goForward();
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.locator('#navLibrary')).toHaveClass(NAV_ACTIVE);
});

test('workspace destinations replace the chat landing instead of stacking under it', async ({
  page,
}) => {
  /* Regression: the forced `#topicSetup { display:flex !important }` landing
     rules used to outrank `.hidden`, so selecting a sidebar page left the
     greeting/composer on screen and pushed the panel below the fold. */
  for (const [navId, panelId] of [
    ['navLibrary', '#libraryPanel'],
    ['navProjects', '#spacesPanel'],
  ]) {
    await page.locator(`#${navId}`).click();
    await expect(page.locator(`#${navId}`)).toHaveClass(NAV_ACTIVE);
    await expect(page.locator(panelId)).toBeInViewport();
    await expect(page.locator('#topicSetup')).toBeHidden();
    await expect(page.locator('#chatView')).toBeHidden();
  }
});

test('Projects has one keyboard action and keeps creation in its directory', async ({ page }) => {
  const projectsNav = page.locator('#navProjects');
  await expect(projectsNav.locator('button, [role="button"]')).toHaveCount(0);
  await projectsNav.focus();
  await expect(projectsNav).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.locator('.projects-directory')).toBeVisible();
  const createProject = page
    .locator('.projects-directory')
    .getByRole('button', { name: 'Create project', exact: true });
  await expect(createProject).toBeVisible();
  await page.screenshot({ path: 'test-results/visual-qa/projects-directory-entry.png' });

  await createProject.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#projectForm')).toBeVisible();
});

test('sidebar project action shows its tooltip on hover and keyboard focus', async ({ page }) => {
  const row = page.locator('.sidebar-project-nav');
  const create = row.getByRole('button', { name: 'Create project', exact: true });
  const tooltip = page.getByRole('tooltip', { name: 'Create project', exact: true });
  const hint = page.locator('[data-radix-popper-content-wrapper]').filter({ has: tooltip });

  await expect(create).not.toHaveAttribute('title');
  await create.hover();
  await expect(hint).toBeInViewport();
  const [buttonBox, hintBox] = await Promise.all([create.boundingBox(), hint.boundingBox()]);
  expect(hintBox.x).toBeGreaterThanOrEqual(buttonBox.x + buttonBox.width);
  await page.mouse.move(900, 400);
  await expect(hint).toBeHidden();

  await row.locator('#navProjects').focus();
  await page.keyboard.press('Tab');
  await expect(create).toBeFocused();
  await expect(hint).toBeVisible();
  const description = await tooltip.getAttribute('id');
  expect(description).toBeTruthy();
  await expect(create).toHaveAttribute('aria-describedby', description);
  await page.keyboard.press('Escape');
  await expect(hint).toBeHidden();
  await expect(create).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#projectForm')).toBeVisible();
});

test('phone workspace destinations hide the landing too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    if (document.getElementById('sidebar')?.classList.contains('collapsed'))
      window.__socratesTestState.actions.toggleSidebar();
  });
  await expect(page.locator('#sidebar')).not.toHaveClass(/collapsed/);
  await page.locator('#navMore').click();
  await page
    .locator('#moreNavPopover')
    .getByRole('menuitem', { name: 'Plugins', exact: true })
    .click();
  await expect(page.locator('#pluginsPanel')).toBeInViewport();
  await expect(page.locator('#topicSetup')).toBeHidden();
  await expect(page.locator('#sidebar')).toHaveClass(/collapsed/);
  await expect(page.locator('#sidebarBackdrop')).not.toHaveClass(/show/);
});

test('desktop share control renders its svg, not the text label', async ({ page }) => {
  /* Regression: the text label used to stay visible on desktop and the
     flex container squeezed the 14px glyph to width 0, so the button
     read as bare "Share" text instead of the icon. */
  await page.evaluate(() => {
    document.body.dataset.conversationActive = 'true';
    window.__testShowConversationActions(true);
  });
  const share = await page.locator('#shareBtn').evaluate((el) => {
    const svg = el.querySelector('svg');
    const label = el.querySelector('.share-btn-label');
    return {
      svgWidth: svg ? svg.getBoundingClientRect().width : 0,
      svgHeight: svg ? svg.getBoundingClientRect().height : 0,
      labelDisplay: label ? getComputedStyle(label).display : null,
    };
  });
  expect(share.svgWidth).toBeGreaterThan(0);
  expect(share.svgHeight).toBeGreaterThan(0);
  /* RN-7: desktop share is icon-only; there is no label node at all. */
  expect(share.labelDisplay ?? 'none').toBe('none');
});

test('Exam is reachable from More', async ({ page }) => {
  await openSecondaryDestination(page, 'exam');
  await expect(page.locator('#navMore')).toHaveClass(NAV_ACTIVE);
  await expect(page.locator('#examView')).toBeVisible();
});

test('More keeps secondary settings and Skills reachable', async ({ page }) => {
  const trigger = page.locator('#navMore');
  await expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toHaveAttribute('aria-controls', 'moreNavPopover');
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#moreNavPopover')).toBeVisible();
  const skills = page.getByRole('menuitem', { name: /Skills|技能/ });
  await expect(skills).toBeVisible();
  await expect(skills.locator(':scope > svg[aria-hidden="true"]')).toBeVisible();
  await page.getByRole('menuitem', { name: /Keyboard shortcuts|键盘快捷键/ }).click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#cheatsheetOverlay')).toBeVisible();
});

test('More menu closes on Escape and outside click', async ({ page }) => {
  const trigger = page.locator('#navMore');
  const menu = page.locator('#moreNavPopover');

  await trigger.click();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(menu).toBeVisible();
  await page.locator('#topicSetup').click();
  await expect(menu).toBeHidden();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

test('account row exposes profile and settings through its menu', async ({ page }) => {
  // Account identity is also the accessible trigger for the account menu.
  const row = page.locator('#sidebarUserRow .sidebar-account-trigger');
  await expect(row).toBeVisible();
  await expect(row).toHaveAttribute('aria-haspopup', 'menu');
  await expect(row).toHaveCSS('cursor', 'pointer');
  /* Reference drawer identity — avatar + name over plan tier: all three are
     painted, and the full "name · tier" label stays in the tooltip and the
     accessible name. */
  const name = (await row.locator('.user-name').innerText()).trim();
  expect(name.length).toBeGreaterThan(0);
  await expect(row.locator('.user-name')).toHaveText(name);
  await expect(row.locator('.user-avatar')).toBeVisible();
  await expect(row.locator('.tier-badge')).toBeVisible();
  await expect(row).toHaveAttribute('title', name);
  await expect(row).toHaveAttribute(
    'aria-label',
    new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
  );
  const geo = await row.evaluate((el) => {
    const c = (sel) => {
      const r = el.querySelector(sel).getBoundingClientRect();
      return { w: r.width, h: r.height, cy: r.top + r.height / 2 };
    };
    return {
      avatar: c('.user-avatar'),
      identity: c('.user-identity'),
      radius: getComputedStyle(el.querySelector('.user-avatar')).borderTopLeftRadius,
    };
  });
  expect(Math.round(geo.avatar.w)).toBe(28);
  expect(Math.round(geo.avatar.h)).toBe(28);
  expect(geo.radius).toBe('50%');
  expect(Math.abs(geo.avatar.cy - geo.identity.cy)).toBeLessThanOrEqual(1);
  await page.screenshot({
    path: 'test-results/visual-qa/sidebar-account-row.png',
    clip: await page.locator('#sidebarFooter').boundingBox(),
  });
  await row.click();
  await expect(page.locator('.sidebar-account-menu')).toBeInViewport();
  await page.keyboard.press('Escape');
  // The gear still opens the settings modal, whose account pane carries
  // the profile entry.
  await page.locator('#apiSettingsBtn').click();
  const overlay = page.locator('#settingsPage');
  await expect(overlay).toBeVisible();
  await overlay.locator('.settings-nav button').last().click();
  await expect(overlay.getByRole('textbox', { name: 'Display name' })).toBeVisible();
});

test('collapsed sidebar rail keeps only the avatar of the account row', async ({ page }) => {
  await page.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    if (sidebar && !sidebar.classList.contains('collapsed'))
      window.__socratesTestState.actions.toggleSidebar?.();
  });
  await expect(page.locator('#sidebar')).toHaveClass(/collapsed/);
  const row = page.locator('#sidebarUserRow');
  await expect(row.locator('.user-avatar')).toBeVisible();
  await expect(row.locator('.user-identity')).toBeHidden();
  const fit = await page.evaluate(() => {
    const rail = document.getElementById('sidebar').getBoundingClientRect();
    const a = document.querySelector('#sidebarUserRow .user-avatar').getBoundingClientRect();
    return {
      inside: a.left >= rail.left && a.right <= rail.right,
      offCentre: Math.abs((a.left + a.right) / 2 - (rail.left + rail.right) / 2),
    };
  });
  expect(fit.inside).toBe(true);
  expect(fit.offCentre).toBeLessThanOrEqual(4);
});

test('phone drawer keeps navigation, account and More menus in view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 769 });
  // The default shared mock intentionally exercises the free account. Give
  // this focused case an eligible tier so it can verify the mobile Sites
  // fallback remains available from More after leaving the primary panel.
  await page.route(/\/api\/(?:v2\/)?auth\/me(?:\?|$)/, (route) =>
    route.fulfill({
      json: {
        user: {
          id: 'u-test-1',
          email: 'smoke@example.test',
          name: 'Smoke Test',
          verifiedAt: '2026-01-01T00:00:00Z',
          plan: 'descartes',
          tier: 'descartes',
          customInstructions: '',
          webSearchOn: true,
        },
      },
    }),
  );
  // Boot at the phone width. A late desktop-to-phone resize event otherwise
  // closes the drawer after the open-state check below.
  await page.reload();
  await waitForAppShell(page);
  await page.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    if (sidebar?.classList.contains('collapsed'))
      window.__socratesTestState.actions.toggleSidebar?.();
  });
  await expect(page.locator('#sidebar')).not.toHaveClass(/collapsed/);
  await expect
    .poll(async () => Math.round((await page.locator('#sidebar').boundingBox()).x))
    .toBe(0);
  const drawer = await page.locator('#sidebar').boundingBox();
  const panel = await page.locator('.sidebar-inner').boundingBox();
  expect(drawer.width).toBeLessThanOrEqual(390 - 44);
  expect(Math.round(panel.x)).toBe(Math.round(drawer.x));
  await expect(page.locator('#sidebarMobileRailRoot')).toBeHidden();
  for (const id of ['navNew', 'navSearch', 'navLibrary', 'navProjects', 'navMore']) {
    await expect(page.locator(`#${id}`)).toBeVisible();
  }

  // Portaled account menus stay inside the phone viewport.
  const accountRow = page.locator('#sidebarFooter .sidebar-account-trigger');
  await expect(accountRow).toBeInViewport();
  await accountRow.click();
  await expect(page.locator('.sidebar-account-menu')).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(page.locator('.sidebar-account-menu')).toBeHidden();
  const more = page.locator('#navMore');
  await more.click();
  const moreMenu = page.locator('#moreNavPopover');
  await expect(moreMenu).toBeVisible();
  await expect(more).toHaveAttribute('aria-controls', 'moreNavPopover');
  await expect(moreMenu).toHaveAttribute('aria-labelledby', 'navMore');
  const menuBox = await moreMenu.boundingBox();
  expect(menuBox.x).toBeGreaterThanOrEqual(0);
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(390);
  await expect(page.locator('#navScheduled')).toHaveCount(0);
  await expect(page.locator('#navPlugins')).toHaveCount(0);
  await expect(moreMenu.getByRole('menuitem', { name: /^(Scheduled|定时任务)$/ })).toBeVisible();
  await expect(moreMenu.getByRole('menuitem', { name: /^(Plugins|插件)$/ })).toBeVisible();
  const sites = moreMenu.getByRole('menuitem', { name: /^(Sites|站点)$/ });
  await expect(sites).toBeVisible();
  await sites.click();
  await expect(page.locator('#sitesPanel')).toBeVisible();
  await page.screenshot({ path: 'test-results/socrates-reference-mobile-account-390x769.png' });
});

test('phone More opens the visible theme settings instead of the hidden footer panel', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.reload();
  await waitForAppShell(page);
  await page.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    if (sidebar?.classList.contains('collapsed'))
      window.__socratesTestState.actions.toggleSidebar?.();
  });
  await page.locator('#navMore').click();
  await page.getByRole('menuitem', { name: /Display & theme|显示与主题/ }).click();
  /* The appearance section is a set of theme cards now, not the old
     `#settings-appearance` select; assert the block that actually renders. */
  await expect(
    page.locator('#settingsPage .settings-general .settings-appearance-block').first(),
  ).toBeVisible();
});

test('More identifies the current secondary destination without hiding direct navigation', async ({
  page,
}) => {
  const more = page.locator('#navMore');
  const menu = page.locator('#moreNavPopover');
  await more.click();
  const images = menu.getByRole('menuitem', { name: 'Images', exact: true });
  await images.click();
  await expect(page.locator('#imagesPanel')).toBeVisible();
  await expect(more).toHaveClass(NAV_ACTIVE);
  await more.click();
  await expect(images).toHaveAttribute('aria-current', 'page');
  await expect(menu.locator('[aria-current="page"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.locator('#navLibrary').click();
  await expect(more).not.toHaveClass(NAV_ACTIVE);
  await more.click();
  await expect(menu.locator('[aria-current="page"]')).toHaveCount(0);
});

test('Admin console is a standalone /admin page with no sidebar entry', async ({ page }) => {
  // The operator console is deliberately not advertised in the nav —
  // it is reached only through the standalone route.
  await expect(page.locator('#navAdmin')).toHaveCount(0);
  await page.evaluate(() => window.__socratesLegacy.navigation.openNav('admin'));
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.locator('#adminPanel')).toBeVisible();
  // Unauthenticated (mock API has no admin session): the login form
  // renders instead of the console.
  await expect(page.locator('.admin-login')).toBeVisible();
});

test('Admin page hides the conversation top-bar controls', async ({ page }) => {
  // Simulate an active session: the chat runtime unhides the share /
  // find actions, while React keeps the model switcher in the shell.
  await page.evaluate(() => window.__testShowConversationActions(true));
  await page.evaluate(() => window.__socratesLegacy.navigation.openNav('admin'));
  await expect(page.locator('#adminPanel')).toBeVisible();
  const displays = await page
    .locator('#shareBtn, #findBtn, #topModelSwitcher')
    .evaluateAll((els) => els.map((el) => getComputedStyle(el).display));
  expect(displays).toEqual(['none', 'none', 'none']);
  // Leaving the console drops the admin body class and restores chrome.
  // Workspace pages intentionally hide the chat top bar now, so return to
  // the chat surface to prove the console was the only thing suppressing
  // the conversation controls.
  await page.locator('#navNew').click();
  await expect(page.locator('body')).not.toHaveClass(/admin-active/);
  await page.evaluate(() => window.__testShowConversationActions(true));
  await expect(page.locator('#shareBtn')).toBeVisible();
});

test('history home restores the landing and More preserves the selected page', async ({ page }) => {
  await page.locator('#navProjects').click();
  await expect(page.locator('#spacesPanel')).toBeVisible();
  await page.locator('#navMore').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#navProjects')).toHaveClass(NAV_ACTIVE);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('#topicSetup')).toBeVisible();
  await expect(page.locator('#spacesPanel')).toBeHidden();
  await expect(page.locator('#sidebarNav .sidebar-nav-btn.active')).toHaveCount(0);
  await page.goForward();
  await expect(page.locator('#spacesPanel')).toBeVisible();
  await expect(page.locator('#navProjects')).toHaveClass(NAV_ACTIVE);
  await page.reload();
  await expect(page.locator('#spacesPanel')).toBeVisible();
  await expect(page.locator('#navProjects')).toHaveClass(NAV_ACTIVE);
});

test('every routed destination restores its page host after a direct visit', async ({ page }) => {
  for (const [destination, host] of [
    ['library', 'libraryPanel'],
    ['projects', 'spacesPanel'],
    ['scheduled', 'scheduledPanel'],
    ['plugins', 'pluginsPanel'],
    ['images', 'imagesPanel'],
    ['assistants', 'assistantsPanel'],
    ['sites', 'sitesPanel'],
    ['exam', 'examView'],
    ['admin', 'adminPanel'],
  ]) {
    await page.goto('/' + destination);
    await waitForAppShell(page);
    await expect(page.locator('#' + host)).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-main-view', host);
    if (destination !== 'admin') {
      const navId = { library: 'navLibrary', projects: 'navProjects' }[destination] ?? 'navMore';
      await expect(page.locator('#' + navId)).toHaveClass(NAV_ACTIVE);
    }
    await expect(page.locator('#topicSetup')).toBeHidden();
  }
});

test('sidebar search opens the same global search as the keyboard shortcut', async ({ page }) => {
  const trigger = page.locator('#navSearch');
  const field = page.locator('#cmdKInput');
  await trigger.click();
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(field).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.keyboard.press('ControlOrMeta+k');
  await expect(field).toBeFocused();
});

test('desktop recent filtering stays distinct from global search', async ({ page }) => {
  const filter = page.locator('#sidebarSearch');
  const trigger = page.getByRole('button', { name: 'Filter recent chats' });
  await trigger.click();
  await expect(filter).toBeFocused();
  await filter.fill('needle');
  await expect(page.locator('#cmdKInput')).toBeHidden();
  await filter.fill('');
});

test('More menu supports keyboard navigation and returns focus on dismissal', async ({ page }) => {
  const trigger = page.locator('#navMore');
  const menu = page.locator('#moreNavPopover');
  await trigger.focus();
  await page.keyboard.press('ArrowDown');
  await expect(menu).toBeVisible();
  const items = menu.getByRole('menuitem');
  await expect(items.first()).toBeFocused();
  const incognito = menu.getByRole('menuitemcheckbox', { name: /Incognito chat|无痕/ });
  // Every menu row, including the checked-state action, is reachable by arrows.
  for (let index = 0; index < (await items.count()); index += 1) {
    if (await incognito.evaluate((item) => item === document.activeElement)) break;
    await page.keyboard.press('ArrowDown');
  }
  await expect(incognito).toBeFocused();
  await page.keyboard.press('Home');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(items.last()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('phone recents reserve pin icons for pinned conversations without hiding actions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sessions = [
    {
      id: '59595959-0000-4000-8000-000000000001',
      title: 'Pinned example',
      mode: 'chat',
      pinned: true,
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: '59595959-0000-4000-8000-000000000002',
      title: 'Regular example',
      mode: 'chat',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  await page.route(/\/api\/(?:v2\/)?sessions\?/, (route) => route.fulfill({ json: { sessions } }));
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  const drawer = page.locator('#sidebar');
  if (await drawer.getAttribute('class').then((classes) => classes?.includes('collapsed'))) {
    await page.locator('#sidebarOpenBtn').click();
  }
  const pinned = drawer.locator('.recent-item').filter({ hasText: 'Pinned example' });
  const regular = drawer.locator('.recent-item').filter({ hasText: 'Regular example' });
  await expect(pinned.locator('.recent-item-pin-icon')).toBeVisible();
  await expect(regular.locator('.recent-item-pin-icon')).toHaveCount(0);
  await expect(regular.locator('button')).toHaveCount(1);
  await regular.locator('.recent-item-overflow').click();
  await expect(page.getByRole('menuitem', { name: 'Pin chat', exact: true })).toBeVisible();
});

test('an open phone drawer survives width changes within the mobile range', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const drawer = page.locator('#sidebar');
  await expect(drawer).toHaveClass(/collapsed/);
  await page.locator('#sidebarOpenBtn').click();
  await expect(drawer).not.toHaveClass(/collapsed/);
  await page.setViewportSize({ width: 430, height: 780 });
  await expect(drawer).not.toHaveClass(/collapsed/);
  await expect(page.locator('#sidebarCloseBtn')).toBeVisible();
});

for (const width of [320, 390]) {
  test(`mobile sidebar utility buttons have separate 44px hit areas at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.locator('#sidebarOpenBtn').click();
    const create = page.locator('.sidebar-project-create');
    const organize = page.locator('.recents-head-btn');
    for (const control of [create, organize]) {
      await expect(control).toHaveCSS('width', '44px');
      await expect(control).toHaveCSS('height', '44px');
      await expect(control.locator('svg')).toHaveCSS('width', '20px');
      // Points well outside the glyph remain within this button, not its neighbor.
      await expect
        .poll(() =>
          control.evaluate((button) => {
            const { x, y } = button.getBoundingClientRect();
            return [
              [5, 22],
              [39, 22],
              [22, 5],
              [22, 39],
            ].every(([dx, dy]) => button.contains(document.elementFromPoint(x + dx, y + dy)));
          }),
        )
        .toBe(true);
    }
    // Compare the two edges in the same frame while the drawer is moving.
    const overlap = await page.locator('.sidebar-project-nav').evaluate((row) => {
      const project = row.querySelector('#navProjects').getBoundingClientRect();
      const create = row.querySelector('.sidebar-project-create').getBoundingClientRect();
      return project.right - create.left;
    });
    expect(overlap).toBeLessThanOrEqual(1);
    await organize.click({ position: { x: 5, y: 22 } });
    await expect(organize).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(organize).toBeFocused();
    await create.click({ position: { x: 5, y: 22 } });
    await expect(page.locator('#projectForm')).toBeVisible();
  });
}
