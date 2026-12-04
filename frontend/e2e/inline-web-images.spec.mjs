import { test, expect } from './_state-fixture.mjs';
import { prepareChatWorkbench, WORKBENCH_VIEWPORTS } from './_chat-workbench.mjs';
import { publishChatRuntime } from './_lib.mjs';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const previews = [1, 2, 3, 4].map((number) => {
  const original = `https://upload.wikimedia.org/wikipedia/commons/example/photo-${number}.png`;
  return {
    title: `Fixture photo ${number}`,
    url: `/api/v2/intelligent-ui/image?url=${encodeURIComponent(original)}`,
    sourceUrl: `https://catalog.example/photos/${number}`,
  };
});

async function mockImages(page) {
  await page.route('**/api/v2/intelligent-ui/image?*', (route) => {
    if (route.request().url().includes('photo-4')) {
      return route.fulfill({ status: 404, body: '' });
    }
    return route.fulfill({ contentType: 'image/png', body: png });
  });
}

async function restore(page, messages) {
  await page.evaluate(
    (messages) => window.__socratesTestState.patch({ session: { messages } }),
    messages,
  );
  await publishChatRuntime(page, { type: 'state-synced', reason: 'inline-web-images-fixture' });
}

function call(results = previews, status = 'completed') {
  return { id: 'photo-search', name: 'image_search', textOffset: 0, status, results };
}

test('search images render within the answer as a phone collage, with attribution and optional preview', async ({
  page,
}) => {
  await prepareChatWorkbench(page, { viewport: WORKBENCH_VIEWPORTS.mobile });
  await mockImages(page);
  await restore(page, [
    {
      clientId: 'web-photos',
      role: 'assistant',
      rawText: '# 城市旧照\n\n这是回答开头。\n\n接下来是详细说明。',
      toolCalls: [call()],
    },
  ]);
  const answer = page.locator('[data-client-id="web-photos"]');
  const gallery = answer.getByTestId('inline-web-images');
  await expect(gallery).toBeVisible();
  await expect(gallery).toHaveCSS('display', 'grid');
  const tiles = gallery.locator('.inline-web-image-tile');
  const [lead, upper, lower] = await Promise.all([
    tiles.nth(0).boundingBox(),
    tiles.nth(1).boundingBox(),
    tiles.nth(2).boundingBox(),
  ]);
  expect(lead.width).toBeGreaterThan(upper.width);
  expect(lead.height).toBeGreaterThan(upper.height);
  expect(upper.x).toBeCloseTo(lower.x);
  expect(lower.y).toBeGreaterThan(upper.y);
  expect(
    await answer
      .getByText('这是回答开头。')
      .evaluate((paragraph) =>
        Boolean(
          paragraph.compareDocumentPosition(document.querySelector('.inline-web-images')) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      ),
  ).toBe(true);
  expect(
    await answer
      .getByText('接下来是详细说明。')
      .evaluate((paragraph) =>
        Boolean(
          paragraph.compareDocumentPosition(document.querySelector('.inline-web-images')) &
          Node.DOCUMENT_POSITION_PRECEDING,
        ),
      ),
  ).toBe(true);
  await expect(gallery.locator('.inline-web-image-open img')).toHaveCount(3);
  await expect(gallery.locator('.inline-web-image-open img').first()).toHaveJSProperty(
    'naturalWidth',
    1,
  );
  await expect(gallery.getByText('+1')).toBeVisible();
  await expect(gallery.getByRole('link', { name: /catalog\.example/ }).first()).toHaveAttribute(
    'href',
    previews[0].sourceUrl,
  );
  await expect(gallery.locator('.inline-web-image-source').first()).toHaveCSS(
    'text-decoration-line',
    'none',
  );
  const box = await gallery.boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  const figPicture = gallery.getByRole('button', { name: 'Fixture photo 1' });
  await figPicture.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#appShell')).toHaveAttribute('inert', '');
  const zoomReset = dialog.getByRole('button', { name: 'Reset zoom' });
  await expect(zoomReset).toBeDisabled();
  const resetBefore = await zoomReset.boundingBox();
  await dialog.getByRole('button', { name: 'Zoom in' }).click();
  await expect(zoomReset).toBeEnabled();
  const resetAfter = await zoomReset.boundingBox();
  expect(resetAfter.x).toBeCloseTo(resetBefore.x, 0);
  expect(resetAfter.y).toBeCloseTo(resetBefore.y, 0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#appShell')).not.toHaveAttribute('inert', '');
  await expect(figPicture).toBeFocused();
});

test('missing results do not create empty blocks and a failed image keeps its source', async ({
  page,
}) => {
  await prepareChatWorkbench(page, { viewport: WORKBENCH_VIEWPORTS.mobile });
  await mockImages(page);
  await restore(page, [
    { clientId: 'missing', role: 'assistant', rawText: 'Still readable.', toolCalls: [call([])] },
    {
      clientId: 'broken',
      role: 'assistant',
      rawText: 'Source remains.',
      toolCalls: [call([previews[3]])],
    },
    {
      clientId: 'existing',
      role: 'assistant',
      rawText: `Already shown.\n\n![Photo](${previews[0].url})`,
      toolCalls: [call([previews[0]])],
    },
  ]);
  await expect(
    page.locator('[data-client-id="missing"]').getByTestId('inline-web-images'),
  ).toHaveCount(0);
  await expect(
    page.locator('[data-client-id="existing"]').getByTestId('inline-web-images'),
  ).toHaveCount(0);
  const failed = page.locator('[data-client-id="broken"]').getByTestId('inline-web-images');
  await expect(failed.getByRole('status')).toHaveText('Image unavailable');
  await expect(failed.getByRole('link', { name: /catalog\.example/ })).toHaveAttribute(
    'href',
    previews[3].sourceUrl,
  );
});

test('live search waits for a complete introduction and keeps the image mounted on settle', async ({
  page,
}) => {
  await prepareChatWorkbench(page, { viewport: WORKBENCH_VIEWPORTS.mobile });
  await mockImages(page);
  await page.evaluate(
    async (results) => {
      const controller = await window.addStreamingMessage({
        userPrompt: 'Find a real archive photo.',
      });
      window.__photoTurn = controller;
      controller.recordToolUse({
        id: 'live-photo',
        name: 'image_search',
        input: { query: 'archive photo' },
      });
      controller.recordToolResult({
        id: 'live-photo',
        name: 'image_search',
        ok: true,
        status: 'completed',
        results,
      });
      controller.append('Opening paragraph');
    },
    [previews[0]],
  );
  const answer = page.locator('#msgList .msg.assistant').last();
  const gallery = answer.getByTestId('inline-web-images');
  await expect(answer.getByText('Opening paragraph')).toBeVisible();
  await expect(gallery).toHaveCount(0);
  await page.evaluate(() => window.__photoTurn.append('.\n\nThe next paragraph.'));
  await expect(gallery).toBeVisible();
  await gallery.evaluate((element) => {
    window.__photoGroup = element;
  });
  await page.evaluate(() => window.__photoTurn.finish());
  await expect(answer.getByText('The next paragraph.')).toBeVisible();
  expect(await gallery.evaluate((element) => element === window.__photoGroup)).toBe(true);
  await expect(gallery.locator('img[alt="Fixture photo 1"]')).toHaveJSProperty('naturalWidth', 1);
});
