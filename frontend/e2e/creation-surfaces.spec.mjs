import { test, expect } from '@playwright/test';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { openSecondaryDestination, gotoAndSettle } from './_lib.mjs';

test.beforeEach(async ({ page }) => {
  await mockAuthedApp(page);
  const rows = { assistants: [], sites: [], images: [] };
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api\/v2\//, '/api/');
    if (!path.startsWith('/api/creations/')) return route.fallback();
    const respond = (body, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/api/creations/images') {
      if (request.method() === 'GET') return respond({ images: rows.images });
      const image = {
        id: `image-${rows.images.length + 1}`,
        name: `${request.postDataJSON().prompt}.png`,
        url: '/image.png',
      };
      rows.images.unshift(image);
      return respond(image, 201);
    }
    if (path.match(/^\/api\/creations\/images\/[^/]+\/edit$/)) {
      const image = {
        id: `image-${rows.images.length + 1}`,
        name: 'Edited image.png',
        url: '/image.png',
      };
      rows.images.unshift(image);
      return respond(image, 201);
    }
    const type = path.match(/^\/api\/creations\/items\/(assistants|sites)(?:\/([^/]+))?$/);
    if (type) {
      const list = rows[type[1]];
      if (request.method() === 'GET') return respond({ items: list });
      if (request.method() === 'DELETE') {
        rows[type[1]] = list.filter((item) => item.id !== type[2]);
        return respond({}, 204);
      }
      const body = request.postDataJSON();
      if (request.method() === 'POST') {
        const item = {
          id: `${type[1]}-${list.length + 1}`,
          title: body.title,
          source: body.source,
          visibility: 'private',
          version: 1,
        };
        list.unshift(item);
        return respond(item, 201);
      }
      if (request.method() === 'PATCH') {
        const item = list.find((row) => row.id === type[2]);
        Object.assign(item, body);
        item.version += 1;
        return respond(item);
      }
    }
    if (path.match(/^\/api\/creations\/sites\/[^/]+\/publish$/)) {
      const id = path.split('/')[4];
      const item = rows.sites.find((row) => row.id === id);
      item.visibility = request.postDataJSON().visibility;
      return respond({
        id,
        visibility: item.visibility,
        version: item.version,
        url: item.visibility === 'private' ? null : '/s/test-token',
      });
    }
    return respond({ code: 'NOT_FOUND' }, 404);
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
});

test('assistant can be created and started from More', async ({ page }) => {
  await page.locator('#navMore').click();
  await page.getByRole('menuitem', { name: 'Assistants' }).click();
  await expect(page.locator('#assistantsPanel')).toBeVisible();
  const assistantAction = page.getByRole('button', { name: 'Create assistant', exact: true });
  await expect(assistantAction).toHaveCount(1);
  await expect(page.locator('#assistantsPanel .creation-empty').getByRole('button')).toBeVisible();
  await assistantAction.click();
  await expect(page.locator('#assistantsPanel [data-creation-list]')).toHaveCount(0);
  await expect(page.locator('.creation-editor-backdrop')).toHaveCount(0);
  await expect(page.locator('.creation-editor')).toBeVisible();
  await page.screenshot({ path: 'test-results/creation-editor-page.png' });
  await page.locator('.creation-editor [name=title]').fill('Math coach');
  await page.locator('.creation-editor [name=instructions]').fill('Explain one step at a time.');
  await page.locator('.creation-editor [name=starter]').fill('Help me with algebra');
  await page.locator('.creation-editor [type=submit]').click();
  await expect(page.locator('#assistantsPanel .creation-row')).toContainText('Math coach');
  await page.locator('#assistantsPanel [data-action=use]').click();
  await expect(page.locator('#topicSetup')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem('socrates-active-assistant')))
    .toBe('assistants-1');
  await expect(page.locator('#composerRoot')).toContainText('Help me with algebra');
});

test('Sites and scheduled tasks start with editable chat drafts', async ({ page }) => {
  const creationRequests = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      /\/api\/(?:v2\/)?(?:creations\/(?:items\/sites|sites\/generate)|scheduled-tasks|chat\/stream)(?:\?|$)/.test(
        request.url(),
      )
    ) {
      creationRequests.push(request.url());
    }
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#navProjects').click();
  const projectsTitle = page.locator('#projects-directory-title');
  await expect(projectsTitle).toBeVisible();
  const projectsHeading = await projectsTitle.boundingBox();

  await openSecondaryDestination(page, 'sites');
  const sitesTitle = page.locator('#sitesPanel h1');
  await expect(sitesTitle).toBeVisible();
  const sitesHeading = await sitesTitle.boundingBox();
  expect(sitesHeading?.x).toBeCloseTo(projectsHeading?.x, 0);
  await expect(sitesTitle).toBeInViewport();
  const buildInChat = page.locator('.creation-sites-new');
  await expect(buildInChat).toHaveAccessibleName('Build in chat');
  await buildInChat.click();
  await expect(page.locator('#sitesPanel')).toBeHidden();
  await expect(page.locator('#topicSetup')).toBeVisible();
  await expect(page.locator('#composerRoot [data-extension-key="createSite"]')).toBeVisible();
  await expect(page.locator('#composerRoot .rich-composer-editor')).toContainText(
    'Help me build a website:',
  );
  await expect(page.locator('.creation-editor[data-editor="sites"]')).toHaveCount(0);

  await openSecondaryDestination(page, 'scheduled');
  await page.getByRole('button', { name: 'Schedule in chat' }).click();
  await expect(page.locator('#topicSetup')).toBeVisible();
  await expect(page.locator('#composerRoot .rich-composer-editor')).toContainText(
    'Help me schedule a task:',
  );
  await openSecondaryDestination(page, 'scheduled');
  await page.getByRole('button', { name: /Daily briefing/ }).click();
  await expect(page.locator('#composerRoot .rich-composer-editor')).toContainText(
    'Schedule a brief daily planning prompt based on the goals I provide.',
  );
  await expect(page.locator('#taskForm')).toBeHidden();
  expect(creationRequests).toEqual([]);
});

