import { test, expect } from './_state-fixture.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

// A real one-page PDF with a painted rectangle and a valid cross-reference table.
function pdfFixture() {
  const stream = '0 0 1 rg 20 20 100 100 re f\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ];
  let body = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const start = Buffer.byteLength(body);
  body += `xref\n0 5\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(body);
}

test('sent PDF renders with a JavaScript worker under the production CSP', async ({ page }) => {
  await mockAuthedApp(page);
  await page.route('**/api/v2/files/pdf-preview-fixture/raw?inline=1', (route) =>
    route.fulfill({ contentType: 'application/pdf', body: pdfFixture() }),
  );
  // Mirror nginx's default .mjs MIME mapping: a regression must fail here.
  await page.route('**/assets/*.mjs', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, contentType: 'application/octet-stream' });
  });
  const workerPromise = page.waitForEvent('worker');
  await page.goto('/');
  await waitForAppShell(page);
  await page.evaluate(() => {
    window.__testActivateMainView('chatView');
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({ session: { messages: [] } });
    window.addMessage('user', 'Preview this PDF.', null, null, [
      {
        id: 'pdf-preview',
        kind: 'document',
        docKind: 'pdf',
        name: 'preview.pdf',
        mime: 'application/pdf',
        size: 500,
        fileId: 'pdf-preview-fixture',
      },
    ]);
  });
  await page.locator('.msg.user .file-card').click();
  const worker = await workerPromise;
  expect(worker.url()).toMatch(/\/assets\/pdf\.worker\.min-[\w-]+\.js$/);
  await expect(page.locator('.doc-preview-toolbar-page')).toHaveText('1 / 1');
  const canvas = page.locator('.doc-preview-page-canvas');
  await expect(canvas).toBeVisible();
  await expect
    .poll(() =>
      canvas.evaluate((element) => {
        const pixels = element
          .getContext('2d')
          .getImageData(0, 0, element.width, element.height).data;
        for (let index = 0; index < pixels.length; index += 4) {
          if (pixels[index] === 0 && pixels[index + 1] === 0 && pixels[index + 2] === 255)
            return true;
        }
        return false;
      }),
    )
    .toBe(true);
});

test('mobile Library PDF clears the placeholder and repaints at the latest zoom', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAuthedApp(page);
  await page.route(/\/api\/(?:v2\/)?files(\?|$)/, (route) =>
    route.fulfill({
      json: {
        files: [
          {
            id: 'pdf-preview-fixture',
            name: 'preview.pdf',
            mimeType: 'application/pdf',
            kind: 'document',
            size: 500,
            uploadedAt: '2026-12-05T08:00:00Z',
          },
        ],
        hasMore: false,
      },
    }),
  );
  await page.route('**/api/v2/files/pdf-preview-fixture/raw?inline=1', (route) =>
    route.fulfill({ contentType: 'application/pdf', body: pdfFixture() }),
  );
  await page.goto('/library');
  await waitForAppShell(page);
  const filename = page.locator('.library-open-item').getByText('preview.pdf', { exact: true });
  await filename.click();
  const dialog = page.locator('.detail-surface');
  const pdf = dialog.locator('.doc-preview-content--pdf');
  const canvas = pdf.locator('canvas');
  await expect(canvas).toBeVisible();
  await expect(pdf.locator('.doc-preview-page-loading')).toHaveCount(0);
  const before = await canvas.evaluate((element) => element.width);
  const zoom = dialog.getByRole('button', { name: 'Zoom in' });
  await zoom.click();
  await zoom.click();
  await dialog.getByRole('button', { name: 'Zoom out' }).click();
  await expect(dialog.locator('.doc-preview-toolbar-zoom')).toHaveText('125%');
  await expect
    .poll(() => canvas.evaluate((element) => element.width))
    .toBeGreaterThan(before * 1.2);
  await expect.poll(() => canvas.evaluate((element) => element.width)).toBeLessThan(before * 1.3);
  expect(await pdf.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(25);
  await expect(canvas).toHaveCount(1);
  await expect(pdf.locator('.doc-preview-page-loading')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(filename).toBeFocused();
  await filename.press('Enter');
  await expect(dialog.locator('.doc-preview-toolbar-zoom')).toHaveText('100%');
  await expect(canvas).toBeVisible();
  await expect(pdf.locator('.doc-preview-page-loading')).toHaveCount(0);
});

test('real PDF shares the desktop dock width with its host and becomes modal when space runs out', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockAuthedApp(page);
  await page.route(/\/api\/(?:v2\/)?files(\?|$)/, (route) =>
    route.fulfill({
      json: {
        files: [{ id: 'dock-paper', name: 'Docked paper.pdf', mimeType: 'application/pdf' }],
      },
    }),
  );
  await page.route('**/api/v2/files/dock-paper/raw?inline=1', (route) =>
    route.fulfill({ contentType: 'application/pdf', body: pdfFixture() }),
  );
  await page.goto('/library');
  await waitForAppShell(page);
  const opener = page.locator('.library-open-item').getByText('Docked paper.pdf', { exact: true });
  await opener.click();
  const panel = page.getByRole('dialog', { name: 'Docked paper.pdf' });
  await expect(panel.locator('canvas')).toBeVisible();
  const html = page.locator('html');
  const shell = page.locator('#appShell');
  for (const width of [1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(html).toHaveAttribute('data-detail-layout', 'docked');
    await expect(shell).toHaveJSProperty('inert', false);
    await expect(async () => {
      const bounds = await page.evaluate(() => ({
        main: document.querySelector('.app-shell .main').getBoundingClientRect().right,
        rail: document.querySelector('#sidebar').getBoundingClientRect().width,
        paper: document.querySelector('.detail-surface').getBoundingClientRect().toJSON(),
      }));
      expect(Math.abs(bounds.main - bounds.paper.left)).toBeLessThanOrEqual(1);
      expect(bounds.main - bounds.rail).toBeGreaterThanOrEqual(559);
      expect(bounds.paper.width).toBeGreaterThanOrEqual(500);
      expect(bounds.paper.width).toBeLessThanOrEqual(860);
    }).toPass();
    if (width === 1440)
      await testInfo.attach('pdf-docked-1440', {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
  }
  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(html).toHaveAttribute('data-detail-layout', 'modal');
    await expect(shell).toHaveJSProperty('inert', true);
    await expect(panel).toHaveAttribute('aria-modal', 'true');
    await expect(page.locator('.detail-backdrop')).toBeVisible();
    await expect(panel.locator('canvas')).toHaveCount(1);
  }
  await expect(panel).toHaveCSS('width', '390px');
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await expect(shell).toHaveJSProperty('inert', false);
  await expect(html).not.toHaveAttribute('data-detail-file-preview', '');
});

// Minimal genuine OOXML package: heading, Chinese body text, and a table.
const DOCX_FIXTURE =
  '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';

test('Library Word preview renders headings, Chinese text and table from real DOCX bytes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'none' });
  let releaseFile;
  const pendingFile = new Promise((resolve) => {
    releaseFile = resolve;
  });
  await mockAuthedApp(page);
  await page.route(/\/api\/(?:v2\/)?files(\?|$)/, (route) =>
    route.fulfill({
      json: {
        files: [
          {
            id: 'word-preview-fixture',
            name: '课堂笔记.docx',
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            kind: 'document',
            size: 1800,
            uploadedAt: '2026-12-05T08:00:00Z',
          },
        ],
        hasMore: false,
      },
    }),
  );
  await page.route('**/api/v2/files/word-preview-fixture/raw?inline=1', async (route) => {
    await pendingFile;
    await route.fulfill({
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      headers: { 'Content-Disposition': 'attachment; filename="notes.docx"' },
      body: Buffer.from(DOCX_FIXTURE, 'base64'),
    });
  });
  await page.goto('/library');
  await waitForAppShell(page);
  const filename = page.locator('.library-open-item').getByText('课堂笔记.docx', { exact: true });
  await filename.click();
  const dialog = page.locator('.detail-surface');
  const skeleton = dialog.locator('.doc-preview-skeleton');
  const bar = skeleton.locator('.doc-preview-skeleton-bar').first();
  let paperTop;
  try {
    await expect(skeleton).toBeVisible();
    await expect(bar).toHaveCSS('animation-name', 'ui-shimmer-sweep');
    await expect(dialog.locator('.doc-preview-stage')).toHaveAttribute('aria-busy', 'true');
    await expect
      .poll(() =>
        dialog.evaluate((el) => el.getAnimations().some((a) => a.playState === 'running')),
      )
      .toBe(false);
    paperTop = (await skeleton.locator('.doc-preview-skeleton-paper').boundingBox()).y;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(bar).toHaveCSS('animation-name', 'none');
    await expect
      .poll(() => skeleton.evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration)))
      .toBeLessThan(0.001);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(skeleton).toHaveCSS('transition-duration', '0s');
    await expect
      .poll(() =>
        dialog.evaluate((el) => el.getAnimations().some((a) => a.playState === 'running')),
      )
      .toBe(false);
  } finally {
    releaseFile();
  }
  const body = dialog.locator('.docx-body');
  await expect(body.getByRole('heading', { name: '预览测试：课堂笔记' })).toBeVisible();
  await expect(body.getByText('正文确实来自 Word 文件，而不是文件名或加载提示。')).toBeVisible();
  await expect(body.getByRole('cell', { name: '100 Hz' })).toBeVisible();
  await expect(dialog.locator('.doc-preview-stage')).toHaveAttribute('aria-busy', 'false');
  await expect(skeleton).toHaveCSS('transition-property', 'opacity, visibility');
  await expect(skeleton).toBeHidden();
  expect((await body.boundingBox()).y).toBeCloseTo(paperTop, 0);
  await expect(dialog.locator('.doc-preview-status')).toHaveCount(0);
  await expect(dialog.locator('.detail-download')).toHaveAttribute(
    'href',
    '/api/v2/files/word-preview-fixture/raw',
  );
});

const JPX_PIXELS =
  '/0//UQAvAAAAAAAMAAAADAAAAAAAAAAAAAAADAAAAAwAAAAAAAAAAAADBwEBBwEBBwEB/1IADAAAAAEAAwQEAAH/XAANQEBISFBISFBISFD/ZAAlAAFDcmVhdGVkIGJ5IE9wZW5KUEVHIHZlcnNpb24gMi41LjT/kAAKAAAAAAB1AAH/k9+AMAI4+lIKT8+0FAjwXAMXz7QUDfXYSF/H2gYAAai/x9oGAAj9U8D5AQABt8faDAAQMKjIxhrH2gwADy31qGs/wPkCABAw/rvH2g4AHPhIEuJ1X8faDgAcTFuG9oigwPkCABz4X7//2Q==';

function imagePdfFixture() {
  const image = Buffer.from(JPX_PIXELS, 'base64');
  const command = 'q 100 0 0 100 20 20 cm /Im0 Do Q\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 160 160] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${command.length} >>\nstream\n${command}endstream`,
    `<< /Type /XObject /Subtype /Image /Width 12 /Height 12 /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /JPXDecode /Length ${image.length} >>\nstream\n${image.toString('latin1')}\nendstream`,
  ];
  let body = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const start = body.length;
  body +=
    `xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets
      .slice(1)
      .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
      .join('')}` +
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

