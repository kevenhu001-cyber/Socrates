// Real conversation labels use the official SDK input, but only an explicit
// Save sends one PUT. Enter, comma, paste and blur edit the local draft.
import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const OTHER_ID = 'bbbbbbbb-0000-4000-8000-000000000001';

function session(id, title, tags, updatedAt) {
  return {
    id,
    title,
    topic: title,
    mode: 'chat',
    phase: 'chat',
    kind: 'chat',
    pinned: false,
    archivedAt: null,
    totalQ: 1,
    updatedAt,
    createdAt: updatedAt,
    tags,
  };
}

async function setup(
  page,
  { width = 1280, theme = 'light', tags = ['philosophy'], lang = 'en', failFirst = false } = {},
) {
  await mockAuthedApp(page, { lang });
  await page.setViewportSize({ width, height: 860 });
  await page.emulateMedia({ colorScheme: theme });
  const now = Date.now();
  const sessions = [
    session(SESSION_ID, 'Tag editor target', tags, new Date(now).toISOString()),
    session(OTHER_ID, 'Second session', ['reading list'], new Date(now - 60_000).toISOString()),
  ];
  const writes = [];
  await page.route(/\/api\/(?:v2\/)?sessions(?:\?|$)/, (route) =>
    route.fulfill({ json: { sessions, total: sessions.length } }),
  );
  await page.route(/\/api\/(?:v2\/)?sessions\/[^/]+\/tags$/, async (route) => {
    const request = route.request();
    expect(request.method()).toBe('PUT');
    const id = new URL(request.url()).pathname.split('/').at(-2);
    const body = request.postDataJSON();
    writes.push({ id, ...body });
    if (failFirst && writes.length === 1) {
      await route.fulfill({ status: 400, json: { message: 'Not saved' } });
      return;
    }
    sessions.find((session) => session.id === id).tags = body.tags;
    await route.fulfill({ json: { tags: body.tags } });
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await expect(page.locator('link[href*="organize-"]')).toHaveCount(0);
  if (width < 769) await page.locator('#sidebarOpenBtn').click();

  const editor = page.getByRole('dialog', {
    name: lang === 'zh' ? '本会话的标签' : 'Tags for this session',
  });
  const input = editor.getByRole('textbox', { name: lang === 'zh' ? '标签' : 'Tags' });
  const row = (id = SESSION_ID) => page.locator(`[data-recent-actual="${id}"]`);
  const overflow = (id = SESSION_ID) => row(id).locator('[data-i18n-title="session.moreActions"]');
  const open = async (id = SESSION_ID) => {
    await expect(row(id)).toBeVisible();
    await row(id).hover();
    await overflow(id).click();
    await page.locator('.recent-item-tag-btn').click();
    await expect(editor).toBeVisible();
    await expect(page.locator('link[href*="organize-"]')).toHaveCount(1);
  };
  return { row, overflow, open, editor, input, chips: editor.locator('[data-tag]'), writes };
}

test('official TagInput stages live labels, supports keyboard removal, and saves once', async ({
  page,
}) => {
  const { row, overflow, open, editor, input, chips, writes } = await setup(page);
  await open();
  await expect(chips).toHaveCount(1);
  const box = await page.locator('#tagEditorPopover').boundingBox();
  const rowBox = await row().boundingBox();
  expect(box.y).toBeGreaterThan(rowBox.y + rowBox.height - 1);

  await expect(input).toBeFocused();
  await input.fill('ethics, virtue');
  await input.press('Enter');
  await expect(chips).toHaveCount(3);
  await expect(input).toHaveValue('');
  await expect(input).toBeFocused();

  await editor.getByRole('button', { name: 'reading list', exact: true }).click();
  await expect(chips).toHaveCount(4);
  const removeOriginal = editor.getByRole('button', { name: 'Remove: philosophy' });
  await expect(removeOriginal).toHaveAttribute('tabindex', '0');
  await expect(removeOriginal.locator('svg')).toBeVisible();
  await removeOriginal.press('Enter');
  await expect(chips).toHaveCount(3);
  await expect(input).toBeFocused();
  expect(writes).toEqual([]);
  await expect(row().locator('.recent-item-tags')).toHaveText('#philosophy');

  const save = editor.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toHaveAttribute('data-pill', '');
  await save.click();
  await expect(editor).toHaveCount(0);
  await expect(overflow()).toBeFocused();
  expect(writes).toEqual([{ id: SESSION_ID, tags: ['ethics', 'virtue', 'reading list'] }]);
  await open();
  await expect(chips).toHaveCount(3);
});

test('CJK composition is not intercepted; fullwidth comma and bulk paste respect the tag cap', async ({
  page,
}) => {
  const { open, editor, input, chips, writes } = await setup(page, {
    width: 320,
    theme: 'dark',
    lang: 'zh',
    tags: [],
  });
  await open();
  const pop = page.locator('#tagEditorPopover');
  await expect(pop).toBeInViewport();
  const box = await pop.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await expect(input).toBeFocused();

  await input.dispatchEvent('compositionstart', { data: '哲' });
  await input.fill('哲学');
  // Candidate selection often sends Enter without native isComposing on
  // Safari; the tracked composition must still keep it out of the SDK.
  await input.press('Enter');
  await input.press('Escape');
  await expect(editor).toBeVisible();
  await expect(chips).toHaveCount(0);
  await expect(input).toHaveValue('哲学');
  await input.dispatchEvent('compositionend', { data: '哲学' });
  await input.dispatchEvent('keydown', { key: '，', bubbles: true, cancelable: true });
  await expect(chips).toHaveCount(1);

  const long = '理论'.repeat(20);
  const bulk = ['哲学', long, ...Array.from({ length: 20 }, (_, i) => `tag ${i}`)].join('，');
  await input.evaluate((node, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    node.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    );
  }, bulk);
  await expect(chips).toHaveCount(12);
  await expect(input).toHaveCount(0);
  expect(writes).toEqual([]);
  await editor.getByRole('button', { name: '保存', exact: true }).click();
  await expect(editor).toHaveCount(0);
  expect(writes).toEqual([
    {
      id: SESSION_ID,
      tags: ['哲学', long.slice(0, 30), ...Array.from({ length: 10 }, (_, i) => `tag ${i}`)],
    },
  ]);
});

test('Escape, Cancel and outside clicks never write or carry a draft to another conversation', async ({
  page,
}) => {
  const { open, editor, input, chips, overflow, writes } = await setup(page);
  await open();
  await input.fill('not a committed tag');
  await input.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(overflow()).toBeFocused();

  await open(OTHER_ID);
  await expect(input).toHaveValue('');
  await expect(chips).toHaveText('reading list');
  await input.fill('discard this too');
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(editor).toHaveCount(0);

  await open();
  await input.fill('draft');
  await input.press('Tab');
  await expect(input).not.toBeFocused();
  await page.mouse.click(1240, 840);
  await expect(editor).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('literal punctuation tags stay operable and a failed Save retains the draft for retry', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const quoted = 'Socrates "Apology"';
  const { open, editor, input, chips, writes } = await setup(page, {
    tags: [quoted],
    failFirst: true,
  });
  await open();
  await input.press('ArrowUp');
  const remove = editor.getByRole('button', { name: `Remove: ${quoted}` });
  await remove.press('Space');
  await expect(chips).toHaveCount(0);
  await expect(input).toBeFocused();
  await input.fill('a new tag');
  const save = editor.getByRole('button', { name: 'Save', exact: true });
  await save.click();
  await expect(editor.getByRole('alert')).toHaveText('Could not save tags. Try again.');
  await expect(chips).toHaveText('a new tag');
  await save.click();
  await expect(editor).toHaveCount(0);
  expect(writes).toEqual([
    { id: SESSION_ID, tags: ['a new tag'] },
    { id: SESSION_ID, tags: ['a new tag'] },
  ]);
  expect(errors).toEqual([]);
});
