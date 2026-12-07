import { test, expect } from './_state-fixture.mjs';
import { prepareChatWorkbench, WORKBENCH_VIEWPORTS } from './_chat-workbench.mjs';
import { publishChatRuntime } from './_lib.mjs';

const source = {
  id: 'source-1',
  url: 'https://example.test/guide',
  title: 'Official source guide',
  snippet: 'A short excerpt supporting the claim.',
};
const quote = 'The verified result is 42.';
const citation = { id: 'citation-1', sourceId: source.id };
const claim = { id: 'claim-1', start: 0, end: quote.length, quote, citationIds: [citation.id] };

for (const theme of ['light', 'dark'])
  for (const mobile of [false, true]) {
    test(`structured citations preview, keyboard dismissal and sources: ${theme}, ${mobile ? 'mobile' : 'desktop'}`, async ({
      page,
    }) => {
      await page.addInitScript((theme) => localStorage.setItem('socrates-theme', theme), theme);
      await prepareChatWorkbench(page);
      await page.route(/\/api\/v2\/favicons\?/, (route) =>
        route.fulfill({
          status: 200,
          contentType: 'image/png',
          body: Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
            'base64',
          ),
        }),
      );
      if (mobile) await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(
        async ({ source, quote, citation, claim }) => {
          const ctl = (window.__evidenceCtl = await window.addStreamingMessage({
            userPrompt: 'Check the result.',
          }));
          let seq = 0;
          window.__evidenceEvent = (payload) =>
            ctl.recordTurnEvent({
              version: 1,
              turnId: 'evidence',
              seq: ++seq,
              at: Date.now(),
              ...payload,
            });
          window.__evidenceEvent({ type: 'source.upsert', source });
          ctl.append(quote + '\n\n');
          window.__evidenceEvent({ type: 'claim.annotate', claim, citations: [citation] });
        },
        { source, quote, citation, claim },
      );
      const bubble = page.locator('#msgList .msg.assistant').last();
      const inline = bubble.locator('a[href="#socrates-citation-claim-1"]');
      await expect(inline).toBeVisible();
      // Inline citation is a source pill: favicon + domain, named for AT.
      await expect(inline).toHaveText('example.test');
      await expect(inline).toHaveAttribute('aria-label', /example\.test/);
      await expect(inline.locator('.turn-citation-chip-icon img')).toHaveCount(1);
      await expect(inline.locator('.turn-citation-chip-more')).toHaveCount(0);
      const chipBox = await inline.boundingBox();
      expect(chipBox.height).toBeGreaterThanOrEqual(20);
      expect(chipBox.height).toBeLessThanOrEqual(24);
      await inline.hover();
      const preview = page.getByRole('dialog', { name: 'Source preview' });
      await expect(preview).toContainText(source.title);
      await expect(preview).toContainText(source.snippet);
      await page.keyboard.press('Escape');
      await expect(preview).toHaveCount(0);
      await inline.focus();
      await page.keyboard.press('Enter');
      await expect(preview).toBeFocused();
      const titleLink = preview.getByRole('link', { name: source.title, exact: true });
      await expect(titleLink).toHaveAttribute('href', source.url);
      await expect(titleLink).toHaveAttribute('target', '_blank');
      await expect(titleLink).toHaveAttribute('rel', 'noopener noreferrer');
      await expect(titleLink.locator('svg')).toHaveAttribute('aria-hidden', 'true');
      await page.keyboard.press('Tab');
      await expect(titleLink).toBeFocused();
      await expect(titleLink).not.toHaveCSS('box-shadow', 'none');
      await page.keyboard.press('Escape');
      await expect(inline).toBeFocused();
      await expect(preview).toHaveCount(0);
      await inline.click();
      await expect(preview).toBeVisible();
      const bounds = await preview.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual((await page.viewportSize()).width);
      if (theme === 'light' && mobile)
        await page.screenshot({ path: 'test-results/citation-preview-light-mobile.png' });
      else if (theme === 'light')
        await page.screenshot({ path: 'test-results/citation-preview-light-desktop.png' });
      else if (mobile)
        await page.screenshot({ path: 'test-results/citation-preview-dark-mobile.png' });
      else await page.screenshot({ path: 'test-results/citation-preview-dark-desktop.png' });
      await page.keyboard.press('Escape');
      const sourcesButton = bubble.locator('.turn-sources');
      await sourcesButton.click();
      const panel = page.locator('#sourcesPanel');
      await expect(panel).toBeVisible();
      await expect(panel.locator('.source-card')).toHaveCount(1);
      await expect(sourcesButton.locator('.turn-sources-mark')).toHaveCount(1);
      await expect(panel).toHaveAttribute('role', 'dialog');
      await expect(panel.getByRole('list', { name: 'Sources' })).toHaveCSS(
        'border-top-width',
        '1px',
      );
      await expect(panel.locator('.source-card-title')).toHaveText(source.title);
      await expect(panel.locator('.source-card-snippet')).toHaveText(source.snippet);
      await expect(panel.locator('.source-card')).toHaveAttribute('href', source.url);
      await expect(panel.locator('.source-card-favicon')).toHaveAttribute(
        'src',
        `/api/v2/favicons?url=${encodeURIComponent('https://example.test')}`,
      );
      await expect(panel.locator('.source-card-favicon')).toBeVisible();
      await expect(panel.locator('.source-card-avatar')).toHaveAttribute('aria-hidden', 'true');
      const mark = sourcesButton.locator('.turn-sources-mark').first();
      const centered = await mark.evaluate((node) => {
        const button = node.closest('button').getBoundingClientRect();
        const icon = node.getBoundingClientRect();
        return Math.abs(button.top + button.height / 2 - icon.top - icon.height / 2);
      });
      expect(centered).toBeLessThanOrEqual(1);
      await expect(sourcesButton).toHaveAttribute('aria-expanded', 'true');
      await panel.evaluate((node) =>
        Promise.all(node.getAnimations().map((animation) => animation.finished)),
      );
      if (mobile) {
        const box = await panel.boundingBox();
        expect(box.x).toBe(0);
        expect(box.width).toBe((await page.viewportSize()).width);
        expect(box.y).toBeGreaterThan(0);
        expect(box.height).toBeLessThan((await page.viewportSize()).height / 2);
        await expect(panel).toHaveAttribute('aria-modal', 'true');
        await panel.locator('.source-card').last().focus();
        await page.keyboard.press('Tab');
        await expect(panel.locator('.sources-panel-close')).toBeFocused();
      } else {
        await expect(panel).not.toHaveAttribute('aria-modal', 'true');
        const [chatBox, panelBox] = await Promise.all([
          page.locator('#mainContent').boundingBox(),
          panel.boundingBox(),
        ]);
        expect(panelBox.x).toBeGreaterThanOrEqual(chatBox.x + chatBox.width - 1);
        expect(panelBox.x + panelBox.width).toBeLessThanOrEqual((await page.viewportSize()).width);
      }
      if (theme === 'light') {
        if (mobile) await page.screenshot({ path: 'test-results/sources-panel-light-mobile.png' });
        else await page.screenshot({ path: 'test-results/sources-panel-light-desktop.png' });
      }
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect(sourcesButton).toBeFocused();
      await sourcesButton.click();
      await panel.locator('.sources-panel-close').click();
      await expect(panel).toBeHidden();
      await expect(sourcesButton).toBeFocused();
      await page.evaluate(() => {
        window.__evidenceEvent({ type: 'turn.done', phase: 'done' });
        window.__evidenceCtl.finish();
      });
      await expect(bubble).toHaveAttribute('data-stream-settled', 'true');
      await expect(inline).toHaveCount(1);
      await expect(sourcesButton).toHaveAttribute('data-source-count', '1');
    });
  }

