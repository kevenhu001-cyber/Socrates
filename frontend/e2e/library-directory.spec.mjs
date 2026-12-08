// e2e/library-directory.spec.mjs — Library (资料库) file rows.
//
// Contract for the file list:
//   1. The row selection checkbox is hidden until the row is hovered,
//      selected, or the checkbox itself is focused.
//   2. The thumbnail box renders a glyph for the item's file type
//      (via files.kind, falling back to the filename extension).

import { test } from './_state-fixture.mjs';
import { expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const FILES = {
  files: [
    {
      id: 'f1',
      name: 'country_risk_data.csv',
      kind: 'text',
      size: 1024,
      uploadedAt: '2026-08-18T18:59:37.981Z',
    },
    {
      id: 'f2',
      name: 'grid_mapping.png',
      kind: 'image',
      size: 82944,
      uploadedAt: '2026-08-15T13:05:29.226Z',
    },
    {
      id: 'f3',
      name: 'lecture_notes.pdf',
      kind: 'pdf',
      size: 240000,
      uploadedAt: '2026-08-13T10:00:00.000Z',
    },
    {
      id: 'f4',
      name: 'lab_report.docx',
      kind: 'docx',
      size: 45000,
      uploadedAt: '2026-08-12T10:00:00.000Z',
    },
  ],
  hasMore: false,
};

test.beforeEach(async ({ page }) => {
  await mockAuthedApp(page);
  await page.route(/\/api\/(v2\/)?files(\?|$)/, (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FILES) });
  });
  await page.route(/\/api\/(v2\/)?artifacts(\?|$)/, (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ artifacts: [] }),
    });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);
  await page.click('#navLibrary');
  await expect(page.locator('.library-row')).toHaveCount(FILES.files.length);
});

const row = (page, name) => page.locator('.library-row', { hasText: name });

test('library directory leads with its page title and purpose', async ({ page }) => {
  const header = page.locator('.library-directory [data-page-header]');
  await expect(header.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
  await expect(header.locator('.ui-page-description')).toHaveText(
    'Files and items you have added or created.',
  );
  await expect(header.locator('.ui-page-eyebrow')).toHaveCount(0);
});

test('file previews share the detail shell and ignore stale content responses', async ({
  page,
}) => {
  let releaseFirst;
  const firstResponse = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  await page.route(/\/files\/f1\/content/, async (route) => {
    await firstResponse;
    await route.fulfill({ json: { ok: true, text: 'Old file response' } });
  });
  await page.route(/\/files\/f4\/raw/, async (route) => {
    await route.fulfill({ status: 404, body: 'Missing document' });
  });
  /* Dispatch the row icon click directly so the test can focus on detail
     ownership and the stale-response race rather than row hit testing. */
  const openRow = (name) =>
    row(page, name)
      .locator('.library-file-icon')
      .evaluate((el) => el.click());
  await openRow('country_risk_data.csv');
  await expect(page.locator('.detail-surface')).toBeVisible();
  await expect(page.locator('.detail-heading h2')).toHaveText('country_risk_data.csv');
  await openRow('lab_report.docx');
  await expect(page.locator('.doc-preview-status')).toBeVisible();
  await expect(page.locator('.detail-heading h2')).toHaveText('lab_report.docx');
  await expect(page.locator('.detail-download')).toHaveAttribute('href', '/api/v2/files/f4/raw');
  await expect(page.locator('.library-file-preview-text')).toHaveCount(0);
  const firstCompleted = page.waitForResponse(/\/files\/f1\/content/);
  releaseFirst();
  await firstCompleted;
  await expect(page.locator('.doc-preview-status')).toBeVisible();
  await expect(page.locator('.detail-heading h2')).toHaveText('lab_report.docx');
  await expect(page.locator('.library-file-preview-text')).toHaveCount(0);
  await expect(page.locator('.detail-surface')).toHaveCount(1);
  await expect(page.locator('#workspaceDialog')).toHaveCount(0);
  await page.locator('.detail-close').click();
  await expect(page.locator('.detail-root')).toBeHidden();
});

test('image preview recognises a filename without MIME, reports failure and retries in place', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let attempts = 0;
  await page.route(/\/files\/f2\/raw\?inline=1$/, (route) => {
    attempts += 1;
    if (attempts === 1) return route.fulfill({ status: 503, body: 'Unavailable' });
    return route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      ),
    });
  });
  const filename = row(page, 'grid_mapping.png').locator('.library-open-item');
  await filename.click();
  const detail = page.locator('.detail-surface');
  await expect(detail.getByRole('alert')).toContainText('Could not load this file for preview.');
  await expect(detail.locator('.detail-download')).toHaveAttribute('href', '/api/v2/files/f2/raw');
  await detail.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(detail.getByRole('img', { name: 'grid_mapping.png' })).toBeVisible();
  await expect(detail.locator('img')).toHaveJSProperty('naturalWidth', 1);
  await expect(detail.getByRole('alert')).toHaveCount(0);
  expect(attempts).toBe(2);
  await detail.locator('.detail-close').click();
  await expect(filename).toBeFocused();
});

