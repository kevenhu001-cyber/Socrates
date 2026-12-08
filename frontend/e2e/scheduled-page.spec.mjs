import { test, expect } from '@playwright/test';
import { openSecondaryDestination, gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const SCHEDULED_TASKS = [
  {
    id: 'task-active',
    title: 'Morning briefing',
    prompt: 'Summarize my newsletter and saved topics.',
    frequency: 'daily',
    nextRunAt: '2026-10-10T08:00:00.000Z',
    status: 'active',
    lastRunAt: null,
    runCount: 0,
  },
  {
    id: 'task-paused',
    title: 'Weekly research pulse',
    prompt: 'Compare new work on robotics.',
    frequency: 'weekly',
    nextRunAt: null,
    status: 'paused',
    lastRunAt: '2026-10-08T08:00:00.000Z',
    runCount: 1,
  },
  {
    id: 'task-completed',
    title: 'Project review',
    prompt: 'Review my project milestone.',
    frequency: 'once',
    nextRunAt: null,
    status: 'completed',
    lastRunAt: '2026-10-07T08:00:00.000Z',
    runCount: 1,
  },
];

test('scheduled task list searches, filters active tasks, and dispatches row actions', async ({
  page,
}) => {
  await mockAuthedApp(page, { lang: 'en' });
  let tasks = SCHEDULED_TASKS.map((task) => ({ ...task }));
  const runRequests = [];

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v2/', '/api/');
    if (path === '/api/scheduled-tasks' && request.method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ tasks }),
      });
      return;
    }
    const runMatch = path.match(/\/api\/scheduled-tasks\/([^/]+)\/run$/);
    if (runMatch && request.method() === 'POST') {
      runRequests.push(decodeURIComponent(runMatch[1]));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      });
      return;
    }
    const taskMatch = path.match(/\/api\/scheduled-tasks\/([^/]+)$/);
    if (taskMatch && request.method() === 'PATCH') {
      const patch = request.postDataJSON();
      tasks = tasks.map((task) =>
        task.id === decodeURIComponent(taskMatch[1]) ? { ...task, ...patch } : task,
      );
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      });
      return;
    }
    await route.fallback();
  });

  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await openSecondaryDestination(page, 'scheduled');
  await expect(page.locator('.scheduled-directory')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Scheduled', level: 1 })).toBeVisible();
  await expect(page.locator('.task-row')).toHaveCount(3);
  const templates = page.locator('.scheduled-template-disclosure');
  await expect(templates).not.toHaveAttribute('open');
  await templates.locator('summary').click();
  await expect(templates.getByRole('button').first()).toBeVisible();

  const search = page.locator('.ui-page-search input');
  await search.fill('newsletter');
  await expect(page.locator('.task-row')).toHaveCount(1);
  await expect(page.locator('.task-row')).toContainText('Morning briefing');
  await search.fill('');

  await page.locator('.scheduled-filter-tabs [role="radio"]').nth(1).click();
  await expect(page.locator('.scheduled-recommendation')).toHaveCount(0);
  await expect(page.locator('.task-row')).toHaveCount(1);
  await expect(page.locator('.task-row')).toContainText('Morning briefing');

  const runRequest = page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      /\/api\/(v2\/)?scheduled-tasks\/task-active\/run(?:\?|$)/.test(request.url()),
  );
  await page.locator('.task-row .task-more-btn').click();
  await page.getByRole('menuitem', { name: 'Run now' }).click();
  await runRequest;
  await expect.poll(() => runRequests).toEqual(['task-active']);

  await page.locator('.task-row .task-more-btn').click();
  await page.getByRole('menuitem', { name: /Pause/ }).click();
  await expect(page.locator('.ui-page-empty')).toContainText('No active tasks');
  await expect(page.locator('.task-row')).toHaveCount(0);
});

test('scheduled page uses shimmer skeletons while tasks are loading', async ({ page }) => {
  await mockAuthedApp(page, { lang: 'en' });
  let releaseTasks;
  const tasksResponse = new Promise((resolve) => {
    releaseTasks = resolve;
  });

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v2/', '/api/');
    if (path === '/api/scheduled-tasks' && request.method() === 'GET') {
      await tasksResponse;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ tasks: [] }),
      });
      return;
    }
    await route.fallback();
  });

  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await openSecondaryDestination(page, 'scheduled');

  const loading = page.locator('.workspace-loading-scheduled');
  await expect(loading).toBeVisible();
  await expect(loading.locator('.ui-page-header h1')).toBeVisible();
  await expect(loading.locator('.ui-page-description')).toContainText(/loading/i);
  await expect(loading.locator('.workspace-skeleton-create')).toBeVisible();
  await expect(loading.locator('.workspace-skeleton-shimmer')).toHaveCount(27);

  releaseTasks();
  await expect(page.locator('.scheduled-directory')).toBeVisible();
  await expect(page.locator('.scheduled-discovery-create')).toBeVisible();
  await expect(page.locator('.scheduled-recommendation')).toHaveCount(5);
});

test('scheduled loading failure offers an explicit retry', async ({ page }) => {
  await mockAuthedApp(page, { lang: 'en' });
  let available = false;
  await page.route(/\/api\/(v2\/)?scheduled-tasks(?:\?|$)/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({
      status: available ? 200 : 503,
      contentType: 'application/json',
      body: JSON.stringify(available ? { tasks: [] } : { error: 'Unavailable' }),
    });
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await openSecondaryDestination(page, 'scheduled');
  const emptyError = page.locator('.scheduled-directory [data-page-error="initial"]');
  await expect(emptyError.getByRole('alert')).toHaveAttribute('data-color', 'danger');
  const retry = emptyError.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeVisible();
  available = true;
  await retry.click();
  await expect(page.locator('.scheduled-discovery-create')).toBeVisible();
  await expect(retry).toHaveCount(0);
});

test('scheduled refresh alert leaves the visible task in place and can retry', async ({ page }) => {
  await mockAuthedApp(page, { lang: 'en' });
  let available = true;
  await page.route(/\/api\/(v2\/)?scheduled-tasks(?:[/?]|$)/, async (route) => {
    const request = route.request();
    if (request.method() === 'POST' && /\/task-active\/run$/.test(request.url())) {
      available = false;
      return route.fulfill({ json: { ok: true } });
    }
    if (request.method() !== 'GET') return route.fallback();
    return route.fulfill({
      status: available ? 200 : 503,
      json: available ? { tasks: [SCHEDULED_TASKS[0]] } : { error: 'Unavailable' },
    });
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await openSecondaryDestination(page, 'scheduled');
  const task = page.locator('.task-row').filter({ hasText: 'Morning briefing' });
  await expect(task).toBeVisible();
  await task.locator('.task-more-btn').click();
  await page.getByRole('menuitem', { name: 'Run now' }).click();
  const alert = page.locator('.scheduled-directory [data-page-error="refresh"]');
  await expect(alert).toHaveRole('alert');
  await expect(alert.locator('[data-variant="soft"][data-color="warning"]')).toBeVisible();
  await expect(task).toBeVisible();
  available = true;
  await alert.getByRole('button', { name: 'Retry' }).click();
  await expect(alert).toHaveCount(0);
  await expect(task).toBeVisible();
});
