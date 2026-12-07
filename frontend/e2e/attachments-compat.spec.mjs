// e2e/attachments-compat.spec.mjs — Batch 4 of the React + TypeScript migration
// The attachment chip row is React-owned. These specs use the file input and
// rendered chip actions so they exercise the same path a learner uses.

import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

test('Attachment chip row React mode hydrates without a window array alias', async ({ page }) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  const chatChips = page.locator('#composerAttachmentChips');
  await expect(chatChips).toBeAttached();
  await expect(chatChips).not.toHaveAttribute('data-mounted-by', /.+/);

  const ownership = await page.evaluate(() => ({
    bridge: '__socratesAttachmentsBridge' in window,
    retryAlias: 'retryComposerAttachment' in window,
    typedRetry: typeof window.__socratesLegacy?.composer?.retryAttachment === 'function',
    renderAlias: 'renderAttachmentChips' in window,
    typedRenderer: typeof window.__socratesLegacy?.composer?.renderAttachmentChips === 'function',
    windowArrayAlias: 'attachments' in window,
  }));
  expect(ownership).toEqual({
    bridge: false,
    retryAlias: false,
    typedRetry: true,
    renderAlias: false,
    typedRenderer: true,
    windowArrayAlias: false,
  });
});

test('Attachment chips React mode render files selected through the composer', async ({ page }) => {
  await mockAuthedApp(page);
  await mockProviderAndUpload(page, []);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.locator('#composerAttachInput').setInputFiles([
    { name: 'cat.png', mimeType: 'image/png', buffer: Buffer.from('image bytes') },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello world') },
  ]);

  const chips = page.locator('#composerAttachmentChips .attachment-chip');
  await expect(chips).toHaveCount(2);
  await expect(chips.nth(0)).toHaveAttribute('title', 'cat.png');
  /* Document cards carry the reference's "name (type · size)" title. */
  await expect(chips.nth(1)).toHaveAttribute('title', /notes\.txt/);
  await expect(chips.nth(1).locator('.file-card-caption')).toHaveText('notes.txt');
  await expect(chatChipsAttrVisible(page, '#composerAttachmentChips')).resolves.toBe(true);
});

test('Attachment chips remove through the React action', async ({ page }) => {
  /* This spec asserts the Chinese accessible name of the remove control, and
     mockAuthedApp() pins the UI to English by default — declare the locale the
     assertion is written for instead of relying on the app's shipped default. */
  await mockAuthedApp(page, { lang: 'zh' });
  await mockProviderAndUpload(page, []);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.locator('#composerAttachInput').setInputFiles([
    { name: 'one.txt', mimeType: 'text/plain', buffer: Buffer.from('first') },
    { name: 'two.txt', mimeType: 'text/plain', buffer: Buffer.from('second') },
  ]);

  const chips = page.locator('#composerAttachmentChips .attachment-chip');
  await expect(chips).toHaveCount(2);
  await expect(chips.first()).toHaveAttribute('title', /one\.txt/);
  const remove = chips.first().locator('.file-card-remove');
  await remove.focus();
  await expect(remove).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(chips).toHaveCount(1);
  await expect(chips.first()).toHaveAttribute('title', /two\.txt/);
});

test('Attachment chips React mode always loads (no ?react=1 flag needed)', async ({ page }) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  const chatChips = page.locator('#composerAttachmentChips');
  await expect(chatChips).not.toHaveAttribute('data-mounted-by', /.+/);

  const retired = await page.evaluate(() => !('__socratesAttachmentsBridge' in window));
  expect(retired).toBe(true);
});

async function chatChipsAttrVisible(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    return !!el && !el.classList.contains('hidden');
  }, selector);
}

/* P_file-attachments — every accepted file is uploaded to
   POST /api/files and the pending entry resolves into a durable fileId.
   Multimodality no longer gates admission: a text-only model still
   receives the file as an attachment the read_attachment tool can read. */
const MOCK_UPLOAD = {
  id: 'file-uuid-1',
  name: 'shot.png',
  mimeType: 'image/png',
  size: 21,
  kind: 'image',
  sha256: 'deadbeef',
};

function mockProviderAndUpload(page, providers) {
  return page.route('**/api/**', async (route) => {
    const req = route.request();
    const apiUrl = req.url().replace('/api/v2/', '/api/');
    if (req.method() === 'POST' && apiUrl.includes('/api/files')) {
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_UPLOAD),
      });
      return;
    }
    if (req.method() === 'GET' && apiUrl.includes('/api/api-key')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ providers }),
      });
      return;
    }
    await route.fallback();
  });
}

test('Image upload is admitted for a text-only model and stored as a durable file', async ({
  page,
}) => {
  await mockAuthedApp(page);
  await mockProviderAndUpload(page, [
    {
      id: 'text-only',
      label: 'Text only',
      url: 'https://example.test/v1',
      model: 'text-model',
      hasKey: true,
      isActive: true,
      isBuiltIn: false,
      isMultimodal: false,
    },
  ]);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  await page.locator('#composerAttachInput').setInputFiles({
    name: 'shot.png',
    mimeType: 'image/png',
    buffer: Buffer.from('synthetic image bytes'),
  });

  /* The React chip settles through the durable upload path without a
     model-capability rejection. */
  const chip = page.locator('#composerAttachmentChips .attachment-chip');
  await expect(chip).toHaveCount(1);
  await expect(chip).not.toHaveClass(/pending|error/);
});

