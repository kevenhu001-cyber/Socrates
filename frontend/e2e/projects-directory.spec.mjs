// e2e/projects-directory.spec.mjs — Projects workspace page geometry.
//
// Contract: the directory header stays a compact single-line title plus a
// one-line description, the filter toggle rail and its items keep reference
// proportions, and the search field/action stay inside the header row. The
// page must keep working in both the populated and empty states.

import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const PROJECTS = {
  projects: [
    {
      id: 'p1',
      name: 'Thesis research',
      description: 'Sources and drafts',
      memoryMode: 'default',
      updatedAt: '2026-09-20T10:00:00.000Z',
    },
    {
      id: 'p2',
      name: 'Exam prep',
      description: 'Practice questions',
      updatedAt: '2026-09-18T08:30:00.000Z',
    },
  ],
};

async function openProjects(page, { withProjects }) {
  await mockAuthedApp(page);
  if (withProjects) {
    await page.route(/\/api\/(v2\/)?projects(\?|$)/, (route) => {
      if (route.request().method() === 'GET') {
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(PROJECTS),
        });
      } else {
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true }),
        });
      }
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.click('#navProjects');
  await expect(page.locator('#projects-directory-title')).toBeVisible();
  await expect(page.locator('.projects-directory .ui-page-eyebrow')).toHaveText('Workspace');
}

test('projects directory header, tabs, and search keep compact geometry', async ({ page }) => {
  await openProjects(page, { withProjects: true });
  await expect(page.locator('.project-row')).toHaveCount(PROJECTS.projects.length);
  await expect(page.locator('.projects-directory .ui-page-search svg')).toHaveAttribute(
    'data-icon-source',
    'openai-apps-sdk',
  );
  await expect(page.locator('.project-row .project-icon svg').first()).toHaveAttribute(
    'data-icon-source',
    'openai-apps-sdk',
  );

  const geometry = await page.evaluate(() => {
    const box = (selector) => {
      const node = document.querySelector(selector);
      const rect = node?.getBoundingClientRect();
      return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
    };
    const desc = document.querySelector('.ui-page-description');
    const descStyle = desc ? getComputedStyle(desc) : null;
    return {
      head: box('.ui-page-header'),
      toolbar: box('.ui-page-toolbar'),
      descHeight: desc?.getBoundingClientRect().height ?? null,
      descWraps: desc && descStyle ? desc.scrollWidth > desc.clientWidth + 1 : null,
      search: box('.ui-page-search'),
      tabs: box('.ui-page-tabs'),
      tabButton: box('.ui-page-tabs [data-slot="toggle-group-item"]'),
    };
  });

  /* Header: group eyebrow + title + one-line description, not the old
     oversized block. The eyebrow adds one 18px line to the compact stack. */
  expect(geometry.head?.height ?? 0).toBeLessThanOrEqual(96);
  expect(geometry.descHeight ?? 99).toBeLessThanOrEqual(24);
  expect(geometry.descWraps).toBe(false);
  /* Search stays the compact field inside the header row. */
  expect(geometry.search?.width ?? 0).toBeGreaterThanOrEqual(240);
  expect(geometry.search?.width ?? 999).toBeLessThanOrEqual(480);
  expect(geometry.toolbar?.y ?? 0).toBeGreaterThanOrEqual(
    (geometry.head?.y ?? 0) + (geometry.head?.height ?? 0),
  );
  /* Tab rail and pills. */
  expect(geometry.tabs?.height ?? 0).toBeLessThanOrEqual(48);
  expect(geometry.tabButton?.height ?? 0).toBeLessThanOrEqual(36);

  const allProjects = page.getByRole('radio', { name: 'All', exact: true });
  const ownedProjects = page.getByRole('radio', { name: 'Created by you', exact: true });
  await expect(allProjects).toHaveAttribute('aria-checked', 'true');
  await allProjects.focus();
  await page.keyboard.press('ArrowRight');
  await expect(ownedProjects).toBeFocused();
  await page.keyboard.press('Space');
  await expect(ownedProjects).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.project-row')).toHaveCount(PROJECTS.projects.length);
  await page.screenshot({ path: 'test-results/shadcn-project-filter-desktop.png', fullPage: true });
});

test('projects directory empty state keeps the same compact chrome', async ({ page }) => {
  await openProjects(page, { withProjects: false });
  const empty = page.locator('.projects-directory .ui-page-empty');
  await expect(empty).toBeVisible();

  const tabsHeight = await page
    .locator('.ui-page-tabs')
    .evaluate((el) => el.getBoundingClientRect().height);
  expect(tabsHeight).toBeLessThanOrEqual(48);
  const titleBox = await page.locator('#projects-directory-title').boundingBox();
  expect(titleBox?.height ?? 0).toBeLessThanOrEqual(40);
});