test('directory headings and actions align without occupying the phone app bar', async ({
  page,
}) => {
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => window.__socratesLegacy.navigation.openNav('plugins'));
    await expect(page.locator('.plugin-directory')).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
      const panel = document.getElementById('pluginsPanel');
      if (panel) await Promise.all(panel.getAnimations().map((a) => a.finished));
    });
    const plugin = await page.locator('.plugin-directory [data-page-title]').boundingBox();
    await page.evaluate(() => window.__socratesLegacy.navigation.openNav('library'));
    await expect(page.locator('.library-directory')).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
      const panel = document.getElementById('libraryPanel');
      if (panel) await Promise.all(panel.getAnimations().map((a) => a.finished));
    });
    const title = await page.locator('#library-directory-title').boundingBox();
    const actions = await page.locator('.library-directory [data-page-actions]').boundingBox();
    const appBar = await page.locator('.top-bar').boundingBox();
    if (width > 768) {
      /* 2026-11-29 「全部」 reference: on desktop the library keeps the phone
         structure in its own centered ~720px column, so its title lines up
         with that column (the search pill) rather than the wider plugin
         grid; both titles still share one baseline row. */
      const search = await page.locator('.library-search-pill').boundingBox();
      expect(Math.abs(title.x - search.x)).toBeLessThan(1);
      expect(search.width).toBeLessThanOrEqual(721);
    } else {
      expect(Math.abs(title.x - plugin.x)).toBeLessThan(1);
    }
    expect(Math.abs(title.y - plugin.y)).toBeLessThanOrEqual(1);
    expect(title.height).toBe(plugin.height);
    /* Desktop directory pages hide the empty chat bar; the phone keeps it
       for the hamburger and page title. */
    if (appBar) expect(title.y).toBeGreaterThan(appBar.y + appBar.height);
    if (width > 768) {
      expect(Math.abs(actions.y - title.y)).toBeLessThan(1);
    } else {
      /* 2026-11-29 phone reference: title and the 36px "+" disc share the
         48px header row, centred on the same line. */
      expect(Math.abs(actions.y + actions.height / 2 - (title.y + title.height / 2))).toBeLessThan(
        1,
      );
    }
    expect(actions.x).toBeGreaterThan(title.x + title.width);
    expect(actions.x + actions.width).toBeLessThanOrEqual(width - 16);
  }
  await page.evaluate(() => {
    if (!document.querySelector('#sidebar').classList.contains('collapsed'))
      window.__socratesTestState.actions.toggleSidebar();
  });
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.library-new-pill').click(),
  ]);
  expect(chooser.isMultiple()).toBe(true);
  await expect(page.locator('.library-settings-btn')).toHaveCount(0);
});

