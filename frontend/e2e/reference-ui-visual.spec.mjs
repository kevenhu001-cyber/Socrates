import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

function readActiveTemplate(page) {
  return page.evaluate(() => window.__socratesTestState.activeTemplate());
}

/* These screenshots are written to gitignored test-results/. The spec checks the
   app-owned surfaces at the same mobile and desktop sizes as the supplied
   references without committing generated artefacts to the repository. */

/* The phone reference uses a 50px rail plus a 275px panel. */
const MOBILE_DRAWER = 326;
const REFERENCE_CONNECTORS = [
  {
    id: 'gmail',
    name: 'Gmail',
    description: 'Read and manage Gmail.',
    capabilities: ['Mail'],
    authType: 'oauth',
    connection: { status: 'initiated', displayName: 'Study inbox' },
  },
  {
    id: 'github',
    name: 'GitHub',
    description: 'Triage PRs, issues, CI, and publish flows.',
    capabilities: ['Repositories', 'Issues'],
    authType: 'oauth',
    connection: { status: 'connected', displayName: 'Study org' },
  },
  {
    id: 'googledrive',
    name: 'Google Drive',
    description: 'Drive, Docs, Sheets or Slides.',
    capabilities: ['Files'],
    authType: 'oauth',
    connection: { status: 'initiated', displayName: 'Study files' },
  },
  {
    id: 'slack',
    name: 'Slack',
    description: 'Read and manage Slack.',
    capabilities: ['Messages'],
    authType: 'oauth',
    connection: { status: 'initiated', displayName: 'Study team' },
  },
  {
    id: 'outlook',
    name: 'Outlook Email',
    description: 'Triage Outlook inboxes.',
    capabilities: ['Mail'],
    authType: 'oauth',
    connection: { status: 'initiated', displayName: 'Study mail' },
  },
  {
    id: 'googlecalendar',
    name: 'Google Calendar',
    description: 'Use calendar context when planning.',
    capabilities: ['Events'],
    authType: 'oauth',
    connection: { status: 'initiated', displayName: 'Study calendar' },
  },
  {
    id: 'notion',
    name: 'Notion',
    description: 'Search pages and knowledge.',
    capabilities: ['Pages'],
    authType: 'oauth',
    connection: { status: 'initiated', displayName: 'Personal notes' },
  },
];

async function mockReferenceCatalog(page) {
  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    const apiUrl = url.replace('/api/v2/', '/api/');
    if (apiUrl.includes('/api/projects')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          projects: [
            {
              id: 'socrates',
              name: 'Socrates',
              description: '一个用于整理学习对话的项目',
              color: '#7c9cff',
              createdAt: '2026-07-29T00:00:00.000Z',
            },
          ],
        }),
      });
      return;
    }
    if (!apiUrl.includes('project-connectors')) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ configured: true, connectors: REFERENCE_CONNECTORS }),
    });
  });
}

async function openSidebar(page) {
  const sidebar = page.locator('#sidebar');
  if (!(await sidebar.evaluate((node) => node.classList.contains('collapsed')))) return;
  /* At <=1024px the rail auto-collapses and the phone opener is hidden; the
     rail's own toggle is the visible control there. */
  const phoneOpener = page.locator('#sidebarOpenBtn');
  if (await phoneOpener.isVisible()) await phoneOpener.click();
  else await page.locator('#sidebarCloseBtn').click();
  await expect(sidebar).not.toHaveClass(/collapsed/);
}