test('historical evidence restores; stale and unsafe metadata cannot create references', async ({
  page,
}) => {
  const unsupported = {
    id: 'non-web-source',
    url: 'ftp://example.test/archive',
    title: 'Archive using a non-web scheme',
  };
  const unsupportedCitation = { id: 'citation-non-web', sourceId: unsupported.id };
  const runtime = {
    version: 1,
    turnId: 'history',
    seq: 3,
    lifecycle: 'done',
    generation: 'done',
    activities: [],
    uiSurfaces: [],
    sources: [source],
    citations: [citation],
    claims: [claim],
  };
  await prepareChatWorkbench(page, {
    messages: [
      { clientId: 'restored-citation', role: 'assistant', rawText: quote, turnRuntime: runtime },
      {
        clientId: 'unsupported-citation',
        role: 'assistant',
        rawText: quote,
        turnRuntime: {
          ...runtime,
          sources: [source, unsupported],
          citations: [citation, unsupportedCitation],
          claims: [{ ...claim, citationIds: [citation.id, unsupportedCitation.id] }],
        },
      },
      {
        clientId: 'changed-citation',
        role: 'assistant',
        rawText: 'This claim changed after the annotation.',
        turnRuntime: runtime,
      },
    ],
  });
  await expect(
    page.locator('[data-client-id="restored-citation"] a[href^="#socrates-citation-"]'),
  ).toHaveCount(1);
  await expect(
    page.locator('[data-client-id="changed-citation"] a[href^="#socrates-citation-"]'),
  ).toHaveCount(0);
  await expect(page.locator('[data-client-id="changed-citation"] .turn-sources')).toHaveCount(0);
  await page
    .locator('[data-client-id="unsupported-citation"]')
    .getByRole('link', { name: 'Source: example.test' })
    .click();
  const preview = page.getByRole('dialog', { name: 'Source preview' });
  await expect(preview.getByRole('link')).toHaveCount(1);
  await expect(preview.getByRole('link')).toHaveAttribute('href', source.url);
});