test('library filters and view mode use shadcn stateful controls', async ({ page }) => {
  const filterButton = page.locator('.library-tool-btn');
  await filterButton.focus();
  await page.keyboard.press('ArrowDown');
  const options = page.getByRole('menuitemradio');
  await expect(options).toHaveCount(7);
  await expect(options.first()).toBeFocused();
  await expect(options.first()).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('.library-row')).toHaveCount(1);
  await expect(filterButton).toHaveAttribute('aria-expanded', 'false');
  await expect(filterButton).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(options.nth(1)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(filterButton).toBeFocused();

  const viewToggle = page.locator('.library-view-switcher.ui-page-view-toggle');
  const viewOptions = viewToggle.locator('[data-slot="toggle-group-item"]');
  await expect(viewOptions).toHaveCount(2);
  await expect(viewToggle.locator('[aria-checked="true"]')).toHaveCount(1);
  const gridView = viewOptions.nth(0);
  const listView = viewOptions.nth(1);
  await expect(listView).toHaveAttribute('aria-checked', 'true');
  await gridView.click();
  await expect(gridView).toHaveAttribute('aria-checked', 'true');
  await expect(viewToggle.locator('[aria-checked="true"]')).toHaveCount(1);
  await expect(page.locator('.library-list')).toHaveClass(/view-grid/);
  await page.screenshot({
    path: 'test-results/shadcn-library-controls-desktop.png',
    fullPage: true,
  });
});

test('selection checkbox only appears on hover, selection or focus', async ({ page }) => {
  const csv = row(page, 'country_risk_data.csv');
  const label = csv.locator('.library-checkbox-label');

  expect(await label.evaluate((n) => getComputedStyle(n).opacity)).toBe('0');

  await csv.hover();
  await expect(label).toHaveCSS('opacity', '1');

  await page.mouse.move(720, 40);
  await expect(label).toHaveCSS('opacity', '0');

  // A selected row keeps its checkbox visible without hover.
  await csv.locator('.library-checkbox').click();
  await expect(csv.locator('.library-checkbox')).toBeChecked();
  await expect(csv).toHaveClass(/library-row-selected/);
  await expect(label).toHaveCSS('opacity', '1');

  // Keyboard focus also reveals it again after deselection.
  await csv.locator('.library-checkbox').click();
  await expect(csv.locator('.library-checkbox')).not.toBeChecked();
  await page.evaluate(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined,
  );
  await page.mouse.move(720, 40);
  await expect(label).toHaveCSS('opacity', '0');
  await csv.locator('.library-checkbox [role="checkbox"]').focus();
  await expect(label).toHaveCSS('opacity', '1');
});

test('thumbnail box uses distinct official glyphs for files and pictures', async ({ page }) => {
  async function shapes(name) {
    const icon = row(page, name).locator('.library-file-icon svg');
    await expect(icon).toHaveAttribute('data-icon-source', 'openai-apps-sdk');
    return icon
      .locator('path[d]')
      .evaluateAll((paths) => paths.map((path) => path.getAttribute('d')));
  }

  const csv = await shapes('country_risk_data.csv');
  const png = await shapes('grid_mapping.png');
  const pdf = await shapes('lecture_notes.pdf');
  const docx = await shapes('lab_report.docx');
  expect(csv.length).toBeGreaterThan(0);
  expect(png.length).toBeGreaterThan(0);
  expect(pdf.length).toBeGreaterThan(0);
  expect(csv).not.toEqual(png);
  expect(csv).not.toEqual(pdf);
  expect(png).not.toEqual(pdf);
  expect(docx).toEqual(pdf);
});

test('partial selection exposes a mixed Checkbox and keyboard select-all is reversible', async ({
  page,
}) => {
  await row(page, 'country_risk_data.csv').getByRole('checkbox').check();
  const all = page.locator('.library-select-all').getByRole('checkbox');
  await expect(all).toHaveAttribute('aria-checked', 'mixed');
  await all.focus();
  await page.keyboard.press('Space');
  await expect(all).toBeChecked();
  await expect(page.locator('.library-selection-bar')).toContainText('4 selected');
  await expect(page.locator('.library-row').getByRole('checkbox', { checked: true })).toHaveCount(
    4,
  );
  await page.keyboard.press('Space');
  await expect(page.locator('.library-selection-bar')).toBeHidden();
  await expect(page.locator('.library-row').getByRole('checkbox', { checked: true })).toHaveCount(
    0,
  );
});

