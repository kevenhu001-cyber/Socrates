import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate';

/* Minimal OOXML fixtures: just the parts the preview parsers read, so the
   engines are exercised against real zip/XML bytes in a real browser. */

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

function docxBytes(): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '</Types>',
    ),
    '_rels/.rels': strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        '</Relationships>',
    ),
    'word/document.xml': strToU8(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        '<w:p><w:r><w:t>Office preview works</w:t></w:r></w:p>' +
        '</w:body></w:document>',
    ),
  });
}

function xlsxBytes(): Uint8Array {
  return zipSync({
    'xl/workbook.xml': strToU8(
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="复习" sheetId="2" r:id="rId2"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>' +
        '</Relationships>',
    ),
    'xl/sharedStrings.xml': strToU8(
      '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<si><t>Alpha</t></si><si><t>Beta</t></si></sst>',
    ),
    'xl/worksheets/sheet2.xml': strToU8(
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
        '<row r="1"><c r="A1"><v>88</v></c></row></sheetData></worksheet>',
    ),
    'xl/worksheets/sheet1.xml': strToU8(
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
        '<row r="2"><c r="A2"><v>42</v></c><c r="B2"><v>7</v></c></row>' +
        '</sheetData></worksheet>',
    ),
  });
}

function pptxBytes(): Uint8Array {
  return zipSync({
    'ppt/presentation.xml': strToU8(
      '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<p:sldSz cx="12192000" cy="6858000"/>' +
        '<p:sldIdLst><p:sldId r:id="rId1"/></p:sldIdLst></p:presentation>',
    ),
    'ppt/_rels/presentation.xml.rels': strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>' +
        '</Relationships>',
    ),
    'ppt/slides/slide1.xml': strToU8(
      '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" ' +
        'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree>' +
        '<p:sp><p:spPr><a:xfrm><a:off x="1000000" y="1000000"/><a:ext cx="8000000" cy="1200000"/></a:xfrm></p:spPr>' +
        '<p:txBody><a:p><a:r><a:t>Hello slides</a:t></a:r></a:p></p:txBody></p:sp>' +
        '</p:spTree></p:cSld></p:sld>',
    ),
  });
}

function pdfBytes() {
  const pageText = (text: string) => "BT /F1 8 Tf 40 750 Td (" + text + ") Tj ET";
  const pageStream = (text: string) => "<< /Length " + pageText(text).length +
    " >>\nstream\n" + pageText(text) + "\nendstream";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", pageStream("Fine print at eight points: 1+2=3."),
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 7 0 R >>",
    pageStream("Second page")
  ];
  let pdf = "%PDF-1.7\n";
  const offsets = objects.map((obj, i) => {const off=pdf.length;pdf+=(i+1)+" 0 obj\n"+obj+"\nendobj\n";return off;});
  const xref = pdf.length;
  pdf+="xref\n0 8\n0000000000 65535 f \n"+offsets.map((o)=>String(o).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF";
  return Buffer.from(pdf,"ascii");
}

const FILES = [
  {
    id: 'pdf-1',
    name: 'small-print.pdf',
    mimeType: 'application/pdf',
    contentType: 'application/pdf',
    bytes: pdfBytes,
  },
  {
    id: 'docx-1',
    name: 'report.docx',
    mimeType: DOCX_MIME,
    contentType: DOCX_MIME,
    bytes: docxBytes,
    marker: 'Office preview works',
  },
  {
    id: 'xlsx-1',
    name: 'budget.xlsx',
    mimeType: XLSX_MIME,
    contentType: XLSX_MIME,
    bytes: xlsxBytes,
    marker: 'Alpha',
  },
  {
    id: 'pptx-1',
    name: 'deck.pptx',
    mimeType: PPTX_MIME,
    contentType: PPTX_MIME,
    bytes: pptxBytes,
    marker: 'Hello slides',
  },
] as const;

async function fixture(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/v2/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const rawMatch = url.pathname.match(/^\/api\/v2\/files\/([^/]+)\/raw$/);
    if (rawMatch) {
      const file = FILES.find((entry) => entry.id === rawMatch[1]);
      if (!file) return route.fulfill({ status: 404, json: { message: 'not found' } });
      return route.fulfill({
        status: 200,
        contentType: file.contentType,
        body: Buffer.from(file.bytes()),
      });
    }
    switch (url.pathname) {
      case '/api/v2/auth/me':
        return route.fulfill({
          json: {
            user: {
              id: 'fixture-user',
              email: 'student@example.test',
              displayName: 'Student',
              preferences: {},
            },
          },
        });
      case '/api/v2/auth/csrf-token':
        return route.fulfill({
          json: { ok: true },
          headers: { 'set-cookie': 'csrf=fixture-token; Path=/; SameSite=Lax' },
        });
      case '/api/v2/config':
        return route.fulfill({ json: { hasBeagleKey: true } });
      case '/api/v2/sessions':
        return route.fulfill({ json: { sessions: [] } });
      case '/api/v2/files':
        return route.fulfill({
          json: {
            files: FILES.map((file) => ({
              id: file.id,
              name: file.name,
              mimeType: file.mimeType,
              size: 1024,
              kind: file.mimeType === 'application/pdf' ? 'pdf' : 'document',
              uploadedAt: '2026-12-08T00:00:00.000Z',
            })),
          },
        });
      case '/api/v2/artifacts':
        return route.fulfill({ json: { artifacts: [] } });
      default:
        return route.fulfill({ status: 404, json: { message: 'Unknown fixture endpoint' } });
    }
  });
  return errors;
}