test('Image upload is admitted for a multimodal active model', async ({ page }) => {
  await mockAuthedApp(page);
  await mockProviderAndUpload(page, [
    {
      id: 'vision',
      label: 'Vision',
      url: 'https://example.test/v1',
      model: 'vision-model',
      hasKey: true,
      isActive: true,
      isBuiltIn: false,
      isMultimodal: true,
    },
  ]);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  await page.locator('#composerAttachInput').setInputFiles({
    name: 'shot.png',
    mimeType: 'image/png',
    buffer: Buffer.from('synthetic image bytes'),
  });
  const chip = page.locator('#composerAttachmentChips .attachment-chip');
  await expect(chip).toHaveCount(1);
  await expect(chip).not.toHaveClass(/pending|error/);
  await expect(chip.locator('.attachment-chip-visual')).toHaveAttribute('data-kind', 'image');
});

/* Regression: the attachment snapshot must activate the React-owned primary
   button so an attachment-only landing draft can enter chat. */
test('Attachment-only landing draft activates Send and enters chat', async ({ page }) => {
  await mockAuthedApp(page);
  await mockProviderAndUpload(page, [
    {
      id: 'any',
      label: 'Any',
      url: 'https://example.test/v1',
      model: 'm',
      hasKey: true,
      isActive: true,
      isBuiltIn: false,
      isMultimodal: false,
    },
  ]);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  await page.locator('#composerAttachInput').setInputFiles({
    name: 'report.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 fake'),
  });
  await expect(page.locator('#composerAttachmentChips .attachment-chip')).toHaveCount(1);

  const startBtn = page.locator('#composerPrimaryBtn');
  /* The React send control marks readiness with data-ready; `.active` was
     the legacy class and is no longer painted. */
  await expect(startBtn).toHaveAttribute('data-ready', 'true');
  await expect(startBtn).toHaveAttribute('aria-label', 'Send');
  /* The attachment row is visible in the shell (the composer's own shape
     flags are React state now, not a legacy `.has-text` class). */
  await expect(page.locator('#composerAttachmentChips')).not.toHaveClass(/hidden/);

  await startBtn.click();
  await expect(page.locator('#topicSetup')).toHaveClass(/hidden/);
  await expect(page.locator('#chatView')).not.toHaveClass(/hidden/);
});

test('Failed upload shows a retry affordance that re-runs the job', async ({ page }) => {
  await mockAuthedApp(page);
  let attempts = 0;
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const apiUrl = req.url().replace('/api/v2/', '/api/');
    if (req.method() === 'POST' && apiUrl.includes('/api/files')) {
      attempts++;
      if (attempts === 1) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: '{"error":"boom"}',
        });
      } else {
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(MOCK_UPLOAD),
        });
      }
      return;
    }
    if (req.method() === 'GET' && apiUrl.includes('/api/api-key')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          providers: [
            {
              id: 'any',
              label: 'Any',
              url: 'https://example.test/v1',
              model: 'm',
              hasKey: true,
              isActive: true,
              isBuiltIn: false,
              isMultimodal: false,
            },
          ],
        }),
      });
      return;
    }
    await route.fallback();
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  await page.locator('#composerAttachInput').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hello'),
  });

  /* First attempt fails → error chip with a retry button carrying the
     failure reason as its tooltip. */
  const chip = page.locator('#composerAttachmentChips .attachment-chip');
  await expect(chip).toHaveCount(1);
  await expect(chip).toHaveClass(/error/);
  const retryBtn = chip.getByRole('button', { name: /Retry upload/ });
  await expect(retryBtn).toHaveCount(1);
  await expect(chip.locator('.file-card-icon svg[aria-hidden="true"]')).toBeVisible();

  /* Retry re-uploads the retained File — no re-pick needed — and the
     same chip resolves into a durable fileId. */
  await retryBtn.click();
  await expect(chip).not.toHaveClass(/error|pending/);
  expect(attempts).toBe(2);
});

test('Re-picking an identical file is deduplicated', async ({ page }) => {
  await mockAuthedApp(page);
  await mockProviderAndUpload(page, [
    {
      id: 'any',
      label: 'Any',
      url: 'https://example.test/v1',
      model: 'm',
      hasKey: true,
      isActive: true,
      isBuiltIn: false,
      isMultimodal: false,
    },
  ]);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  const file = { name: 'dup.txt', mimeType: 'text/plain', buffer: Buffer.from('same bytes') };
  await page.locator('#composerAttachInput').setInputFiles(file);
  await page.locator('#composerAttachInput').setInputFiles(file);

  await expect(page.locator('#composerAttachmentChips .attachment-chip')).toHaveCount(1);
});