test('phone library filters actual images and selects only visible rows', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 769 });
  await page.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    if (sidebar && !sidebar.classList.contains('collapsed'))
      window.__socratesTestState.actions.toggleSidebar?.();
  });
  // The phone drawer parks the 50px icon rail past the viewport edge when
  // closed: -326 - 50 = -376 at 390px.
  const closedDrawerX = await page.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    const width = sidebar?.getBoundingClientRect().width ?? 0;
    const rail = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--ui-sidebar-mobile-rail'),
    );
    return Math.round(-(width + rail));
  });
  await expect
    .poll(async () => Math.round((await page.locator('#sidebar').boundingBox())?.x ?? 0))
    .toBe(closedDrawerX);
  await expect(page.locator('.library-directory')).toBeVisible();
  await page.screenshot({
    path: 'test-results/socrates-reference-mobile-library-list-390x769.png',
  });
  await page.locator('.library-tool-btn').click();
  await page.getByRole('menuitemradio', { name: 'Images', exact: true }).click();
  await expect(page.locator('.library-row')).toHaveCount(1);
  await expect(page.locator('.library-row')).toContainText('grid_mapping.png');
  await page.locator('.library-row .library-checkbox').click();
  await expect(page.locator('.library-selection-bar')).toContainText('1 selected');
  await page.locator('.library-select-all .library-checkbox').click();
  await expect(page.locator('.library-selection-bar')).toBeHidden();
  await page.screenshot({
    path: 'test-results/socrates-reference-mobile-library-images-390x769.png',
  });
});

test('library remains readable at narrow and tablet widths', async ({ page }) => {
  for (const width of [320, 360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.library-row')).toHaveCount(FILES.files.length);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: `test-results/page-audit-library-${encodeURIComponent(width)}.png`,
      animations: 'disabled',
    });
  }
});

test('file name opens the preview with keyboard and renaming stays in the action menu', async ({
  page,
}) => {
  await page.route(/\/files\/f1\/content/, (route) =>
    route.fulfill({ json: { ok: true, text: 'Preview content' } }),
  );
  const file = row(page, 'country_risk_data.csv');
  const name = file.locator('.library-open-item');
  await name.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.detail-heading h2')).toHaveText('country_risk_data.csv');
  await expect(page.locator('.library-file-preview-text')).toHaveText('Preview content');
  await page.locator('.detail-close').click();
  await file.locator('.library-row-more-btn').click();
  const rowMenu = page.getByRole('menu');
  await expect(rowMenu).toBeVisible();
  await expect(rowMenu.getByRole('menuitem', { name: /Rename/ })).toBeVisible();
  await expect(rowMenu.getByRole('menuitem', { name: /Download original/ })).toBeVisible();
  await expect(rowMenu.getByRole('menuitem', { name: /Delete/ })).toBeVisible();
});

test('phone file name is bounded by its own grid track', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  const file = row(page, 'country_risk_data.csv');
  const name = file.locator('.library-item-name');
  await expect(name).toBeVisible();
  const geometry = await file.evaluate((node) => {
    const name = node.querySelector('.library-item-name');
    const actions = node.querySelector('.library-row-actions');
    return {
      nameRight: name.getBoundingClientRect().right,
      actionsLeft: actions.getBoundingClientRect().left,
    };
  });
  expect(geometry.nameRight).toBeLessThanOrEqual(geometry.actionsLeft + 1);
  await page.screenshot({
    path: 'test-results/detail-polish/library-320.png',
    animations: 'disabled',
  });
});