test('typed project actions create, edit, and open a workspace from API data', async ({ page }) => {
  await mockAuthedApp(page, { lang: 'en' });
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname.replace('/api/v2', '/api');
    if (!pathname.startsWith('/api/projects')) {
      await route.fallback();
      return;
    }
    if (request.method() === 'GET' && pathname === '/api/projects') {
      await route.fulfill({ json: PROJECTS });
      return;
    }
    const body = request.postDataJSON?.() || {};
    if (request.method() === 'POST') {
      await route.fulfill({ json: { project: { id: 'project-new', ...body } }, status: 201 });
      return;
    }
    if (request.method() === 'PATCH') {
      await route.fulfill({ json: { project: { id: 'project-new', ...body } } });
      return;
    }
    await route.fulfill({ json: { ok: true } });
  });
  await page.route(/\/api\/(?:v2\/)?chat-turns(?:\?|$)/, async (route) => {
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        created: true,
        turn: {
          id: '33333333-3333-4333-8333-333333333333',
          sessionId: '22222222-2222-4222-8222-222222222222',
          clientTurnId: 'project-workspace-test',
          status: 'queued',
          model: null,
          generation: 0,
          fullText: null,
          fullReasoning: null,
          toolCalls: [],
          usage: null,
          error: null,
        },
      }),
    });
  });
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: 'data: [DONE]\n\n',
    });
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.locator('#navProjects').click();

  await page.locator('.projects-directory .projects-create-button').click();
  const form = page.locator('#projectForm');
  await page.screenshot({
    path: 'test-results/project-memory-mode-dialog.png',
    fullPage: true,
    animations: 'disabled',
  });
  await form.locator('[name="name"]').fill('Reading project');
  await form.locator('[name="description"]').fill('Texts and notes');
  await form.locator('[name="memoryMode"]').selectOption('project-only');
  const createRequest = page.waitForRequest(
    (request) =>
      request.method() === 'POST' && /\/api\/(v2\/)?projects(?:\?|$)/.test(request.url()),
  );
  const createResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      /\/api\/(v2\/)?projects(?:\?|$)/.test(response.url()),
  );
  await form.locator('button[type="submit"]').click();
  expect((await createRequest).postDataJSON()).toMatchObject({
    name: 'Reading project',
    description: 'Texts and notes',
    memoryMode: 'project-only',
  });
  expect(await (await createResponse).json()).toMatchObject({
    project: { id: 'project-new', name: 'Reading project' },
  });
  await expect(page.locator('.msg-toast').filter({ hasText: 'Project created' })).toBeVisible();

  const project = page.locator('.project-row', { hasText: 'Reading project' });
  await expect(project).toBeVisible();
  await project.locator('.workspace-icon-action').click();
  await expect(page.locator('#projectForm [name="name"]')).toHaveValue('Reading project');
  await expect(page.locator('#projectForm [name="memoryMode"]')).toHaveValue('project-only');
  await page.locator('#projectForm [name="name"]').fill('Reading and writing');
  const updateRequest = page.waitForRequest(
    (request) =>
      request.method() === 'PATCH' && /\/api\/(v2\/)?projects(?:\/|\?)/.test(request.url()),
  );
  await page.locator('#projectForm button[type="submit"]').click();
  expect((await updateRequest).postDataJSON()).toMatchObject({
    name: 'Reading and writing',
    memoryMode: 'project-only',
  });
  await expect(page.locator('.project-row', { hasText: 'Reading and writing' })).toBeVisible();

  await page.locator('.project-main', { hasText: 'Reading and writing' }).click();
  await expect(page.locator('#workspaceDialog .project-workspace-actions')).toBeVisible();
  await expect(page.locator('#projectRunHistory')).toBeVisible();

  await page.locator('#workspaceDialog [data-action="new-chat"]').click();
  await expect(page.locator('#workspaceDialog')).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => window.__socratesTestState.session().currentProjectId))
    .toBe('project-new');
  expect(await page.evaluate(() => window._nextProjectId)).toBeUndefined();

  await page.locator('#composerRoot .rich-composer-editor').fill('Start a project chat');
  await page.evaluate(() => {
    window.__projectSessionPromise = window.startSession();
  });
  await expect(page.locator('#chatView')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.__socratesTestState.session().currentProjectId))
    .toBe('project-new');
  await page.evaluate(() => window.__projectSessionPromise);
  expect(await page.evaluate(() => window._nextProjectId)).toBeUndefined();
});
