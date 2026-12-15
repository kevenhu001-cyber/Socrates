import { expect, test, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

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
        '<sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '</Relationships>',
    ),
    'xl/sharedStrings.xml': strToU8(
      '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<si><t>Alpha</t></si><si><t>Beta</t></si></sst>',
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

const FILES = [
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
              kind: 'document',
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

test('library renders docx, xlsx and pptx through the office preview engines', async ({ page }) => {
  const errors = await fixture(page);
  await page.goto('/library');
  await expect(page.getByText('report.docx')).toBeVisible();

  await page.getByText('report.docx').click();
  await expect(page.locator('.docx-body')).toContainText('Office preview works');
  await page.keyboard.press('Escape');

  await page.getByText('budget.xlsx').click();
  await expect(page.locator('.xlsx-table')).toContainText('Alpha');
  await expect(page.locator('.xlsx-table')).toContainText('42');
  await page.keyboard.press('Escape');

  await page.getByText('deck.pptx').click();
  await expect(page.locator('.pptx-slide')).toContainText('Hello slides');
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