test('reference app surfaces render at mobile and desktop target sizes', async ({ page }) => {
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await mockAuthedApp(page, { lang: 'zh' });
  await mockReferenceCatalog(page);

  await page.setViewportSize({ width: 390, height: 769 });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    if (sidebar && !sidebar.classList.contains('collapsed'))
      window.__socratesTestState.actions.toggleSidebar?.();
  });
  await expect
    .poll(async () => {
      const box = await page.locator('#sidebar').boundingBox();
      return box ? box.x + box.width : Infinity;
    })
    .toBeLessThanOrEqual(0);
  await expect(page.locator('#topicSetup')).toBeVisible();
  await expect(page.locator('#composerInputWrap')).toBeVisible();
  await page.screenshot({
    path: 'test-results/socrates-reference-mobile-home-390x769.png',
    fullPage: true,
  });

  const mobileGeometry = await page.evaluate(() => {
    const read = (selector) => {
      const node = document.querySelector(selector);
      const box = node?.getBoundingClientRect();
      return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
    };
    return {
      greeting: read('#topicTitle'),
      composer: read('#composerInputWrap'),
      plus: read('#composerToolsBtn'),
      voice: read('#composerMicBtn'),
      background: getComputedStyle(document.querySelector('.main-content')).backgroundColor,
    };
  });
  expect(
    (mobileGeometry.greeting?.y ?? 0) + (mobileGeometry.greeting?.height ?? 0) / 2,
  ).toBeCloseTo(334, -1);
  expect(mobileGeometry.composer?.width).toBeGreaterThanOrEqual(320);
  /* Reference phone capsule is a two-row 85px stack (editor row 1, controls row 2). */
  /* The reference phone question box sets its text at 17px (was 16px). */
  expect(mobileGeometry.composer?.height).toBe(86);
  expect(
    (mobileGeometry.composer?.y ?? 0) + (mobileGeometry.composer?.height ?? 0),
  ).toBeLessThanOrEqual(769);
  expect(mobileGeometry.plus?.width).toBe(36);
  expect(mobileGeometry.voice?.width).toBe(36);
  const editor = page.locator('#composerRoot .rich-composer-editor');
  const send = page.locator('#composerPrimaryBtn');
  await expect(send).toBeHidden();
  await editor.fill('Draft');
  await expect(send).toHaveCSS('width', '36px');
  await editor.clear();
  await expect(send).toBeHidden();
  /* The mobile canvas shares the pure-black reference page surface with desktop. */
  expect(mobileGeometry.background).toBe('rgb(13, 13, 13)');

  await page.locator('#composerToolsBtn').click();
  const toolsMenu = page.locator('#composerToolsMenu');
  await expect(toolsMenu).toBeVisible();
  await expect(toolsMenu).toHaveAttribute('data-menu-side', 'sheet');
  /* The phone tool menu slides up; measure it after the entrance. */
  await expect
    .poll(async () =>
      toolsMenu.evaluate((el) => {
        const t = getComputedStyle(el).transform;
        return t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)';
      }),
    )
    .toBe(true);
  const toolsBox = await toolsMenu.boundingBox();
  /* The phone composer uses a full-width bottom sheet; desktop keeps an anchored card. */
  expect(toolsBox).not.toBeNull();
  expect(Math.round(toolsBox.x)).toBeGreaterThanOrEqual(8);
  expect(Math.round(toolsBox.x + toolsBox.width)).toBeLessThanOrEqual(382);
  expect(Math.round(toolsBox.y + toolsBox.height)).toBeLessThanOrEqual(769);
  expect(toolsBox.height).toBeGreaterThanOrEqual(300);
  expect(toolsBox.height).toBeLessThanOrEqual(769 * 0.85);
  const toolsBackground = await toolsMenu.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  expect(toolsBackground).not.toBe('rgba(0, 0, 0, 0)');
  await page.mouse.move(380, 4);
  const mobileActions = toolsMenu.locator('.composer-tools-mobile-items [data-composer-action]');
  expect(await mobileActions.count()).toBeGreaterThanOrEqual(5);
  await expect(
    toolsMenu.locator('.composer-tools-mobile-items [data-composer-action="createImage"]'),
  ).toBeVisible();
  await expect(
    toolsMenu.locator('.composer-tools-mobile-items [data-composer-action="webSearch"]'),
  ).toBeVisible();
  await page.screenshot({
    path: 'test-results/socrates-reference-mobile-tools-390x769.png',
    fullPage: true,
  });
  await page.keyboard.press('Escape');
  await expect(toolsMenu).toBeHidden();
  // Skills must remain reachable through the visible phone composer menu.
  await page.locator('#composerToolsBtn').click();
  await toolsMenu.getByRole('menuitem', { name: '更多工具' }).click();
  await toolsMenu.locator('.composer-tools-mobile-items [data-composer-action="skills"]').click();
  await expect(page.locator('#promptTemplatesOverlay')).toBeVisible();
  await page.locator('#promptTemplatesOverlay [data-prompt-command="close"]').click();
  await expect(page.locator('#promptTemplatesOverlay')).toHaveCount(0);
  await expect(toolsMenu).toBeHidden();

  await openSidebar(page);
  await expect
    .poll(async () => Math.round((await page.locator('#sidebar').boundingBox())?.width ?? 0))
    .toBe(Math.round(MOBILE_DRAWER));
  await expect
    .poll(async () =>
      Math.round((await page.locator('#sidebar').boundingBox())?.x ?? -MOBILE_DRAWER),
    )
    .toBe(0);
  await expect(page.locator('#sidebarSearchBtn')).toBeVisible();
  await expect(page.locator('#sidebarCloseBtn')).toBeVisible();
  await page.screenshot({
    path: 'test-results/socrates-reference-mobile-sidebar-390x769.png',
    fullPage: true,
  });
  await page.evaluate(() => document.getElementById('navPlugins')?.click());
  await expect(page.locator('.plugin-directory')).toBeVisible();
  await expect(page.locator('#sidebar')).toHaveClass(/collapsed/);
  await expect(page.locator('#pluginWorkspaceTabs')).toHaveCount(0);
  await expect(page.locator('#pluginsPanel .plugins-panel-head')).toBeHidden();
  const pluginGeometry = await page.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector)?.getBoundingClientRect();
      return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
    };
    return {
      search: box('.plugin-directory-search'),
      settings: box('.plugin-directory-settings-btn'),
      tabs: box('.plugin-directory-tabs'),
      rowIcon: box('.plugin-directory-row .workspace-row-icon'),
      row: box('.plugin-directory-row'),
    };
  });
  /* 2026-11-30 reference: the phone directory search is a 36px outlined
     pill, header shows settings gear + white "+" disc, tabs follow search,
     and the plugin row tile is 36px. */
  expect(pluginGeometry.search?.height).toBeCloseTo(36, 1);
  expect(pluginGeometry.settings?.width).toBeCloseTo(36, 1);
  await expect(page.locator('.plugin-installed-strip')).toHaveCount(0);
  expect(pluginGeometry.tabs?.y).toBeGreaterThanOrEqual(
    (pluginGeometry.search?.y ?? 0) + (pluginGeometry.search?.height ?? 0),
  );
  expect(pluginGeometry.tabs?.y).toBeLessThan(pluginGeometry.rowIcon?.y ?? 0);
  expect(pluginGeometry.rowIcon?.width).toBeCloseTo(36, 1);
  expect(pluginGeometry.search?.x).toBeCloseTo(20, 0);
  expect(pluginGeometry.search?.y).toBeCloseTo(63, 0);
  expect(pluginGeometry.tabs?.y).toBeCloseTo(119, 0);
  expect(pluginGeometry.row?.height).toBeCloseTo(72, 0);
  await page.screenshot({ path: 'test-results/socrates-reference-mobile-plugins-390x769.png' });
  await page.getByRole('button', { name: '查找插件' }).click();
  await expect(page.locator('.plugin-directory-search input')).toBeFocused();
  await page.evaluate(() => document.getElementById('navProjects')?.click());
  await expect(page.locator('.projects-directory')).toBeVisible();
  await expect(page.locator('.project-row').filter({ hasText: 'Socrates' })).toBeVisible();
  await page.screenshot({
    path: 'test-results/socrates-reference-mobile-projects-390x756.png',
    fullPage: true,
  });
  await page.evaluate(() => document.getElementById('navScheduled')?.click());
  await expect(page.locator('.scheduled-directory')).toBeVisible();
  const recommendations = page.locator('.scheduled-recommendation');
  await expect(recommendations).toHaveCount(5);
  const firstRecommendation = await recommendations.first().boundingBox();
  const secondRecommendation = await recommendations.nth(1).boundingBox();
  expect(firstRecommendation.x).toBeCloseTo(12, 0);
  const create = page.locator('.scheduled-discovery-create');
  await expect(create).toBeVisible();
  const createBox = await create.boundingBox();
  expect(firstRecommendation.y).toBeGreaterThanOrEqual(createBox.y + createBox.height);
  expect(firstRecommendation.height).toBeCloseTo(108, 0);
  expect(secondRecommendation.y - firstRecommendation.y - firstRecommendation.height).toBeCloseTo(
    20,
    0,
  );
  await page.screenshot({
    path: 'test-results/socrates-reference-mobile-scheduled-390x756.png',
    fullPage: true,
  });

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
    document.body.dataset.conversationActive = 'true';
  });
  await expect(page.locator('#composerInputWrap')).toBeVisible();
  const chatComposerBox = await page.locator('#composerInputWrap').boundingBox();
  const chatEditorBox = await page.locator('#composerRoot').boundingBox();
  const chatToolsBox = await page.locator('#composerToolsBtn').boundingBox();
  expect(chatComposerBox?.height).toBe(86);
  expect(chatToolsBox?.width).toBe(36);
  await page.screenshot({
    path: 'test-results/socrates-reference-mobile-chat-composer-390x769.png',
    fullPage: true,
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    if (sidebar?.classList.contains('collapsed'))
      window.__socratesTestState.actions.toggleSidebar?.();
    document.getElementById('navNew')?.click();
  });
  await expect(page.locator('#topicSetup')).toBeVisible();
  await page.waitForTimeout(250);
  await page.screenshot({
    path: 'test-results/socrates-reference-desktop-home-1440x900.png',
    fullPage: true,
  });

  await page.locator('#composerToolsBtn').click();
  const desktopToolsMenu = page.locator('#composerToolsMenu');
  await expect(desktopToolsMenu).toBeVisible();
  const desktopToolsBox = await desktopToolsMenu.boundingBox();
  /* The compact card ceiling is min(560px, 62vh) — roomy enough for the
     nine-row directory while staying clearly smaller than a panel. */
  expect(desktopToolsBox?.height).toBeLessThanOrEqual(560);
  const desktopToolsBackground = await desktopToolsMenu.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  expect(desktopToolsBackground).not.toBe('rgba(0, 0, 0, 0)');
  await page.screenshot({
    path: 'test-results/socrates-reference-desktop-tools-1440x900.png',
    fullPage: true,
  });
  await page.keyboard.press('Escape');
  await expect(desktopToolsMenu).toBeHidden();

  await page.evaluate(() => document.getElementById('navPlugins')?.click());
  await expect(page.locator('.plugin-directory')).toBeVisible();
  await page.screenshot({
    path: 'test-results/socrates-reference-desktop-plugins-1440x900.png',
    fullPage: true,
  });
  await page.evaluate(() => document.getElementById('navProjects')?.click());
  await expect(page.locator('.projects-directory')).toBeVisible();
  await expect(page.locator('.project-row').filter({ hasText: 'Socrates' })).toBeVisible();
  await page.screenshot({
    path: 'test-results/socrates-reference-desktop-projects-1440x900.png',
    fullPage: true,
  });
  await page.evaluate(() => document.getElementById('navScheduled')?.click());
  await expect(page.locator('.scheduled-directory')).toBeVisible();
  await page.screenshot({
    path: 'test-results/socrates-reference-desktop-scheduled-1440x900.png',
    fullPage: true,
  });

  expect(consoleErrors, `console errors: ${consoleErrors.join('\n')}`).toEqual([]);
  expect(pageErrors, `page errors: ${pageErrors.join('\n')}`).toEqual([]);
});