test('phone library gives the filename room without squeezing row actions', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    if (sidebar && !sidebar.classList.contains('collapsed'))
      window.__socratesTestState.actions.toggleSidebar?.();
  });
  const frame = page.locator('.library-directory');
  await expect(frame.locator('.library-row')).toHaveCount(FILES.files.length);
  const title = frame.locator('#library-directory-title');
  await expect(title).toHaveCSS('font-size', '20px');
  const titleBox = await title.boundingBox();
  expect(Math.abs(titleBox.y + titleBox.height / 2 - 24)).toBeLessThan(2);
  const search = await frame.locator('.library-search-pill').boundingBox();
  expect(search.x).toBeCloseTo(16, 0);
  expect(search.height).toBeCloseTo(36, 0);
  const plus = await frame.locator('.library-new-pill').boundingBox();

  const tabs = frame.locator('.library-category-tabs [data-slot="toggle-group-item"]');
  await expect(tabs.first()).toHaveAttribute('aria-checked', 'true');
  expect((await tabs.first().boundingBox()).height).toBeCloseTo(36, 0);
  const strip = frame.locator('.library-category-tabs');
  expect(await strip.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto');

  const view = await frame.locator('.library-view-switcher').boundingBox();
  const filter = await frame.locator('.library-tool-btn').boundingBox();
  expect(view.x).toBeGreaterThanOrEqual(search.x + search.width);
  expect(Math.abs(search.y + search.height / 2 - (view.y + view.height / 2))).toBeLessThan(1);
  expect(Math.abs(filter.y + filter.height / 2 - (view.y + view.height / 2))).toBeLessThan(1);
  expect(filter.width).toBeGreaterThanOrEqual(44);
  expect(Math.abs(filter.x + filter.width - (plus.x + plus.width))).toBeLessThan(1);

  const first = frame.locator('.library-row').first();
  await expect(first).toHaveCSS('border-bottom-width', '1px');
  const thumb = await first.locator('.library-file-icon').boundingBox();
  expect([Math.round(thumb.width), Math.round(thumb.height)]).toEqual([40, 30]);
  await expect(first.locator('.library-owner-chip')).toHaveCount(0);
  const filename = first.locator('.library-item-name');
  await expect(filename).toHaveCSS('font-size', '16px');
  expect(await filename.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect((await first.locator('.library-row-more-btn').boundingBox()).width).toBeGreaterThanOrEqual(
    44,
  );

  await frame.locator('.library-view-switcher [data-slot="toggle-group-item"]').first().click();
  await expect(frame.locator('.library-list')).toHaveClass(/view-grid/);
  await expect(first.locator('.library-file-icon')).toHaveCSS('border-radius', '28px');
  await expect(first.locator('.library-owner-chip')).toHaveCount(0);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test('filtered library empty state is not an upload illustration', async ({ page }) => {
  await page.locator('.library-tool-btn').click();
  await page.getByRole('menuitemradio', { name: 'Audio', exact: true }).click();
  await expect(page.locator('.library-directory .ui-page-empty')).toBeVisible();
  await expect(page.locator('.ui-page-empty button')).toHaveCount(0);
  await page.locator('.library-tool-btn').click();
  await page.getByRole('menuitemradio', { name: 'All', exact: true }).click();
  await expect(page.locator('.library-row')).toHaveCount(FILES.files.length);
});

test('editing a file name does not open the preview', async ({ page }) => {
  const file = page.locator(
    '.library-row:has(.library-file-icon[aria-label="country_risk_data.csv"])',
  );
  await file.locator('.library-row-more-btn').click();
  await page.getByRole('menuitem', { name: /Rename/ }).click();
  const editor = file.getByRole('textbox', { name: 'Rename', exact: true });
  await expect(editor).toBeVisible();
  await expect(editor).toBeFocused();
  await expect
    .poll(() => editor.evaluate((input) => input.selectionEnd - input.selectionStart))
    .toBe('country_risk_data.csv'.length);
  await expect(page.locator('.detail-surface')).not.toBeVisible();
  await editor.press('Escape');
  await expect(file.locator('.library-open-item')).toBeVisible();
});

test('grid thumbnails use the SDK Image readiness state', async ({ page }) => {
  await page.route('**/api/v2/files/f2/raw?inline=1', (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=',
        'base64',
      ),
    }),
  );
  await page.locator('.library-view-switcher [data-slot="toggle-group-item"]').first().click();
  const image = row(page, 'grid_mapping.png');
  await expect(image.locator('img.library-image-thumbnail')).toHaveAttribute('data-loaded', '');
  await expect(image.locator('.library-file-icon svg')).toHaveCount(0);
});