test('library renders docx, xlsx and pptx through the office preview engines', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors = await fixture(page);
  await page.goto('/library');
  await expect(page.getByText('report.docx')).toBeVisible();

  const report = page.locator('[data-library-entry]').filter({ hasText: 'report.docx' });
  await report.click();
  await expect(page.locator('.docx-body')).toContainText('Office preview works');
  await page.screenshot({
    path: testInfo.outputPath('document-fullscreen-desktop.png'),
    animations: 'disabled',
  });
  await page.keyboard.press('Escape');
  await expect(report).toBeFocused();

  await page.getByText('budget.xlsx').click();
  await expect(page.locator('.xlsx-table')).toContainText('Alpha');
  await expect(page.locator('.xlsx-table')).toContainText('42');
  await page.keyboard.press('Escape');

  await page.getByText('deck.pptx').click();
  await expect(page.locator('.pptx-slide')).toContainText('Hello slides');
  expect(errors).toEqual([]);
});


test('workbench marks the current PDF page on a phone and returns to the draft', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = await fixture(page);
  await page.addInitScript(() => localStorage.setItem('socrates-cookie-consent', 'essential'));
  await page.route(/\/api\/v2\/files$/, (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    return route.fulfill({
      json: {
        id: 'pdf-annotation', name: 'workspace-annotation.jpg', kind: 'image',
        mimeType: 'image/jpeg', size: 1024,
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Tools and attachments' }).click();
  await page.getByRole('menuitem', { name: 'More tools', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Files, web and plugins' }).click();
  const workspace = page.getByRole('dialog', { name: 'Files, web and plugins' });
  await expect(workspace).toBeVisible();
  expect((await workspace.boundingBox())?.width).toBeCloseTo(390);
  await workspace.getByRole('button', { name: 'small-print.pdf' }).click();
  await workspace.getByRole('button', { name: 'Next page' }).click();
  await expect(workspace.getByRole('button', { name: 'Annotate page' })).toBeEnabled();
  await workspace.getByRole('button', { name: 'Annotate page' }).click();
  const annotation = workspace.getByRole('region', { name: 'Annotate preview' });
  await expect(annotation.getByText('small-print.pdf · page 2')).toBeVisible();
  await annotation.getByLabel('Annotation canvas').click();
  await annotation.getByRole('textbox', { name: 'Note (optional)' }).fill('Review this PDF page');
  await page.screenshot({ path: testInfo.outputPath('workbench-pdf-phone.png'), animations: 'disabled' });
  await annotation.getByRole('button', { name: 'Add to draft' }).click();
  await expect(workspace).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toHaveValue(/small-print\.pdf · page 2[\s\S]*Review this PDF page/);
  expect(errors).toEqual([]);
});

test('a shared transcript file preview opens full-screen and returns focus', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = await fixture(page);
  await page.addInitScript(() => localStorage.setItem('socrates-cookie-consent', 'essential'));
  const filler = Array.from({ length: 24 }, (_, index) => [
    {
      id: `before-user-${index}`,
      role: 'user',
      rawText: `Earlier question ${index} with enough transcript content to push the attachment upward.`,
    },
    {
      id: `before-assistant-${index}`,
      role: 'assistant',
      rawText: `Earlier answer ${index} with enough transcript content to push the attachment upward.`,
    },
  ]).flat();
  await page.route('**/api/v2/shares/shared-file-fixture', (route) =>
    route.fulfill({
      json: {
        id: 'shared-file-fixture',
        title: 'Shared file evidence',
        messages: [
          {
            id: 'shared-file-user',
            role: 'user',
            rawText: 'Please review the attached evidence.',
            attachments: [
              {
                id: 'attachment-1',
                fileId: 'pdf-1',
                name: 'small-print.pdf',
                kind: 'pdf',
                mime: 'application/pdf',
                size: 1024,
              },
            ],
          },
          { id: 'shared-file-assistant', role: 'assistant', rawText: 'The attachment is evidence.' },
          ...filler,
        ],
      },
    }),
  );

  await page.goto('/a/shared-file-fixture');
  const trigger = page.getByRole('button', { name: 'Preview small-print.pdf' });
  await trigger.click();
  const frame = page.locator('[data-fullscreen-file-preview]');
  await expect(frame).toBeVisible();
  await expect(frame).toHaveAttribute('role', 'dialog');
  const box = await frame.boundingBox();
  expect(box?.x).toBe(0);
  expect(box?.y).toBe(0);
  expect(box?.width).toBe(390);
  expect(box?.height).toBe(844);
  await expect
    .poll(() => frame.evaluate((node) => node.contains(document.activeElement)))
    .toBe(true);
  await expect(
    page.getByRole('region', { name: 'PDF page' }).locator('[data-pdf-page="1"] canvas'),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('pdf-fullscreen-mobile.png'),
    animations: 'disabled',
  });
  await page.keyboard.press('Escape');
  await expect(frame).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(errors).toEqual([]);
});

test('PDF visible text can be selected and copied at its rendered coordinates', async ({
  page, context,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors = await fixture(page);
  await page.addInitScript(() => localStorage.setItem('socrates-cookie-consent', 'essential'));
  await page.goto('/library');
  await page.getByText('small-print.pdf', { exact: true }).click();
  const reader = page.getByRole('region', { name: 'PDF page' });
  const canvas = reader.locator('[data-pdf-page="1"] canvas');
  const expected = 'Fine print at eight points: 1+2=3.';
  await expect(reader.getByText(expected, { exact: true })).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('PDF page not visible');
  // The native PDF fixture lays out this line at (40, 750) on a 612×792 page.
  const scale = box.width / 612;
  const y = box.y + 38 * scale;
  await page.mouse.move(box.x + 40.5 * scale, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 180 * scale, y, { steps: 20 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe(expected);
  await page.keyboard.press('Control+c');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
  await expect(reader.getByText(expected, { exact: true })).toHaveCount(1);
  const jump = page.getByRole('textbox', { name: 'Go to page' });
  await jump.fill('2');
  await jump.press('Enter');
  await expect(reader.getByText('Second page', { exact: true })).toBeVisible();
  await expect(jump).toHaveValue('2');
  expect(errors).toEqual([]);
});

test('PDF page overview and zoom controls work from the toolbar and keyboard', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const errors = await fixture(page);
  await page.addInitScript(() => localStorage.setItem('socrates-cookie-consent', 'essential'));
  await page.goto('/library');
  await page.getByText('small-print.pdf', { exact: true }).click();
  const reader = page.getByRole('region', { name: 'PDF page' });
  await expect(reader.locator('[data-pdf-page="1"] canvas')).toBeVisible();

  await page.getByRole('button', { name: 'Show page overview' }).click();
  const overview = page.getByRole('navigation', { name: 'Page overview' });
  await expect(overview).toBeVisible();
  const second = overview.getByRole('button', { name: 'Page 2' });
  await second.click();
  await expect(reader).toContainText('Second page');
  await expect(second).toHaveAttribute('aria-current', 'page');
  await page.screenshot({ path: testInfo.outputPath('pdf-overview-desktop.png') });

  await page.getByRole('button', { name: /Reset zoom/ }).click();
  await expect(page.getByText('100%', { exact: true })).toBeVisible();
  await reader.focus();
  await page.keyboard.press('-');
  await expect(page.getByText('75%', { exact: true })).toBeVisible();
  await page.keyboard.press('0');
  await expect(page.getByText('100%', { exact: true })).toBeVisible();
  await page.keyboard.press('+');
  await expect(page.getByText('125%', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Reset zoom/ }).click();
  await expect(page.getByText('100%', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('PDF on a high-density mobile screen', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });

  test('library PDF stays sharp and jumps to an entered page', async ({ page }) => {
    const errors = await fixture(page);
    await page.addInitScript(() => localStorage.setItem('socrates-cookie-consent', 'essential'));
    await page.goto('/library');
    await page.getByText('small-print.pdf', { exact: true }).click();
    const canvas = page
      .getByRole('region', { name: 'PDF page' })
      .locator('[data-pdf-page="1"] canvas');
    const pixels = () => canvas.evaluate((node: HTMLCanvasElement) => ({
      width: node.width, height: node.height, cssWidth: node.clientWidth
    }));
    await expect(canvas).toBeVisible();
    const fit = await pixels();
    expect(fit.width / fit.cssWidth).toBeGreaterThan(2.9);
    const jump = page.getByRole('textbox', { name: 'Go to page' });
    await jump.fill('2');
    await jump.press('Enter');
    await expect(page.getByText('Second page', { exact: true })).toHaveCount(1);
    await jump.fill('999');
    await jump.press('Enter');
    await expect(jump).toBeFocused();
    await expect(jump).toHaveValue('999');
    await expect(jump).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('alert')).toHaveText('Enter a page number from 1 to 2.');
    await jump.fill('2');
    await jump.press('Enter');
    await expect(page.getByRole('region', { name: 'PDF page' })).toBeFocused();
    await expect(page.getByRole('alert')).toHaveCount(0);

    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(async () => (await pixels()).cssWidth).toBeGreaterThan(fit.cssWidth * 2.9);
    const zoomed = await pixels();
    expect(zoomed.width * zoomed.height).toBeLessThan(12_010_000);

    const reader = page.getByRole('region', { name: 'PDF page' });
    // Zoom into the centre instead of leaving the viewport at the top-left.
    await expect.poll(() => reader.evaluate((el) => el.scrollLeft)).toBeGreaterThan(100);
    await reader.evaluate((el) => el.scrollTo(60, 150));
    await page.getByRole('button', { name: 'Close preview' }).click();
    await expect(
      page.locator('[data-library-entry]').filter({ hasText: 'small-print.pdf' }),
    ).toBeFocused();
    await page.getByText('small-print.pdf', { exact: true }).click();
    await expect(jump).toHaveValue('1');
    await expect.poll(async () => (await pixels()).cssWidth).toBe(zoomed.cssWidth);
    const offset = await reader.evaluate((el) => [el.scrollLeft, el.scrollTop]);
    expect(Math.abs(offset[0] - 60)).toBeLessThan(2);
    expect(Math.abs(offset[1] - 150)).toBeLessThan(2);
    expect(errors).toEqual([]);
  });
});

for (const width of [390, 1280]) {
  test(`cited PDF returns from a missing source and retries a temporary failure at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.addInitScript(() => localStorage.setItem('socrates-cookie-consent', 'essential'));
    const errors = await fixture(page);
    const sessionId = 'dafaaace-4212-4e79-9355-c910c6cf6ee8';
    const quote = 'The second page is the evidence.';
    const reference = 'fixture-private-pdf-reference';
    await page.route((url) => url.pathname === `/api/v2/sessions/${sessionId}`, (route) =>
      route.fulfill({
        json: {
          id: sessionId,
          title: 'PDF evidence',
          messages: [
            { id: 'pdf-question', role: 'user', rawText: 'Where is the evidence?' },
            {
              id: 'pdf-answer',
              role: 'assistant',
              rawText: quote,
              turnRuntime: {
                sources: [{ id: 'pdf-source', kind: 'pdf-page', title: 'Evidence PDF', page: 2, reference }],
                citations: [{ id: 'pdf-citation', sourceId: 'pdf-source' }],
                claims: [{ id: 'pdf-claim', quote, start: 0, end: quote.length, citationIds: ['pdf-citation'] }],
              },
            },
          ],
        },
      }),
    );
    const attempts: number[] = [];
    await page.route('**/api/v2/files/citation/pdf-bytes', (route) => {
      const request = route.request();
      expect(request.method()).toBe('GET');
      expect(request.headers()['x-pdf-reference']).toBe(reference);
      expect(request.headers()['x-pdf-page']).toBe('2');
      const status = [404, 503][attempts.length] ?? 200;
      attempts.push(status);
      if (status === 200) return route.fulfill({ contentType: 'application/pdf', body: pdfBytes() });
      return route.fulfill({ status, json: { code: status === 404 ? 'NOT_FOUND' : 'PDF_UNAVAILABLE' } });
    });

    await page.goto(`/chat/${sessionId}`);
    const citation = page.getByRole('button', { name: 'Evidence PDF · page 2' });
    const preview = page.getByRole('dialog', { name: 'Evidence PDF preview' });
    await citation.click();
    await expect(preview.getByText('PDF source unavailable', { exact: true })).toBeVisible();
    await expect(preview.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(0);
    await expect(preview.getByRole('link', { name: 'Open original' })).toHaveCount(0);
    const back = preview.getByRole('button', { name: 'Return to answer' });
    await back.focus();
    await page.keyboard.press('Enter');
    await expect(preview).toHaveCount(0);
    await expect(citation).toBeFocused();
    expect(attempts).toEqual([404]);

    await citation.press('Enter');
    await expect(preview.getByText('PDF source temporarily unavailable', { exact: true })).toBeVisible();
    await preview.getByRole('button', { name: 'Retry', exact: true }).click();
    const reader = preview.getByRole('region', { name: 'PDF page' });
    await expect(reader).toHaveAttribute('aria-busy', 'false');
    await expect(reader).toContainText('Second page');
    const jump = preview.getByRole('textbox', { name: 'Go to page' });
    await expect(jump).toHaveValue('2');
    const canvas = reader.locator('[data-pdf-page="2"] canvas');
    const fitted = await canvas.evaluate((element) => element.clientWidth);
    await preview.getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(() => canvas.evaluate((element) => element.clientWidth)).toBeGreaterThan(fitted);
    await preview.getByRole('button', { name: 'Previous page' }).click();
    await expect(reader).toContainText('Fine print at eight points');
    await preview.getByRole('button', { name: 'Close preview' }).click();
    await expect(citation).toBeFocused();

    await citation.press('Enter');
    await expect(reader).toContainText('Second page');
    await expect(jump).toHaveValue('2');
    await expect(preview.getByText('100%', { exact: true })).toBeVisible();
    const close = preview.getByRole('button', { name: 'Close preview' });
    await close.focus();
    await expect(page.getByRole('tooltip')).toContainText('Close preview');
    await page.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);
    await expect(citation).toBeFocused();
    expect(attempts).toEqual([404, 503, 200, 200]);

    // Reuse the authenticated source but quote the physical page actually read.
    const draft = page.getByRole('textbox', { name: 'Follow up' });
    await draft.fill('My draft question');
    let sends = 0;
    await page.route('**/api/v2/chat/stream', (route) => {
      sends += 1;
      return route.fulfill({ status: 409, body: 'Unexpected send' });
    });
    await citation.click();
    await expect(reader.getByText('Second page', { exact: true })).toBeVisible();
    await preview.getByRole('button', { name: 'Previous page' }).click();
    const passage = 'Fine print at eight points: 1+2=3.';
    const text = reader.getByText(passage, { exact: true });
    await expect(text).toBeVisible();
    await text.scrollIntoViewIfNeeded();
    const selected = await text.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return selection?.toString() ?? '';
    });
    expect(selected).toContain('Fine print at eight points: 1+2=3');
    await preview.getByRole('button', { name: 'Ask about selection' }).click();
    await expect(preview).toHaveCount(0);
    await expect(draft).toHaveValue(`My draft question\n\nSelected passage from Evidence PDF · PDF page 1\n> ${selected}`);
    await expect(draft).toBeFocused();
    expect(await draft.inputValue()).not.toContain(reference);
    expect(sends).toBe(0);
    expect(errors).toEqual([]);
  });
}


test('sheet tabs preserve edits and keep keyboard focus during navigation', async ({ page }) => {
  const errors = await fixture(page);
  await page.route('**/api/v2/studio/resolve/xlsx-1', (route) =>
    route.fulfill({
      json: {
        kind: 'file',
        file: { id: 'xlsx-1', name: 'budget.xlsx', mimeType: XLSX_MIME, kind: 'document', size: 100 },
      },
    }),
  );
  await page.goto('/library/studio/xlsx-1');
  await page.getByRole('gridcell', { name: 'Alpha' }).dblclick();
  await page.getByRole('textbox', { name: 'Cell value' }).fill('Updated');
  const first = page.getByRole('tab', { name: 'Data' });
  const second = page.getByRole('tab', { name: '复习' });
  await second.click();
  await expect(page.getByRole('grid', { name: '复习' })).toContainText('88');
  await second.press('ArrowLeft');
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('gridcell', { name: 'Updated' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the first spreadsheet edit is saved even immediately after opening', async ({ page }) => {
  await fixture(page);
  await page.addInitScript(() => localStorage.setItem('socrates-cookie-consent', 'essential'));
  const file = { id: 'xlsx-1', name: 'budget.xlsx', mimeType: XLSX_MIME, kind: 'document', size: 100 };
  let stored = Buffer.from(xlsxBytes());
  let writes = 0;
  await page.route('**/api/v2/studio/resolve/xlsx-1', (route) =>
    route.fulfill({ json: { kind: 'file', file } }));
  await page.route('**/api/v2/files/xlsx-1/raw', (route) =>
    route.fulfill({ contentType: XLSX_MIME, body: stored }));
  await page.route('**/api/v2/files/xlsx-1/content', async (route) => {
    const request = route.request();
    const body = request.postDataBuffer();
    if (!body) return route.fulfill({ status: 400, json: { error: 'Missing body' } });
    const parts = await new Response(new Uint8Array(body), {
      headers: { 'content-type': request.headers()['content-type'] },
    }).formData();
    const snapshot = parts.get('file');
    if (!(snapshot instanceof Blob)) return route.fulfill({ status: 400, json: { error: 'Missing file' } });
    stored = Buffer.from(await snapshot.arrayBuffer());
    writes += 1;
    return route.fulfill({ json: { ...file, size: stored.byteLength } });
  });

  await page.goto('/library/studio/xlsx-1');
  const studio = page.locator('[data-studio-kind=office]');
  const save = studio.locator('header').getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeDisabled();
  await page.getByRole('gridcell', { name: 'Alpha' }).dblclick();
  const entry = page.getByRole('textbox', { name: 'Cell value' });
  await entry.fill('First edit');
  await entry.press('Enter');
  await expect(page.getByRole('gridcell', { name: 'First edit' })).toBeVisible();
  await expect(save).toBeEnabled();
  await studio.getByRole('link', { name: 'Back to library' }).click();
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await save.click();
  await expect.poll(() => writes).toBe(1);
  await expect(studio.getByLabel('Saved', { exact: true })).toBeVisible();
  await page.reload();
  const edited = page.getByRole('gridcell', { name: 'First edit' });
  await expect(edited).toBeVisible();
  await expect(save).toBeDisabled();
  await edited.dblclick();
  await entry.fill('Canceled');
  await expect(save).toBeEnabled();
  await entry.press('Escape');
  await expect(edited).toBeVisible();
  await expect(save).toBeDisabled();
  await edited.dblclick();
  await entry.fill('Saved without Enter');
  await expect(save).toBeEnabled();
  await entry.press('Control+s');
  await expect.poll(() => writes).toBe(2);
  await expect(studio.getByLabel('Saved', { exact: true })).toBeVisible();
  await page.reload();
  const savedCell = page.getByRole('gridcell', { name: 'Saved without Enter' });
  await expect(savedCell).toBeVisible();
  await expect(save).toBeDisabled();
  await savedCell.dblclick();
  await entry.fill('Download without Enter');
  const download = page.waitForEvent('download');
  await studio.getByRole('button', { name: 'XLSX', exact: true }).click();
  const exported = unzipSync(readFileSync(await (await download).path()));
  expect(strFromU8(exported['xl/worksheets/sheet1.xml'])).toContain('Download without Enter');
  expect(writes).toBe(2);
  await expect(save).toBeEnabled();
});

test('spreadsheet edits retain original formulas, formatting and parts', async ({ page }) => {
  await fixture(page);
  await page.addInitScript(() => localStorage.setItem('socrates-cookie-consent', 'essential'));
  const file = { id: 'xlsx-1', name: 'budget.xlsx', mimeType: XLSX_MIME, kind: 'document', size: 100 };
  const original = unzipSync(xlsxBytes());
  original['[Content_Types].xml'] = strToU8(
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
  );
  original['_rels/.rels'] = strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  original['xl/_rels/workbook.xml.rels'] = strToU8(strFromU8(original['xl/_rels/workbook.xml.rels'])
    .replace('worksheets/sheet1.xml', 'worksheets/custom.xml')
    .replace('</Relationships>', '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>'));
  delete original['xl/worksheets/sheet1.xml'];
  original['xl/worksheets/custom.xml'] = strToU8(
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:C4"/><cols><col min="1" max="1" width="24" customWidth="1"/></cols><sheetData>' +
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="1" t="s"><v>1</v></c><c r="C1"><v>1</v></c></row>' +
    '<row r="2"><c r="A2"><v>42</v></c><c r="B2"><v>7</v></c><c r="C2"><v>3</v></c></row>' +
    '<row r="3"><c r="A3"><f>SUM(A2:B2)</f><v>49</v></c></row>' +
    '<row r="4"><c r="A4" t="inlineStr"><is><t>Summary</t></is></c></row>' +
    '</sheetData><mergeCells count="1"><mergeCell ref="A4:B4"/></mergeCells></worksheet>',
  );
  original['xl/styles.xml'] = strToU8('<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font/><font><b/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf fontId="0" fillId="0" borderId="0" numFmtId="0"/></cellStyleXfs><cellXfs count="2"><xf fontId="0" fillId="0" borderId="0" numFmtId="0" xfId="0"/><xf fontId="1" fillId="0" borderId="0" numFmtId="0" xfId="0"/></cellXfs></styleSheet>');
  let stored = Buffer.from(zipSync(original));
  let writes = 0;
  await page.route('**/api/v2/studio/resolve/xlsx-1', (route) =>
    route.fulfill({ json: { kind: 'file', file } }));
  await page.route('**/api/v2/files/xlsx-1/raw', (route) =>
    route.fulfill({ contentType: XLSX_MIME, body: stored }));
  await page.route('**/api/v2/files/xlsx-1/content', async (route) => {
    const request = route.request();
    const body = request.postDataBuffer();
    if (!body) return route.fulfill({ status: 400, json: { error: 'Missing body' } });
    const parts = await new Response(new Uint8Array(body), {
      headers: { 'content-type': request.headers()['content-type'] },
    }).formData();
    const snapshot = parts.get('file');
    if (!(snapshot instanceof Blob)) return route.fulfill({ status: 400, json: { error: 'Missing file' } });
    stored = Buffer.from(await snapshot.arrayBuffer());
    writes += 1;
    return route.fulfill({ json: { ...file, size: stored.byteLength } });
  });

  await page.goto('/library/studio/xlsx-1');
  const studio = page.locator('[data-studio-kind=office]');
  const save = studio.locator('header').getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeDisabled();
  await expect(studio.getByText(/Formulas are preserved/)).toBeVisible();
  const formula = page.getByRole('gridcell', { name: '49' });
  await expect(formula).toHaveAttribute('aria-readonly', 'true');
  await formula.dblclick();
  await expect(page.getByRole('textbox', { name: 'Cell value' })).toHaveCount(0);
  const change = async (cell: string, value: string) => {
    await studio.locator(`[data-cell="${cell}"]`).dblclick();
    const entry = page.getByRole('textbox', { name: 'Cell value' });
    await entry.fill(value);
    await entry.press('Enter');
  };
  await change('0:0', ' 单词 <&> ');
  await change('0:2', '007');
  await change('1:0', '0.000000000000001');
  await change('1:2', '1234567890123456');
  await change('1:1', '');
  await expect(save).toBeEnabled();
  await expect(formula).toHaveText('49');
  await save.click();
  await expect.poll(() => writes).toBe(1);
  await expect(studio.getByLabel('Saved', { exact: true })).toBeVisible();
  const output = unzipSync(stored);
  expect(Object.keys(output).sort()).toEqual(Object.keys(original).sort());
  for (const name of Object.keys(original)) {
    if (!['xl/workbook.xml', 'xl/worksheets/custom.xml'].includes(name)) {
      expect(output[name], name).toEqual(original[name]);
    }
  }
  const xml = strFromU8(output['xl/worksheets/custom.xml']);
  expect(xml).toContain('<f>SUM(A2:B2)</f><v>49</v>');
  expect(xml).toContain('r="B1" s="1" t="s"');
  expect(xml).toContain('width="24"');
  expect(xml).toContain('ref="A4:B4"');
  expect(xml).toContain('xml:space="preserve"> 单词 &lt;&amp;&gt; </t>');
  expect(xml).toContain('<c r="C1" t="inlineStr"><is><t>007</t></is></c>');
  expect(xml).toContain('<c r="A2"><v>0.000000000000001</v></c>');
  expect(xml).toContain('<c r="C2" t="inlineStr"><is><t>1234567890123456</t></is></c>');
  expect(xml).toMatch(/<c r="B2"\s*\/>|<c r="B2"><\/c>/);
  expect(strFromU8(output['xl/workbook.xml'])).toContain('fullCalcOnLoad="1"');
  await page.reload();
  await expect(page.getByRole('gridcell', { name: '单词 <&>' })).toBeVisible();
  await expect(page.getByRole('gridcell', { name: '007' })).toBeVisible();
  await expect(page.getByRole('gridcell', { name: '0.000000000000001' })).toBeVisible();
  await expect(page.getByRole('gridcell', { name: '49' })).toBeVisible();
  await page.getByRole('tab', { name: '复习' }).click();
  await expect(page.getByRole('gridcell', { name: '88' })).toBeVisible();
  await expect(save).toBeDisabled();
});

test('office editors follow the resolved system appearance', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'auto'));
  const errors = await fixture(page);
  await page.route('**/api/v2/studio/resolve/docx-1', (route) =>
    route.fulfill({
      json: {
        kind: 'file',
        file: { id: 'docx-1', name: 'report.docx', mimeType: DOCX_MIME, kind: 'document', size: 100 },
      },
    }),
  );
  await page.goto('/library/studio/docx-1');
  await expect(page.locator('.docx-editor.dark').first()).toBeVisible({ timeout: 15000 });
  expect(errors).toEqual([]);
});

test('Office keeps edits made while an earlier save is in flight', async ({ page }) => {
  await fixture(page);
  await page.addInitScript(() => localStorage.setItem('socrates-cookie-consent', 'essential'));
  let file = { id: 'docx-1', name: 'report.docx', mimeType: DOCX_MIME, kind: 'document', size: 100 };
  let stored: Buffer<ArrayBuffer> = Buffer.from(docxBytes());
  let writes = 0;
  let finishFirst!: () => void;
  const firstResponse = new Promise<void>((resolve) => { finishFirst = resolve; });

  await page.route('**/api/v2/studio/resolve/docx-1', (route) =>
    route.fulfill({ json: { kind: 'file', file } }));
  await page.route('**/api/v2/files/docx-1/raw', (route) =>
    route.fulfill({ contentType: DOCX_MIME, body: stored }));
  await page.route('**/api/v2/files/docx-1/content', async (route) => {
    const request = route.request();
    if (request.method() !== 'PUT') return route.fulfill({ json: {} });
    const body = request.postDataBuffer();
    if (!body) return route.fulfill({status: 400, json: {error:'Missing body'}});
    const parts = await new Response(new Uint8Array(body), {
      headers: { 'content-type': request.headers()['content-type'] },
    }).formData();
    const snapshot = parts.get('file');
    if (!(snapshot instanceof Blob)) return route.fulfill({status: 400, json: {error:'Missing file'}});
    if (++writes === 1) await firstResponse;
    stored = Buffer.from(await snapshot.arrayBuffer());
    file = { ...file, name: String(parts.get('name')), size: stored.byteLength };
    return route.fulfill({ json: file });
  });

  await page.goto('/library/studio/docx-1');
  const studio = page.locator('[data-studio-kind=office]');
  const name = studio.locator('header').getByRole('textbox', { name: 'Document name' }).first();
  const editor = studio.locator('[contenteditable=true]').filter({ hasText: 'Office preview works' });
  await expect(editor.first()).toBeVisible({timeout:15000});
  const save = studio.locator('header').getByRole('button', { name: 'Save', exact: true }).first();
  await name.fill('Snapshot A');
  await save.click();
  await expect.poll(() => writes).toBe(1);
  try {
    await name.fill('Revision B');
    await editor.first().click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' plus a later edit');
  } finally {
    finishFirst();
  }
  await expect(studio.getByText('Unsaved changes', { exact: true })).toBeVisible();
  await expect(name).toHaveValue('Revision B');
  expect(file.name).toBe('Snapshot A.docx');
  await studio.getByRole('link', { name: 'Back to library' }).click();
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible();
  await page.getByRole('button', {name:'Keep editing'}).click();
  await save.click();
  await expect.poll(() => file.name).toBe('Revision B.docx');
  await expect(studio.getByLabel('Saved', {exact:true})).toBeVisible();
  await page.reload();
  await expect(name).toHaveValue('Revision B');
  await expect(editor.first()).toContainText('plus a later edit');
});

test('conversation PDF fills the screen and keeps the reading start on resize', async ({
  page,
}, testInfo) => {
  const errors = await fixture(page);
  await page.addInitScript(() => localStorage.setItem('socrates-cookie-consent', 'essential'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/v2/sessions/pdf-chat?*', (route) =>
    route.fulfill({
      json: {
        id: 'pdf-chat',
        title: 'PDF chat',
        messages: [
          {
            id: 'pdf-user',
            role: 'user',
            rawText: 'Review this PDF.',
            attachments: [
              {
                id: 'attachment-1',
                fileId: 'pdf-1',
                name: 'small-print.pdf',
                kind: 'pdf',
                mime: 'application/pdf',
                size: 1024,
              },
            ],
          },
          { id: 'pdf-answer', role: 'assistant', rawText: 'I can inspect it.' },
        ],
      },
    }),
  );

  await page.goto('/chat/pdf-chat');
  await page.getByRole('button', { name: 'Preview small-print.pdf' }).click();
  const panel = page.getByRole('dialog', { name: 'File preview' });
  const reader = panel.getByRole('region', { name: 'PDF page' });
  const canvas = reader.locator('[data-pdf-page="1"] canvas');
  await expect(canvas).toBeVisible();
  const visibleInk = async () =>
    reader.evaluate((frame) => {
      const node = frame.querySelector('canvas');
      const context = node?.getContext('2d');
      if (!node || !context) return -1;
      const frameBox = frame.getBoundingClientRect();
      const canvasBox = node.getBoundingClientRect();
      const scaleX = node.width / canvasBox.width;
      const scaleY = node.height / canvasBox.height;
      const left = Math.max(0, Math.floor((frameBox.left - canvasBox.left) * scaleX));
      const top = Math.max(0, Math.floor((frameBox.top - canvasBox.top) * scaleY));
      const right = Math.min(node.width, Math.ceil((frameBox.right - canvasBox.left) * scaleX));
      const bottom = Math.min(node.height, Math.ceil((frameBox.bottom - canvasBox.top) * scaleY));
      if (right <= left || bottom <= top) return 0;
      const pixels = context.getImageData(left, top, right - left, bottom - top).data;
      let ink = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index] < 245 || pixels[index + 1] < 245 || pixels[index + 2] < 245) ink += 1;
      }
      return ink;
    });
  expect(await visibleInk()).toBeGreaterThan(100);
  await page.screenshot({
    path: testInfo.outputPath('pdf-fullscreen-desktop.png'),
    animations: 'disabled',
  });

  await expect(panel.getByRole('button', { name: 'Expand file preview' })).toHaveCount(0);
  await expect.poll(() => canvas.evaluate((node) => node.clientWidth)).toBeGreaterThan(700);
  await page.setViewportSize({ width: 1000, height: 900 });
  await expect.poll(() => reader.evaluate((node) => node.scrollTop)).toBeLessThan(2);
  expect(await visibleInk()).toBeGreaterThan(100);
  expect(errors).toEqual([]);
});

test('invalid workbook can still download its original bytes', async ({ page }) => {
  await fixture(page);
  await page.addInitScript(() => localStorage.setItem('socrates-cookie-consent', 'essential'));
  const file = { id: 'xlsx-1', name: 'budget.xlsx', mimeType: XLSX_MIME, kind: 'document', size: 25 };
  const invalid = Buffer.from('a broken workbook fixture');
  await page.route('**/api/v2/studio/resolve/xlsx-1', (route) =>
    route.fulfill({ json: { kind: 'file', file } }));
  await page.route('**/api/v2/files/xlsx-1/raw', (route) =>
    route.fulfill({ contentType: XLSX_MIME, body: invalid }));
  await page.goto('/library/studio/xlsx-1');
  const studio = page.locator('[data-studio-kind=office]');
  await expect(studio.getByText('This workbook could not be parsed. Download the original file instead.')).toBeVisible();
  const download = page.waitForEvent('download');
  await studio.getByRole('button', { name: 'XLSX', exact: true }).click();
  const result = await download;
  expect(result.suggestedFilename()).toBe('budget.xlsx');
  expect(readFileSync(await result.path())).toEqual(invalid);
});

for (const choice of ['save', 'discard', 'clean', 'failure'] as const) {
  test(`Ask Socrates uses persisted document after ${choice}`, async ({ page }) => {
    await fixture(page);
    await page.addInitScript(() => localStorage.setItem('socrates-cookie-consent', 'essential'));
    const file = { id: 'xlsx-1', name: 'budget.xlsx', mimeType: XLSX_MIME, kind: 'document', size: 100 };
    let stored = Buffer.from(xlsxBytes());
    let writes = 0;
    let failSave = choice === 'save';
    const sequence: string[] = [];
    let releaseRead: () => void = () => {};
    const readGate = new Promise<void>((resolve) => { releaseRead = resolve; });
    await page.route('**/api/v2/studio/resolve/xlsx-1', (route) =>
      route.fulfill({ json: { kind: 'file', file } }));
    await page.route('**/api/v2/files/xlsx-1/raw', (route) =>
      route.fulfill({ contentType: XLSX_MIME, body: stored }));
    await page.route('**/api/v2/files/xlsx-1/content', async (route) => {
      const request = route.request();
      if (request.method() === 'GET') {
        const xml = strFromU8(unzipSync(stored)['xl/worksheets/sheet1.xml']);
        const text = xml.includes('First edit') ? 'First edit' : 'Alpha';
        sequence.push('GET:' + text);
        if (choice === 'failure') return route.fulfill({ status: 422, json: { error: 'Cannot read document' } });
        // Allow the user to start typing before the context arrives.
        if (choice === 'clean') await readGate;
        return route.fulfill({ json: { ok: true, text } });
      }
      if (failSave) {
        failSave = false;
        return route.fulfill({ status: 500, json: { error: 'Save failed' } });
      }
      const body = request.postDataBuffer();
      if (!body) return route.fulfill({ status: 400, json: { error: 'Missing body' } });
      const parts = await new Response(new Uint8Array(body), {
        headers: { 'content-type': request.headers()['content-type'] },
      }).formData();
      const snapshot = parts.get('file');
      if (!(snapshot instanceof Blob)) return route.fulfill({ status: 400, json: { error: 'Missing file' } });
      stored = Buffer.from(await snapshot.arrayBuffer());
      writes += 1;
      sequence.push('PUT');
      return route.fulfill({ json: { ...file, size: stored.byteLength } });
    });

    if (choice === 'discard') await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/library/studio/xlsx-1');
    const studio = page.locator('[data-studio-kind=office]');
    const save = studio.locator('header').getByRole('button', { name: 'Save', exact: true });
    await expect(save).toBeDisabled();
    const ask = studio.getByRole('button', { name: 'Continue in chat' });
    const edited = choice === 'save' || choice === 'discard';
    if (edited) {
      await page.getByRole('gridcell', { name: 'Alpha' }).dblclick();
      const entry = page.getByRole('textbox', { name: 'Cell value' });
      await entry.fill('First edit');
      await entry.press('Enter');
      await expect(page.getByRole('gridcell', { name: 'First edit' })).toBeVisible();
      await expect(save).toBeEnabled();
    }
    await ask.click();
    if (edited) {
      const dialog = page.getByRole('dialog', { name: 'Unsaved changes' });
      await expect(dialog).toBeVisible();
      await page.getByRole('button', { name: 'Keep editing' }).click();
      await expect(dialog).toBeHidden();
      expect(sequence).toEqual([]);
      await ask.click();
      if (choice === 'save') {
        await page.getByRole('button', { name: 'Save and leave' }).click();
        await expect(dialog).toContainText('Save failed');
        expect(sequence).toEqual([]);
        await page.getByRole('button', { name: 'Save and leave' }).click();
        await expect.poll(() => writes).toBe(1);
      } else {
        await page.getByRole('button', { name: 'Leave without saving' }).click();
      }
    }
    const composer = page.getByRole('textbox', { name: 'Ask anything' });
    await expect(composer).toBeVisible({ timeout: 10000 });
    if (choice === 'failure') {
      await expect(page.getByText('Could not read the document. Return to the editor and try again.')).toBeVisible();
      await expect(composer).toHaveValue('');
    } else {
      if (choice === 'clean') {
        await composer.fill('My question');
        releaseRead();
      }
      await expect(composer).toHaveValue(choice === 'save' ? /First edit/ : /Alpha/);
      if (choice === 'clean') await expect(composer).toHaveValue(/^My question/);
    }
    expect(sequence).toEqual(choice === 'save' ? ['PUT', 'GET:First edit'] : ['GET:Alpha']);
  });
}