test('adjacent source markers collapse into one pill with +N and a glyph fallback', async ({
  page,
}) => {
  await page.route(/\/api\/v2\/favicons\?/, (route) => route.fulfill({ status: 404, body: '' }));
  const second = {
    id: 'source-2',
    url: 'https://www.second.test/a',
    title: 'Second source: ' + 'longpublisherreference'.repeat(8),
    snippet: 'Another excerpt.',
  };
  const runtime = {
    version: 1,
    turnId: 'markers',
    seq: 2,
    lifecycle: 'done',
    generation: 'done',
    activities: [],
    uiSurfaces: [],
    sources: [source, second],
    citations: [],
    claims: [],
  };
  await prepareChatWorkbench(page, {
    viewport: WORKBENCH_VIEWPORTS.mobile,
    messages: [
      {
        clientId: 'marker-citation',
        role: 'assistant',
        rawText: 'Both reports agree on the figure [1, 2].',
        turnRuntime: runtime,
      },
    ],
  });
  const bubble = page.locator('[data-client-id="marker-citation"]');
  const chips = bubble.locator('a[href^="#socrates-citation-"]:visible');
  await expect(chips).toHaveCount(1);
  await expect(chips.first()).toHaveText('example.test+1');
  await expect(chips.first().locator('.turn-citation-chip-more')).toHaveText('+1');
  await expect(chips.first().locator('.turn-citation-chip-icon')).toHaveAttribute(
    'data-glyph',
    'E',
  );
  await expect(chips.first().locator('img')).toHaveCount(0);
  await chips.first().click();
  const preview = page.getByRole('dialog', { name: 'Source preview' });
  await expect(preview).toContainText(source.title);
  const longLink = preview.getByRole('link', { name: second.title, exact: true });
  await expect(longLink).toBeVisible();
  const layout = await longLink.evaluate((link) => {
    const text = link.querySelector('span');
    const dialog = link.closest('[role="dialog"]');
    const svg = link.querySelector('svg');
    const titleRange = document.createRange();
    titleRange.selectNodeContents(text);
    return {
      wraps: titleRange.getClientRects().length > 1,
      hasNoOverflow: dialog.scrollWidth <= dialog.clientWidth,
      iconSize: svg.getBoundingClientRect().width,
    };
  });
  expect(layout).toEqual({ wraps: true, hasNoOverflow: true, iconSize: 12 });
  await page.keyboard.press('Escape');
  await bubble.locator('.turn-sources').click();
  const list = page.locator('#sourcesPanel').getByRole('list', { name: 'Sources' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list.getByRole('listitem').last()).toHaveCSS('border-top-width', '1px');
});

test('phone search links use first-party favicons and never leave an empty icon on failure', async ({
  page,
}) => {
  await prepareChatWorkbench(page, { viewport: WORKBENCH_VIEWPORTS.mobile });
  const requested = new Set();
  const direct = [];
  page.on('request', (request) => {
    const target = new URL(request.url());
    if (/(?:icon-good|icon-missing)\.test$/.test(target.hostname)) direct.push(target.href);
  });
  await page.route('**/api/v2/favicons?*', async (route) => {
    const origin = new URL(route.request().url()).searchParams.get('url');
    if (origin) requested.add(origin);
    if (origin === 'https://icon-good.test') {
      await route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><path fill="royalblue" d="M0 0h16v16H0z"/></svg>',
      });
    } else {
      await route.fulfill({ status: 404, body: '' });
    }
  });
  const good = { id: 'good', url: 'https://icon-good.test/news', title: 'Icon source' };
  const missing = { id: 'miss', url: 'https://icon-missing.test/news', title: 'No icon source' };
  await page.evaluate(
    (messages) => window.__socratesTestState.patch({ session: { messages } }),
    [
      {
        clientId: 'mixed-source-logos',
        role: 'assistant',
        toolCalls: [
          {
            id: 'photo-source',
            name: 'image_search',
            input: { query: 'Photo' },
            status: 'completed',
            results: [
              {
                title: 'A photo',
                url: 'https://media-thumbnail.test/image.png',
                sourceUrl: good.url,
              },
            ],
          },
        ],
        rawText:
          'Results: [Research link](https://icon-good.test/news) and [Other link](https://icon-missing.test/news).',
        turnRuntime: {
          version: 1,
          turnId: 'mixed-source-logos',
          seq: 2,
          lifecycle: 'done',
          generation: 'done',
          activities: [],
          uiSurfaces: [],
          sources: [good, missing],
          citations: [],
          claims: [],
        },
      },
    ],
  );
  await publishChatRuntime(page, { type: 'state-synced', reason: 'favicon-fixture' });
  const answer = page.locator('[data-client-id="mixed-source-logos"]');
  const first = answer.getByRole('link', { name: 'Research link' }).locator('.site-link-favicon');
  await expect(first).toHaveClass(/is-loaded/);
  await expect(first.locator('img')).toHaveJSProperty('naturalWidth', 16);
  const second = answer.getByRole('link', { name: 'Other link' }).locator('.site-link-favicon');
  await expect(second).toBeVisible();
  await expect(second).toHaveAttribute('data-glyph', 'I');
  await expect(second.locator('img')).toHaveCount(0);
  await answer.locator('.turn-sources').click();
  const panel = page.locator('#sourcesPanel');
  await expect(
    panel.getByRole('link', { name: /Icon source · icon-good/ }).locator('img'),
  ).toBeVisible();
  const failedAvatar = panel
    .getByRole('link', { name: /No icon source/ })
    .locator('.source-card-avatar');
  await expect(failedAvatar).toHaveText('I');
  await expect(failedAvatar.locator('img')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await answer.getByTestId('turn-activity-toggle').click();
  const photo = answer.getByTestId('tool-row-photo-source');
  await photo.click();
  await expect(answer.getByTestId('tool-sources').locator('img')).toHaveAttribute(
    'src',
    /icon-good\.test/,
  );
  expect([...requested].sort()).toEqual(['https://icon-good.test', 'https://icon-missing.test']);
  expect(direct).toEqual([]);
});