test('grid previews real images and falls back to a file glyph on failure', async ({ page }) => {
  await page.route('**/api/v2/files/f2/raw?inline=1', (route) =>
    route.fulfill({ status: 404, body: 'Not found' }),
  );
  await page.locator('.library-view-switcher [data-slot="toggle-group-item"]').first().click();
  await expect(page.locator('.library-list')).toHaveClass(/view-grid/);
  const image = row(page, 'grid_mapping.png');
  await expect(image.locator('.library-file-icon svg')).toBeVisible();
  await expect(image.locator('.library-file-extension')).toHaveText('PNG');
  await expect(page.locator('.library-result-count')).toHaveText('4 items');
});

test('library utility buttons share geometry, active paint, and keyboard focus', async ({
  page,
}) => {
  const utility = page.locator('.library-tool-btn, .library-row-more-btn');
  const geometry = (node) => {
    const svg = getComputedStyle(node.querySelector('svg'));
    return [
      node.offsetWidth,
      node.offsetHeight,
      parseFloat(svg.width),
      parseFloat(svg.height),
      getComputedStyle(node).borderRadius,
    ];
  };
  for (const [width, size] of [
    [1440, 36],
    [390, 44],
    [320, 44],
  ]) {
    await page.setViewportSize({ width, height: 844 });
    for (const control of await utility.all())
      expect(await control.evaluate(geometry)).toEqual([size, size, 20, 20, '9999px']);
  }

  // Re-enter at desktop width so menu behavior is independent of drawer/viewport changes.
  await page.setViewportSize({ width: 1440, height: 900 });
  const filter = page.locator('.library-tool-btn');
  await page.mouse.move(0, 0);
  await page.locator('.library-view-switcher [aria-checked="true"]').focus();
  await page.keyboard.press('Tab');
  await expect(filter).toBeFocused();
  await expect(filter).not.toHaveCSS('box-shadow', 'none');
  const menu = page.getByRole('menu', { name: /Filter by file type/ });
  const all = menu.getByRole('menuitemradio', { name: 'All', exact: true });
  const images = menu.getByRole('menuitemradio', { name: 'Images', exact: true });
  // The SDK opens from ArrowDown, Enter or Space. The arrows navigate once
  // open; a closed-trigger ArrowUp is not part of that component's contract.
  await filter.press('ArrowDown');
  await expect(filter).toHaveAttribute('aria-expanded', 'true');
  await expect(all).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(images).toBeFocused();
  await expect(images).toHaveAttribute('data-highlighted', '');
  await page.keyboard.press('ArrowUp');
  await expect(all).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(images).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu).toBeHidden();
  await expect(filter).toHaveAttribute('data-selected', '');
  await expect(filter).toHaveAccessibleName('Filter by file type · Images');
  await expect(filter).toBeFocused();
  await expect(page.locator('.library-row')).toHaveCount(1);
  await expect(row(page, 'grid_mapping.png')).toBeVisible();
  await filter.press('Space');
  await expect(menu.getByRole('menuitemradio', { checked: true })).toHaveText('Images');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(filter).toBeFocused();
  await page.mouse.move(0, 0);
  await expect
    .poll(() => filter.evaluate((node) => parseFloat(getComputedStyle(node, '::before').opacity)))
    .toBeGreaterThan(0);

  const file = row(page, 'grid_mapping.png').locator('.library-open-item');
  await file.click();
  const preview = page.locator('.detail-surface');
  await expect(preview).toBeVisible();
  expect(await preview.locator('.detail-close').evaluate(geometry)).toEqual([
    36,
    36,
    20,
    20,
    '9999px',
  ]);
  expect(await preview.locator('.detail-download').evaluate(geometry)).toEqual([
    36,
    36,
    20,
    20,
    '9999px',
  ]);
  await expect(preview.locator('.detail-download')).toHaveAttribute('href', '/api/v2/files/f2/raw');
  await preview.locator('.detail-close').click();
  await expect(preview).toBeHidden();
});