test('real byte samples drive the official attachment progress ring', async ({ page }) => {
  await mockAuthedApp(page);
  await mockProviderAndUpload(page, []);
  await page.addInitScript(() => {
    const localUploads = new WeakSet();
    const open = XMLHttpRequest.prototype.open;
    const send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...args) {
      if (method === 'POST' && /\/api\/(?:v2\/)?files$/.test(String(url))) localUploads.add(this);
      return open.call(this, method, url, ...args);
    };
    XMLHttpRequest.prototype.send = function (body) {
      if (!localUploads.has(this)) return send.call(this, body);
      window.sdkTestUpload = this;
    };
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.locator('#composerAttachInput').setInputFiles({
    name: 'progress.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('temporary upload'),
  });
  await expect.poll(() => page.evaluate(() => Boolean(window.sdkTestUpload))).toBe(true);
  const chip = page.locator('#composerAttachmentChips .attachment-chip');
  const bar = chip.getByRole('progressbar', { name: 'Upload progress: progress.txt' });
  await expect(chip.locator('.file-card-spinner')).toBeVisible();
  await expect(bar).toHaveCount(0);
  await page.evaluate(() =>
    window.sdkTestUpload.upload.dispatchEvent(
      new ProgressEvent('progress', { lengthComputable: true, loaded: 37, total: 100 }),
    ),
  );
  await expect(bar).toHaveAttribute('aria-valuenow', '37');
  await expect(chip.locator('.file-card-spinner')).toHaveCount(0);
  await page.evaluate(() => window.sdkTestUpload.upload.dispatchEvent(new ProgressEvent('load')));
  await expect(bar).toHaveCount(0);
  await expect(chip.locator('.file-card-spinner')).toBeVisible();
  await page.evaluate(() => {
    const xhr = window.sdkTestUpload;
    Object.defineProperties(xhr, {
      status: { value: 201 },
      responseText: { value: JSON.stringify({ id: 'progress-file', kind: 'text' }) },
    });
    xhr.dispatchEvent(new ProgressEvent('load'));
  });
  await expect(chip).not.toHaveClass(/pending|error/);
  await expect(chip.locator('.shared-file-type-icon svg')).toHaveCount(1);
});

test('Document upload (PDF) produces a fileId pointer chip', async ({ page }) => {
  await mockAuthedApp(page);
  await mockProviderAndUpload(page, [
    {
      id: 'any',
      label: 'Any',
      url: 'https://example.test/v1',
      model: 'm',
      hasKey: true,
      isActive: true,
      isBuiltIn: false,
      isMultimodal: false,
    },
  ]);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  await page.locator('#composerAttachInput').setInputFiles({
    name: 'report.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 fake'),
  });
  const chip = page.locator('#composerAttachmentChips .attachment-chip');
  await expect(chip).toHaveCount(1);
  await expect(chip).not.toHaveClass(/pending|error/);
  /* PDFs classify as documents in the rendered attachment affordance. */
  await expect(chip.locator('.file-card-caption')).toHaveText('report.pdf');
  await expect(chip.locator('.file-card-subcaption')).toContainText('PDF');
});

/* P_composer-attachment-layout — the row starts at the sheet's content edge,
   level with the tools control, and keeps two fixed preview shapes: a 64×64
   image tile and a 144px-wide document preview. The row used to mirror the inline
   editor's tools-column inset, so the first card floated ~42px inside the
   sheet. The image tile once inherited a 56px flex basis from the parity
   layer, so it rendered 56×64. */
test('Composer attachment previews start level with the tools control and keep their shapes', async ({
  page,
}) => {
  await mockAuthedApp(page);
  await mockProviderAndUpload(page, []);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  await page.locator('#composerAttachInput').setInputFiles([
    { name: 'cat.png', mimeType: 'image/png', buffer: png },
    {
      name: 'lecture-notes.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 fake'),
    },
  ]);

  const chips = page.locator('#composerAttachmentChips .attachment-chip');
  await expect(chips).toHaveCount(2);
  /* Let the 180ms entrance animation settle; a mid-animation transform
     would make the measured card a fraction narrower. */
  await page.waitForTimeout(300);
  const imageBox = await chips.nth(0).boundingBox();
  const fileBox = await chips.nth(1).boundingBox();
  expect(imageBox).not.toBeNull();
  expect(fileBox).not.toBeNull();
  expect(Math.round(imageBox.width)).toBe(64);
  expect(Math.round(imageBox.height)).toBe(64);
  expect(Math.round(fileBox.width)).toBe(144);
  expect(Math.round(fileBox.height)).toBe(156);
  const pageBox = await chips.nth(1).locator('.file-card-preview').boundingBox();
  expect(Math.round(pageBox.height)).toBe(112);

  /* The strip no longer mirrors the editor's tools-column inset: it starts
     at the sheet content edge with the same 8px rhythm as the tools control
     below it. */
  const toolsLeft = await page
    .locator('#composerInputWrap [data-composer-control="tools"]')
    .evaluate((node) => node.getBoundingClientRect().left);
  expect(Math.abs(imageBox.x - toolsLeft - 8)).toBeLessThanOrEqual(1);
});