test('Create image requires Jimeng and activates only after the connection is available', async ({
  page,
}) => {
  await mockAuthedApp(page, { lang: 'zh' });
  await page.setViewportSize({ width: 390, height: 769 });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.locator('#composerToolsBtn').click();
  await page
    .locator('#composerToolsMenu .composer-tools-mobile-items [data-composer-action="createImage"]')
    .click();
  await expect(page.locator('#composerToolsMenu')).toBeHidden();
  await expect(page.locator('.plugin-directory')).toBeVisible();
  expect((await readActiveTemplate(page))?.extensionKey || null).toBeNull();
  await expect(page.locator('body')).toContainText('请先在插件页连接即梦 AI');
});

test('Create image waits for a user prompt before submitting the image-generation turn', async ({
  page,
}) => {
  await mockAuthedApp(page, { lang: 'en' });
  await page.route('**/project-connectors*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        configured: true,
        connectors: [
          {
            id: 'oc_jimeng_ai',
            name: 'Jimeng AI',
            description: 'Generate images.',
            capabilities: ['Image generation 4.6'],
            authType: 'custom_credential',
            connection: { status: 'connected' },
          },
        ],
      }),
    });
  });
  const chatRequests = [];
  page.on('request', (request) => {
    if (/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/.test(request.url())) chatRequests.push(request);
  });
  await page.route('**/chat/stream*', async (route) => {
    const content =
      '![Generated image](https://images.example.test/jimeng-46-result.png)\n\nGenerated with Jimeng AI 4.6.';
    const sse = `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`;
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse });
  });
  await page.setViewportSize({ width: 390, height: 769 });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.locator('#composerToolsBtn').click();
  await page
    .locator('#composerToolsMenu .composer-tools-mobile-items [data-composer-action="createImage"]')
    .click();
  await expect
    .poll(async () => (await readActiveTemplate(page))?.extensionKey || null)
    .toBe('createImage');
  expect((await readActiveTemplate(page))?.systemPrompt || '').toContain(
    'You are in image creation mode',
  );
  expect(chatRequests).toEqual([]);

  await page
    .locator('#composerRoot .rich-composer-editor')
    .fill('A tiny blue fox under the northern lights.');
  expect((await readActiveTemplate(page))?.extensionKey || null).toBe('createImage');
  await page.locator('#composerPrimaryBtn').click();
  await expect.poll(() => chatRequests.length).toBe(1);
  const requestBody = chatRequests[0].postData() || '';
  expect(requestBody).toContain('A tiny blue fox under the northern lights.');
  expect(requestBody).toContain('You are in image creation mode');
  const generatedImage = page.locator('#msgList .msg.assistant .msg-body img').last();
  await expect(generatedImage).toHaveAttribute(
    'src',
    'https://images.example.test/jimeng-46-result.png',
  );
  await expect(page.locator('#msgList .msg.assistant .msg-body').last()).toContainText(
    'Generated with Jimeng AI 4.6.',
  );
});