test('image gallery supports generation and editing', async ({ page }) => {
  await page.locator('#navMore').click();
  await page.getByRole('menuitem', { name: 'Images' }).click();
  await expect(page.locator('#imagesPanel [data-page-actions]')).toHaveCount(0);
  await expect(page.locator('#creationImageForm [type=submit]')).toBeVisible();
  await page.locator('#creationImageForm [name=prompt]').fill('A quiet library');
  await page.locator('#creationImageForm [name=model]').fill('image-model');
  await page.locator('#creationImageForm [type=submit]').click();
  await expect(page.locator('#imagesPanel .creation-image-card')).toHaveCount(1);
  await page.locator('#imagesPanel [data-action=edit-image]').click();
  await page.locator('#creationImageForm [name=prompt]').fill('Add morning light');
  await page.locator('#creationImageForm [type=submit]').click();
  await expect(page.locator('#imagesPanel .creation-image-card')).toHaveCount(2);
});

test('settings exposes appearance, language and model configuration', async ({ page }) => {
  await page.locator('#apiSettingsBtn').click();
  await expect(page.locator('.settings-page')).toBeVisible();
  await expect(page.getByRole('button', { name: 'General' })).toBeVisible();
  await page.getByRole('button', { name: 'Models & voice' }).click();
  await expect(page.locator('#providerList')).toBeAttached();
  await expect(
    page.locator('.settings-pane:not([hidden]) input[placeholder="gpt-image-1"]'),
  ).toBeVisible();
});

test('new pages and settings fit a phone viewport in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let hasSite = false;
  const site = { id: 'site-1', title: 'Study notes', source: '<p>Study notes</p>' };
  await page.route(/\/api\/(?:v2\/)?creations\/items\/sites(?:\?|$)/, (route) =>
    route.fulfill({ json: { items: hasSite ? [site] : [] } }),
  );
  for (const theme of ['dark', 'light']) {
    hasSite = false;
    await page.evaluate((value) => localStorage.setItem('socrates-theme', value), theme);
    await gotoAndSettle(page, '/sites');
    await expect(page.locator('html')).toHaveAttribute('data-mode', theme);
    await expect(page.locator('#sitesPanel')).toBeInViewport();
    const viewToggle = page.locator('#sitesPanel .ui-page-view-toggle');
    await expect(page.getByText('No sites yet', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Build in chat', exact: true })).toHaveCount(1);
    await expect(page.locator('#sitesPanel .creation-empty').getByRole('button')).toBeVisible();
    await expect(viewToggle).toHaveCount(0);
    await page.screenshot({
      path: `test-results/socrates-reference-mobile-sites-empty-${encodeURIComponent(theme)}-390x844.png`,
    });

    hasSite = true;
    await gotoAndSettle(page, '/sites');
    await expect(page.locator('.creation-row').getByText(site.title)).toBeVisible();
    const viewOptions = viewToggle.locator('[data-slot="toggle-group-item"]');
    await expect(viewOptions).toHaveCount(2);
    for (const option of await viewOptions.all()) {
      await expect(option).toHaveCSS('height', '44px');
      await expect(option).toHaveCSS('border-radius', '999px');
    }
    await viewOptions.nth(0).click();
    await expect(viewOptions.nth(0)).toHaveAttribute('aria-checked', 'true');
    await viewOptions.nth(1).click();
    await expect(viewOptions.nth(1)).toHaveAttribute('aria-checked', 'true');
    await expect(viewToggle.getByRole('radio', { checked: true })).toHaveCount(1);
    await page.getByRole('searchbox', { name: 'Search sites' }).fill('unmatched term');
    await expect(page.getByText('No matching results', { exact: true })).toBeVisible();
    await page.getByRole('searchbox', { name: 'Search sites' }).clear();
    await page.screenshot({
      path: `test-results/socrates-reference-mobile-sites-list-${encodeURIComponent(theme)}-390x844.png`,
    });
    const sizes = await page.evaluate(() => ({
      panel: document.getElementById('sitesPanel').getBoundingClientRect().width,
      viewport: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    expect(sizes.panel).toBeLessThanOrEqual(sizes.viewport + 2);
    expect(sizes.scroll).toBeLessThanOrEqual(sizes.viewport + 2);
  }
  await page.evaluate(() => window.__socratesLegacy.navigation.openSettings());
  await expect(page.locator('.settings-page')).toBeInViewport();
  await expect(page.locator('.settings-nav')).toBeVisible();
});