for (const width of [320, 390]) {
  test(`file type chip clears independently without crowding search at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const library = page.locator('.library-directory');
    const search = library.getByRole('searchbox');
    const filter = library.locator('.library-tool-btn');
    const searchWidth = (await search.boundingBox()).width;
    await expect(library.locator('.library-active-filters')).toHaveCount(0);
    await search.fill('lecture');
    await filter.press('Enter');
    const menu = page.getByRole('menu', { name: /Filter by file type/ });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitemradio', { checked: true })).toHaveText('All');
    const [bounds, anchor] = await Promise.all([menu.boundingBox(), filter.boundingBox()]);
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(Math.abs(bounds.x + bounds.width - anchor.x - anchor.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(bounds.y - anchor.y - anchor.height - 4)).toBeLessThanOrEqual(2);
    for (const option of await menu.getByRole('menuitemradio').all()) {
      expect((await option.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    await menu.getByRole('menuitemradio', { name: 'Audio', exact: true }).click();
    const chip = library.getByRole('button', { name: 'Clear file type filter: Audio' });
    await expect(chip).toHaveText('Audio');
    expect((await chip.boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect((await search.boundingBox()).width).toBeGreaterThan(0);
    await expect(library.getByText('No matching items', { exact: true })).toBeVisible();
    await library.getByRole('button', { name: 'Clear search', exact: true }).click();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue('');
    expect((await search.boundingBox()).width).toBe(searchWidth);
    await expect(chip).toBeVisible();
    await chip.press('Enter');
    await expect(chip).toHaveCount(0);
    await expect(filter).toBeFocused();
    await expect(library.locator('.library-row')).toHaveCount(FILES.files.length);
  });
}

test.describe('Library file dates', () => {
  test.use({ timezoneId: 'Asia/Shanghai' });

  test('applies the official desktop date shortcut using local calendar days', async ({ page }) => {
    // Just after midnight in Shanghai: three fixtures lie within Aug 14–20 inclusive
    // after the mock below, including a result at the midnight UTC offset.
    await page.clock.setFixedTime(new Date('2026-08-19T16:01:00Z'));
    await page.route(/\/api\/(?:v2\/)?artifacts(?:\?|$)/, (route) =>
      route.fulfill({
        json: {
          artifacts: [
            {
              id: 'edge',
              title: 'Start of Aug 14',
              kind: 'text',
              updatedAt: '2026-08-13T16:00:00Z',
            },
          ],
        },
      }),
    );
    await gotoAndSettle(page, '/library');
    const library = page.locator('.library-directory');
    await expect(library.locator('.library-row')).toHaveCount(5);
    const dates = library.getByRole('group', { name: 'File date', exact: true });
    const trigger = dates.locator('.library-date-trigger');
    await trigger.press('Space');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const shortcut = dialog.getByRole('button', { name: 'Last 7 days', exact: true });
    await shortcut.press('Enter');
    await expect(trigger).toContainText('Last 7 days');
    await expect(library.locator('.library-row')).toHaveCount(3);
    await expect(row(page, 'Start of Aug 14')).toBeVisible();
    await expect(row(page, 'lecture_notes.pdf')).toHaveCount(0);
    if (await dialog.isVisible()) await page.keyboard.press('Escape');
    await dates.getByRole('button', { name: 'Clear file date filter' }).click();
    await expect(trigger).toBeFocused();
    await expect(library.locator('.library-row')).toHaveCount(5);
  });

  test('filters real rows by local days and confirms only the visible mixed selection', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-08-20T04:00:00Z'));
    await page.setViewportSize({ width: 320, height: 844 });
    await page.route(/\/api\/(?:v2\/)?artifacts(?:\?|$)/, (route) =>
      route.fulfill({
        json: {
          artifacts: [
            {
              id: 'f2',
              title: 'Lab outcome',
              kind: 'text',
              updatedAt: '2026-08-15T15:59:59.999Z',
            },
            {
              id: 'a2',
              title: 'Later outcome',
              kind: 'text',
              updatedAt: '2026-08-15T16:00:00.000Z',
            },
          ],
        },
      }),
    );
    const removed = [];
    await page.route(/\/api\/(?:v2\/)?(?:files|artifacts)\/[\w-]+(?:\?|$)/, (route) => {
      if (route.request().method() !== 'DELETE') return route.fallback();
      removed.push(new URL(route.request().url()).pathname.split('/').slice(-2).join('/'));
      return route.fulfill({ json: { ok: true } });
    });
    await gotoAndSettle(page, '/library');
    await waitForAppShell(page);
    const library = page.locator('.library-directory');
    await expect(library.locator('.library-row')).toHaveCount(6);

    const pickRow = async (name) => {
      const checkbox = row(page, name).getByRole('checkbox');
      await checkbox.focus();
      await checkbox.press('Space');
      await expect(checkbox).toBeChecked();
    };
    await pickRow('country_risk_data.csv');
    const selection = library.locator('.library-selection-bar');
    await expect(selection).toContainText('1 selected');

    const dates = library.getByRole('group', { name: 'File date', exact: true });
    const trigger = dates.locator('.library-date-trigger');
    await expect(trigger).toHaveAccessibleName('File date');
    await trigger.press('Space');
    const calendar = page.getByRole('dialog');
    await expect(calendar).toBeVisible();
    const month = calendar.locator('[data-calendar]').filter({ hasText: 'August 2026' });
    const bounds = await calendar.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
    await month.getByRole('button', { name: '13', exact: true }).click();
    await expect(library.locator('.library-row')).toHaveCount(6);
    await month.getByRole('button', { name: '15', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(calendar).toBeHidden();
    await expect(trigger).toBeFocused();

    await expect(library.locator('.library-row')).toHaveCount(3);
    await expect(row(page, 'grid_mapping.png')).toBeVisible();
    await expect(row(page, 'lecture_notes.pdf')).toBeVisible();
    await expect(row(page, 'Lab outcome')).toBeVisible();
    await expect(row(page, 'Later outcome')).toHaveCount(0);
    await expect(selection).toHaveCount(0);
    await expect(trigger).toHaveAttribute('data-selected', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    const search = library.getByRole('searchbox');
    await search.fill('outcome');
    await expect(library.locator('.library-row')).toHaveCount(1);
    await expect(row(page, 'Lab outcome')).toBeVisible();
    await search.fill('');
    await expect(library.locator('.library-row')).toHaveCount(3);

    // The artifact and the PNG share a raw ID, but are separate targets.
    await pickRow('Lab outcome');
    await expect(row(page, 'grid_mapping.png').getByRole('checkbox')).not.toBeChecked();
    await expect(selection).toContainText('1 selected');
    await selection.getByRole('button', { name: 'Delete selected', exact: true }).click();
    const single = page.getByRole('alertdialog', { name: /Delete 1 selected/ });
    await single.locator('#confirmOkBtn').click();
    await expect.poll(() => removed).toEqual(['artifacts/f2']);
    await expect(selection).toHaveCount(0);
    removed.length = 0;

    await pickRow('Lab outcome');
    await selection.getByRole('checkbox', { name: 'Select all', exact: true }).click();
    await expect(selection).toContainText('3 selected');
    await selection.getByRole('button', { name: 'Delete selected', exact: true }).click();
    const confirmation = page.getByRole('alertdialog', { name: 'Delete 3 selected items?' });
    await expect(confirmation).toBeVisible();
    // Simulate a background state update while confirmation is open. The
    // approved list must stay the same even if a displayed checkbox changes.
    const altered = row(page, 'grid_mapping.png').locator('[role="checkbox"]');
    await altered.evaluate((checkbox) => checkbox.click());
    await expect(altered).toHaveAttribute('aria-checked', 'false');
    await confirmation.locator('#confirmOkBtn').click();
    await expect.poll(() => [...removed].sort()).toEqual(['artifacts/f2', 'files/f2', 'files/f3']);

    await search.fill('outcome');
    await expect(library.locator('.library-row')).toHaveCount(1);
    await dates.getByRole('button', { name: 'Clear file date filter' }).click();
    await expect(trigger).toBeFocused();
    await expect(search).toHaveValue('outcome');
    await expect(library.locator('.library-row')).toHaveCount(2);
  });
});