/* Audit screenshots are evidence, not auto-accepted pixel baselines.
   Use actual page navigation, then assert the viewport and capture each surface. */
for (const theme of ['light', 'dark']) {
  for (const width of [360, 768, 1024, 1440]) {
    test(`non-chat surface audit: ${theme} ${width}px`, async ({ page }) => {
      const lang = (width === 360 || width === 1024) === (theme === 'light') ? 'zh' : 'en';
      await page.addInitScript((value) => localStorage.setItem('socrates-theme', value), theme);
      await page.setViewportSize({ width, height: 900 });
      await mockAuthedApp(page, { lang });
      await mockReferenceCatalog(page);
      await gotoAndSettle(page, '/');
      await waitForAppShell(page);
      const capture = async (name, selector) => {
        await expect(page.locator(selector).first()).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(1);
        const screenshot = await page.screenshot({
          path: `test-results/page-audit-${encodeURIComponent(name)}-${encodeURIComponent(theme)}-${encodeURIComponent(width)}-${encodeURIComponent(lang)}.png`,
          animations: 'disabled',
        });
        await test.info().attach(name, { body: screenshot, contentType: 'image/png' });
      };
      await openSidebar(page);
      await capture('sidebar', '#sidebar');
      if (width > 768) {
        await capture('home', '#topicSetup');
        const model = page.locator('#effortTrigger');
        const mode = page.locator('#topModeSwitch');
        await expect(model).toBeVisible();
        await expect(mode).toBeVisible();
        const modelBox = await model.boundingBox();
        const composerBox = await page.locator('#composerInputWrap').boundingBox();
        expect(modelBox.x).toBeGreaterThanOrEqual(composerBox.x);
        expect(modelBox.x + modelBox.width).toBeLessThanOrEqual(composerBox.x + composerBox.width);
        await model.click();
        const picker = page.locator('.chat-config-pop');
        await expect(picker).toBeVisible();
        await expect(picker).toBeInViewport();
        await capture('model-picker', '.chat-config-pop');
        await page.keyboard.press('Escape');
        await expect(picker).toBeHidden();
      }
      for (const [nav, selector, name] of [
        ['navPlugins', '.plugin-directory', 'plugins'],
        ['navLibrary', '.library-directory', 'library'],
        ['navProjects', '.projects-directory', 'projects'],
        ['navScheduled', '.scheduled-directory', 'scheduled'],
      ]) {
        await page.evaluate((id) => document.getElementById(id)?.click(), nav);
        await capture(name, selector);
        if (name === 'scheduled') {
          const recommendation = page.locator('.scheduled-recommendation').first();
          await expect(recommendation).toBeVisible();
          await expect(recommendation.locator('.scheduled-recommendation-icon')).toHaveCSS(
            'border-top-width',
            '0px',
          );
        }
        const title = page.locator(selector).locator('[data-page-title]').first();
        await expect(title).toBeVisible();
        await expect(title).toHaveCSS(
          'color',
          theme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)',
        );
      }
      for (const [nav, panel, name] of [
        ['navImages', '#imagesPanel', 'images'],
        ['navAssistants', '#assistantsPanel', 'assistants'],
        ['navSites', '#sitesPanel', 'sites'],
      ]) {
        await page.evaluate((id) => document.getElementById(id)?.click(), nav);
        const visibleFrame = page.locator(panel).locator('.creation-surface-frame');
        await expect(visibleFrame).toBeVisible();
        await capture(name, panel + ' .creation-surface-frame');
      }
      await page.evaluate((id) => document.getElementById(id)?.click(), 'navPlugins');
      await page.locator('[data-connector-id="github"] .plugin-directory-card-main').click();
      await capture('plugin-detail', '.plugin-detail-view');
      if (width > 768) {
        const header = page.locator('.plugin-detail-page-header');
        const actions = header.locator('.account-page-actions');
        const headerBox = await header.boundingBox();
        const actionsBox = await actions.boundingBox();
        expect(actionsBox.width).toBeLessThanOrEqual(headerBox.width * 0.42 + 1);
      }
      await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
      await capture('settings', '#settingsPage');
      if (width > 768) {
        await expect(page.locator('#settingsPage .account-page-header')).toHaveCSS(
          'border-bottom-width',
          '1px',
        );
        await expect(
          page.locator('#settingsPage .settings-category-description').first(),
        ).toBeHidden();
      }
      await page.locator('#settingsPage .settings-nav [data-section="models"]').click();
      await capture('models', '#settingsPage .settings-body');
      await expect(page.locator('#addProviderBtn')).toBeVisible();
      const settingsClose = page
        .locator('#settingsPage .account-page-header [data-slot="button"]')
        .first();
      await expect(settingsClose.locator('svg')).toHaveCSS(
        'color',
        theme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)',
      );
      await page.evaluate(() => {
        window.__socratesTestState.actions.showGate();
        window.__socratesTestState.actions.showAuthSignin();
      });
      await capture('login', '#authGate');
      await expect(page.locator('#authSigninEmail')).toBeVisible();
    });
  }
}