async function openSampleFromLibrary(page, name, raw, content) {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAuthedApp(page);
  await page.route(/\/api\/(?:v2\/)?files(\?|$)/, (route) =>
    route.fulfill({
      json: {
        files: [
          {
            id: 'sample-preview',
            name,
            kind: 'document',
            size: 1800,
            uploadedAt: '2026-12-05T08:00:00Z',
          },
        ],
        hasMore: false,
      },
    }),
  );
  await page.route('**/api/v2/files/sample-preview/raw?inline=1', raw);
  if (content) await page.route('**/api/v2/files/sample-preview/content*', content);
  await page.goto('/library');
  await waitForAppShell(page);
  await page.locator('.library-open-item').getByText(name, { exact: true }).click();
  return page.locator('.detail-surface');
}

test('a real JPEG2000 page paints its embedded image using bundled PDF decoders', async ({
  page,
}) => {
  const drawer = await openSampleFromLibrary(page, 'color-scan.pdf', (route) =>
    route.fulfill({ contentType: 'application/pdf', body: imagePdfFixture() }),
  );
  const canvas = drawer.locator('.doc-preview-page-canvas');
  await expect(canvas).toBeVisible();
  expect(
    await canvas.evaluate((el) => {
      const { data } = el.getContext('2d').getImageData(0, 0, el.width, el.height);
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] >= 205 && data[i + 1] < 80 && data[i + 2] < 110) return true;
      }
      return false;
    }),
  ).toBe(true);
});

test('Word shows labelled extracted text when original layout cannot be rendered', async ({
  page,
}) => {
  const drawer = await openSampleFromLibrary(
    page,
    'damaged-layout.docx',
    (route) =>
      route.fulfill({ contentType: 'application/octet-stream', body: 'Not a ZIP container' }),
    (route) =>
      route.fulfill({
        json: { ok: true, text: 'Recovered from Word on the server.', truncated: false },
      }),
  );
  await expect(drawer.getByRole('status')).toHaveText(/Showing extracted text instead/);
  await expect(drawer.locator('.doc-preview-text')).toHaveText(
    'Recovered from Word on the server.',
  );
});

test('cloud storage unavailability is not mislabeled as a renderer error', async ({ page }) => {
  const drawer = await openSampleFromLibrary(page, 'cloud-file.pdf', (route) =>
    route.fulfill({
      status: 501,
      json: {
        code: 'CLOUD_FEATURE_UNAVAILABLE',
        message: 'Cloud file storage is not enabled yet.',
      },
    }),
  );
  await expect(drawer.getByRole('alert')).toContainText(
    'This deployment cannot access the original file.',
  );
  await expect(drawer.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  await expect(drawer.locator('canvas')).toHaveCount(0);
});
