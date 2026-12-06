import { test, expect } from '@playwright/test';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

test.use({ hasTouch: true, isMobile: true });

const files = [
  {
    id: 'file-a',
    name: 'Very long research synthesis filename that must not push actions off the screen.md',
    kind: 'text',
    size: 1234,
    uploadedAt: '2026-10-01T12:00:00Z',
  },
  {
    id: 'file-b',
    name: 'chart.png',
    kind: 'image',
    size: 4567,
    uploadedAt: '2026-10-01T12:00:00Z',
  },
];

async function assertFits(frame) {
  await expect(frame).toBeVisible();
  await expect
    .poll(() =>
      frame.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return (
          rect.left >= -1 &&
          rect.right <= innerWidth + 1 &&
          node.scrollWidth <= node.clientWidth + 1
        );
      }),
    )
    .toBe(true);
}

for (const width of [320, 390, 430]) {
  test(`touch directories fit a ${width}px viewport and library controls work`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 680 });
    const capture = async (name) => {
      await testInfo.attach(name, { body: await page.screenshot(), contentType: 'image/png' });
    };
    await mockAuthedApp(page, { lang: 'en' });
    await page.route(/\/api\/(?:v2\/)?files(?:\?|$)/, (route) =>
      route.fulfill({ json: { files, hasMore: false } }),
    );
    await page.route(/\/api\/(?:v2\/)?projects(?:\?|$)/, (route) =>
      route.fulfill({
        json: {
          projects: [
            { id: 'project-a', name: 'Socrates' },
            { id: 'project-b', name: 'Energy systems research' },
            { id: 'project-c', name: 'AI research' },
          ],
        },
      }),
    );
    await page.route(/\/api\/(?:v2\/)?scheduled-tasks(?:\?|$)/, (route) =>
      route.fulfill({
        json: {
          tasks: [
            {
              id: 'task-mobile',
              title: 'Daily research briefing',
              prompt: 'Read papers',
              status: 'active',
              frequency: 'daily',
            },
          ],
        },
      }),
    );
    await page.goto('/');
    await waitForAppShell(page);
    async function open(id, selector) {
      /* Directory pages hide the chat top bar and carry the drawer toggle in
         their own header row (2026-11-29 reference). */
      await page.locator('#sidebarOpenBtn:visible, .ui-page-sidebar-toggle:visible').first().tap();
      const secondary = {
        '#navPlugins': /^(Plugins|插件)$/,
        '#navScheduled': /^(Scheduled|定时任务)$/,
      }[id];
      if (secondary) {
        await page.locator('#navMore').tap();
        await page.locator('#moreNavPopover').getByRole('menuitem', { name: secondary }).tap();
      } else {
        await page.locator(id).tap();
      }
      const frame = page.locator(selector);
      await assertFits(frame);
      return frame;
    }

    const library = await open('#navLibrary', '.library-directory');
    const search = library.locator('.library-search-pill input');
    await expect(search).toHaveCSS('font-size', '16px');
    await search.fill('chart');
    await expect(library.locator('.library-row')).toHaveCount(1);
    await search.fill('');
    await expect(library.locator('.library-row')).toHaveCount(2);
    /* 2026-11-29 「全部」 reference: the grid/list pair sits at the left of
       the column and the grid view stacks one full-width rounded tile per
       item with its caption centered underneath. */
    const viewToggle = library.locator('.library-view-switcher [data-slot="toggle-group-item"]');
    await viewToggle.first().tap();
    await expect(library.locator('.library-list')).toHaveClass(/view-grid/);
    await expect(library.locator('.ui-collection-body')).toHaveCSS('display', 'grid');
    const rows = library.locator('.library-row');
    const first = await rows.first().boundingBox();
    const second = await rows.nth(1).boundingBox();
    expect(Math.abs(second.x - first.x)).toBeLessThan(2);
    expect(second.y).toBeGreaterThan(first.y + first.height - 1);
    await expect(rows.first().locator('.library-file-icon')).toHaveCSS('border-radius', '28px');
    await assertFits(library);
    await capture('library-grid');
    await viewToggle.last().tap();
    await expect(library.locator('.library-list')).toHaveClass(/view-list/);
    const more = rows.first().locator('.library-row-more-btn');
    await expect(more).toHaveCSS('height', '44px');
    await more.tap();
    /* The SDK Menu.Content takes no className; the open menu is the only role=menu. */
    const fileMenu = page.getByRole('menu');
    await expect(fileMenu).toBeInViewport();
    await expect(fileMenu.getByRole('menuitem')).toHaveCount(3);
    await capture('library-menu');
    await page.keyboard.press('Escape');
    await expect(fileMenu).toBeHidden();
    await expect(more).toBeFocused();

    const projects = await open('#navProjects', '.projects-directory');
    await expect(projects.locator('.ui-page-search input')).toHaveCSS('font-size', '16px');
    await expect(projects.locator('.project-row')).toHaveCount(3);
    await expect(projects.locator('.project-row').first()).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );
    await capture('projects');
    const plugins = await open('#navPlugins', '.plugin-directory');
    await expect(plugins.locator('.plugin-directory-search input')).toHaveCSS('font-size', '16px');
    await capture('plugins');
    const scheduled = await open('#navScheduled', '.scheduled-directory');
    await expect(scheduled.locator('.ui-page-search input')).toHaveCSS('font-size', '16px');
    const task = scheduled.locator('.task-row').first();
    await expect(task).toBeVisible();
    await expect(task.locator('.task-inline-action').first()).toBeHidden();
    await capture('scheduled');
    await task.locator('.task-more-btn').tap();
    const taskMenu = page.getByRole('menu');
    await expect(taskMenu).toBeInViewport();
    await expect(taskMenu.getByRole('menuitem')).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(taskMenu).toBeHidden();
    await assertFits(scheduled);
  });
}
