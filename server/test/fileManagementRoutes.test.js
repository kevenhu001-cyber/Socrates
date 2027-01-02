// @ts-check
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Routes capture their disk locations at import time; keep every test byte in
// this run's own directory and remove it regardless of test outcome.
const scratch = await mkdtemp(path.join(os.tmpdir(), 'socrates-file-routes-'));
process.env.UPLOAD_DIR = path.join(scratch, 'uploads');
process.env.NODE_ENV = 'test';
const { appRouteFixture } = await import('./_appRouteFixture.js');
const f = appRouteFixture();
const endpoint = '/api/files';

async function multipart(pathname, as, content, filename, type = 'text/plain', method = 'POST') {
  const form = new FormData();
  if (content !== null) form.append('file', new Blob([content], { type }), filename);
  return fetch(`${f.url}${pathname}`, {
    method,
    headers: { Cookie: `sid=${as.sid}; csrf=${as.csrf}`, 'X-CSRF-Token': as.csrf },
    body: form,
  }).then(async (r) => ({
    status: r.status,
    headers: r.headers,
    body: await r.json().catch(() => null),
  }));
}

after(async () => {
  await rm(scratch, { recursive: true, force: true });
});

test('file routes require authentication and isolate lists and metadata by owner', async () => {
  assert.equal((await f.request(endpoint, { as: null })).status, 401);
  const uploaded = await multipart(endpoint, f.owner, 'owned notes\r\nsecond line', 'notes.txt');
  assert.equal(uploaded.status, 201);
  assert.equal(uploaded.body.name, 'notes.txt');
  assert.equal(uploaded.body.kind, 'text');
  assert.match(uploaded.body.sha256, /^[a-f0-9]{64}$/);
  const uploadDir = await stat(process.env.UPLOAD_DIR);
  assert.equal(uploadDir.mode & 0o777, 0o700);
  const [storedName] = await readdir(process.env.UPLOAD_DIR);
  assert.ok(storedName);
  const storedFile = await stat(path.join(process.env.UPLOAD_DIR, storedName));
  assert.equal(storedFile.mode & 0o777, 0o600);
  const id = uploaded.body.id;
  assert.equal((await f.request(`${endpoint}/${id}`, { as: null })).status, 401);
  assert.equal((await f.request(`${endpoint}/${id}`, { as: f.other })).status, 404);
  const metadata = await f.request(`${endpoint}/${id}`);
  assert.equal(metadata.body.id, id);
  assert.equal(metadata.body.userId, f.owner.id);
  assert.equal((await f.request(`${endpoint}/${id}/content`, { as: f.other })).status, 404);
  const preview = await f.request(`${endpoint}/${id}/content`);
  assert.equal(preview.body.text, 'owned notes\nsecond line');
  assert.equal(
    (await f.request(endpoint, { as: f.other })).body.files.some((x) => x.id === id),
    false,
  );
  assert.equal((await f.request(`${endpoint}/${id}/raw`, { as: f.other })).status, 404);
  assert.equal((await f.request(`${endpoint}/${id}/raw`)).status, 200);
  assert.equal((await f.request(`${endpoint}/${id}`, { method: 'DELETE' })).status, 204);
});

test('read_attachment sees saved content under the same file ID', async () => {
  const { readAttachmentForUser } = await import('../src/services/embeddings/attachmentReader.js');
  const uploaded = await multipart(endpoint, f.owner, 'version one', 'notes.txt');
  const fileId = uploaded.body.id;
  const read = () => readAttachmentForUser({ fileId, userId: f.owner.id });
  assert.equal((await read()).text, 'version one');
  const saved = await multipart(
    `${endpoint}/${fileId}/content`,
    f.owner,
    'version two',
    'notes.txt',
    'text/plain',
    'PUT',
  );
  assert.equal(saved.status, 200);
  assert.equal((await read()).text, 'version two');
});

test('generic mobile PDF uploads need a matching signature and reach in-file search', async () => {
  const mime = 'application/octet-stream';
  assert.equal((await multipart(endpoint, f.owner, 'not a PDF', 'notes.pdf', mime)).status, 400);
  const mupdf = await import('mupdf');
  const { readAttachmentForUser } = await import('../src/services/embeddings/attachmentReader.js');
  const doc = new mupdf.PDFDocument();
  try {
    const font = doc.addCJKFont(new mupdf.Font('zh-Hans'), 'zh-Hans');
    const resources = doc.addObject({ Font: { C: font } });
    const text = Buffer.from('恒功率下电动机转速随转矩增大而降低', 'utf16le').swap16().toString('hex');
    const content = `BT /C 15 Tf 32 760 Td <${text}> Tj ET`;
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, resources, content));
    const bytes = doc.saveToBuffer('compress').asUint8Array();
    const uploaded = await multipart(endpoint, f.owner, bytes, '电力.PDF', mime);
    assert.equal(uploaded.status, 201);
    assert.equal(uploaded.body.kind, 'pdf');
    assert.equal(uploaded.body.mimeType, 'application/pdf');
    const fileId = uploaded.body.id;
    assert.equal((await f.request(`${endpoint}/${fileId}/content`)).status, 200);
    const match = await readAttachmentForUser({ fileId, userId: f.owner.id, question: '电动机转速' });
    assert.match(match.text, /\[Page 1\]\n恒功率下电动机转速/);
  } finally {
    doc.destroy();
  }
});

test('owned file listing uses cursor pagination and rename/delete affect only owned files', async () => {
  const first = await multipart(endpoint, f.owner, 'first', 'first.txt');
  const second = await multipart(endpoint, f.owner, 'second', 'second.txt');
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  const listed = await f.request(`${endpoint}?limit=1`);
  assert.equal(listed.body.files.length, 1);
  assert.ok(listed.body.nextCursor);
  const next = await f.request(`${endpoint}?limit=1&cursor=${listed.body.nextCursor}`);
  assert.equal(next.body.files.length, 1);
  assert.notEqual(next.body.files[0].id, listed.body.files[0].id);
  assert.ok(next.body.nextCursor === null || typeof next.body.nextCursor === 'string');
  assert.equal(
    (
      await f.request(`${endpoint}/${first.body.id}`, {
        method: 'PATCH',
        as: f.other,
        body: { name: 'stolen.txt' },
      })
    ).status,
    404,
  );
  const renamed = await f.request(`${endpoint}/${first.body.id}`, {
    method: 'PATCH',
    body: { name: '../renamed.txt' },
  });
  assert.equal(renamed.body.name, 'renamed.txt');
  const normalized = await f.request(`${endpoint}/${first.body.id}`, {
    method: 'PATCH',
    body: { name: 'bad/name.txt' },
  });
  assert.equal(normalized.status, 200);
  assert.equal(normalized.body.name, 'name.txt');
  assert.equal(
    (await f.request(`${endpoint}/${second.body.id}`, { method: 'DELETE', as: f.other })).status,
    404,
  );
  assert.equal(
    (await f.request(`${endpoint}/${second.body.id}`, { method: 'DELETE' })).status,
    204,
  );
  assert.equal((await f.request(`${endpoint}/${second.body.id}`)).status, 404);
});

test('uploads reject absent or active-content files and accept safe text; extraction is auth protected and cleans parse failures', async () => {
  assert.equal((await multipart(endpoint, f.owner, null, '')).status, 400);
  assert.equal(
    (await multipart(endpoint, f.owner, '<svg onload=alert(1)>', 'bad.svg', 'image/svg+xml'))
      .status,
    400,
  );
  assert.equal(
    (await multipart(endpoint, f.owner, '<html>active</html>', 'bad.png', 'image/png')).status,
    400,
  );
  assert.equal((await f.request(`${endpoint}/extract`, { as: null, method: 'POST' })).status, 401);
  const unsupported = await multipart(
    `${endpoint}/extract`,
    f.owner,
    'hello',
    'x.txt',
    'text/plain',
  );
  assert.equal(unsupported.status, 400);
  // A deliberately malformed document exercises the real parser error path,
  // without external services/models or a mocked router.
  const brokenDoc = await multipart(
    `${endpoint}/extract`,
    f.owner,
    'not a zip document',
    'broken.docx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  assert.equal(brokenDoc.status, 200);
  assert.equal(brokenDoc.body.ok, false);
  assert.equal(brokenDoc.body.kind, 'docx');
  assert.ok(brokenDoc.body.errorCode);

  // JPEG magic bytes (FF D8 FF E0) uploaded under image/png or octet-stream
  const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const jpegWithPngMime = await multipart(endpoint, f.owner, jpegBytes, 'photo.png', 'image/png');
  assert.equal(jpegWithPngMime.status, 201);
  assert.equal(jpegWithPngMime.body.kind, 'image');

  // Octet-stream with image extension
  const octetImg = await multipart(
    endpoint,
    f.owner,
    jpegBytes,
    'photo.jpg',
    'application/octet-stream',
  );
  assert.equal(octetImg.status, 201);
  assert.equal(octetImg.body.kind, 'image');
});

test('an explicit late scanned PDF page is read without repeating unrelated OCR', async (t) => {
  const mupdf = await import('mupdf');
  const { apiKeys } = await import('../src/db/schema/index.js');
  const { encrypt, encryptionKey } = await import('../src/lib/crypto.js');
  const { invalidateApiKeyCache } = await import('../src/services/core/apiKey.js');
  const { readAttachmentForUser } = await import('../src/services/embeddings/attachmentReader.js');
  const doc = new mupdf.PDFDocument();
  let bytes;
  let expectedImage;
  let lateImage;
  try {
    for (let i = 1; i <= 22; i++) {
      const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, 350, 350], false);
      pixmap.clear(i === 22 ? 80 : 220);
      const image = new mupdf.Image(pixmap);
      const resources = doc.addObject({ XObject: { Scan: doc.addImage(image) } });
      doc.insertPage(-1, doc.addPage([0, 0, 350, 350], 0, resources, 'q 350 0 0 350 0 0 cm /Scan Do Q'));
      image.destroy();
      pixmap.destroy();
    }
    bytes = doc.saveToBuffer('compress').asUint8Array();
    const saved = mupdf.Document.openDocument(bytes, 'application/pdf');
    try {
      const page = saved.loadPage(21);
      const pixmap = page.toPixmap(mupdf.Matrix.scale(2, 2), mupdf.ColorSpace.DeviceRGB, false);
      expectedImage = 'data:image/png;base64,' + Buffer.from(pixmap.asPNG()).toString('base64');
      pixmap.destroy();
      page.destroy();
    } finally {
      saved.destroy();
    }
  } finally {
    doc.destroy();
  }
  const uploaded = await multipart(endpoint, f.owner, bytes, 'scanned.pdf', 'application/pdf');
  assert.equal(uploaded.status, 201);
  await f.db.insert(apiKeys).values({
    userId: f.owner.id,
    label: 'ocr-fixture',
    url: 'https://api.openai.com/v1',
    model: 'stub-vision',
    isMultimodal: true,
    isActive: true,
    keyCiphertext: encrypt('synthetic-key', encryptionKey()),
  });
  invalidateApiKeyCache(f.owner.id);
  const images = [];
  let noText = false;
  const fetchBefore = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (typeof url === 'string' && url.startsWith(f.url + '/')) return fetchBefore(url, opts);
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    const parts = JSON.parse(opts.body).messages[0].content;
    const image = parts.find((part) => part.type === 'image_url').image_url.url;
    images.push(image);
    return Response.json({ choices: [{ message: {
      content: noText ? '' : image === expectedImage ? 'Target page: resistance = 47 ohms.' :
        image === lateImage ? 'LATE SCAN 302 unique proof' : 'Earlier scanned page.',
    } }] });
  });
  const read = (opts = {}) => readAttachmentForUser({
    fileId: uploaded.body.id, userId: f.owner.id, ...opts,
  });
  // A generic read has already consumed the existing twenty-page OCR cap.
  await read();
  assert.equal(images.length, 20);
  assert.ok(!images.includes(expectedImage));
  const warmOcr = await read({ question: 'Read page 1' });
  assert.equal(warmOcr.text, '[Page 1]\nEarlier scanned page.');
  assert.equal(warmOcr.offset, 0);
  assert.equal(warmOcr.meta.textLayer, 'ocr');
  assert.equal(warmOcr.meta.pagesWithoutText, undefined);
  assert.match(warmOcr.note, /OCR/);
  assert.equal(images.length, 20);
  const target = await read({ question: '请读第二十二页' });
  assert.equal(target.readable, true);
  assert.equal(target.pdfPage, 22);
  assert.equal(target.verifiedPdfRevision, undefined);
  assert.match(target.text, /Target page: resistance = 47 ohms/);
  assert.doesNotMatch(target.text, /Earlier scanned page/);
  assert.equal(images.length, 21);
  assert.equal(images[20], expectedImage);
  for (const question of ['Read page 22', '请读第２２页']) {
    const equivalent = await read({ question });
    assert.equal(equivalent.pdfPage, 22);
    assert.equal(equivalent.text, target.text);
    assert.equal(images.length, 21);
  }
  const again = await read({ targetPdfPage: 22, limit: 18 });
  assert.equal(again.pdfPage, 22);
  assert.equal(images.length, 21);
  const rest = await read({ targetPdfPage: 22, offset: again.offset + again.returnedChars });
  assert.match(again.text + rest.text, /Target page: resistance = 47 ohms/);
  assert.equal(images.length, 21);
  // A physical page beyond the real document cannot be read. Its failure
  // must reach the model and live UI without a successful read receipt.
  const { executeReadAttachment } = await import('../src/routes/chat/pipeline/executors/readAttachment.js');
  const events = [];
  const unreadable = await executeReadAttachment(
    { fileId: uploaded.body.id, question: '请读第二十三页' },
    { id: 'read-missing', name: 'read_attachment' },
    { req: { userId: f.owner.id, body: { messages: [] } }, emitter: { event: (name, data) => events.push({ name, data }) } },
  );
  const event = events.find(({name}) => name === 'tool_result')?.data;
  assert.match(unreadable.result.output, /PDF has 22 pages; page 23 does not exist/);
  assert.equal(images.length, 21);
  assert.equal(unreadable.result.status, 'failed');
  assert.equal(event.status, 'failed');
  assert.equal(event.ok, false);
  assert.equal(event.errorCode, 'pdf_page_out_of_range');
  assert.equal(event.returnedChars, 0);
  assert.equal(event.retryable, false);
  assert.equal(event.output, '');
  const { formatToolResultContent } = await import('../src/routes/chat/pipeline/toolResultMessage.js');
  const feedback = formatToolResultContent('read_attachment', unreadable.result);
  assert.match(feedback, /\[status: failed\]/);
  assert.match(feedback, /\[retryable: no\]/);
  assert.match(feedback, /PDF has 22 pages; page 23 does not exist/);
  assert.doesNotMatch(feedback, /Ask for a searchable PDF|image of the page/);
  assert.match(feedback, /Confirm the page number/);
  assert.doesNotMatch(feedback, /Target page: resistance/);
  const successful = await executeReadAttachment(
    { fileId: uploaded.body.id, question: 'Read page 22' },
    { id: 'read-present', name: 'read_attachment' },
    { req: { userId: f.owner.id, body: { messages: [] } }, emitter: { event: (name, data) => events.push({ name, data }) } },
  );
  assert.equal(successful.result.status, 'completed');
  assert.match(formatToolResultContent('read_attachment', successful.result), /47 ohms/);
  assert.equal(images.length, 21);
  // An existing raster page with no successful OCR is unavailable too.
  noText = true;
  const blankScan = await executeReadAttachment(
    { fileId: uploaded.body.id, question: 'Read page 21' },
    { id: 'read-untranscribed', name: 'read_attachment' },
    { req: { userId: f.owner.id, body: { messages: [] } }, emitter: { event: (name, data) => events.push({ name, data }) } },
  );
  assert.equal(blankScan.result.status, 'failed');
  assert.equal(blankScan.result.errorCode, 'pdf_text_unavailable');
  assert.match(formatToolResultContent('read_attachment', blankScan.result), /Ask for a searchable PDF/);
  assert.equal(images.length, 22);
  // Direct reads of late physical pages must not broaden the regular parse.
  const longPdf = new mupdf.PDFDocument();
  let longBytes;
  try {
    const font = new mupdf.Font('Helvetica');
    const resources = longPdf.addObject({Font: {F1: longPdf.addSimpleFont(font)}});
    font.destroy();
    for (let i = 1; i <= 301; i++)
      longPdf.insertPage(-1, longPdf.addPage([0, 0, 350, 350], 0, resources,
        'BT /F1 12 Tf 25 250 Td (' + (i === 301 ? 'LATE NATIVE 301 unique proof' : 'Earlier page ' + i) + ') Tj ET'));
    const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, 350, 350], false);
    pixmap.clear(117);
    const image = new mupdf.Image(pixmap);
    const scanResources = longPdf.addObject({ XObject: { Scan: longPdf.addImage(image) } });
    longPdf.insertPage(-1, longPdf.addPage([0, 0, 350, 350], 0, scanResources, 'q 350 0 0 350 0 0 cm /Scan Do Q'));
    image.destroy();
    pixmap.destroy();
    longBytes = longPdf.saveToBuffer('compress').asUint8Array();
    const saved = mupdf.Document.openDocument(longBytes, 'application/pdf');
    try {
      const page = saved.loadPage(301);
      const raster = page.toPixmap(mupdf.Matrix.scale(2, 2), mupdf.ColorSpace.DeviceRGB, false);
      lateImage = 'data:image/png;base64,' + Buffer.from(raster.asPNG()).toString('base64');
      page.destroy();
      raster.destroy();
    } finally { saved.destroy(); }
  } finally { longPdf.destroy(); }
  const longUpload = await multipart(endpoint, f.owner, longBytes, 'long.pdf', 'application/pdf');
  assert.equal(longUpload.status, 201);
  const lateRead = (opts = {}) => readAttachmentForUser({
    fileId: longUpload.body.id, userId: f.owner.id, ...opts,
  });
  // Cold explicit reads below the ordinary parser cap must use the same
  // page-local offsets as a read served from a warmed whole-file cache.
  const middleQuestion = 'Read page 150';
  const middlePointer = '[Attached file: "long.pdf" (application/pdf) — fileId: ' + longUpload.body.id +
    '. Call read_attachment with this fileId to read its contents.]';
  const middleMessages = [{role: 'user', content: middleQuestion + '\n' + middlePointer,
    attachments: [{fileId: longUpload.body.id}]}];
  const { resolveAttachedText, addAttachedText } = await import('../src/routes/chat/prepare/attachments.js');
  const middleContext = await resolveAttachedText(middleMessages, f.owner.id);
  assert.equal(middleContext.sources[0].extracted.text, '[Page 150]\nEarlier page 150');
  assert.equal(middleContext.sources[0].extracted.meta.pageCount, 302);
  const middleSources = [];
  const middlePrompt = addAttachedText(middleMessages, middleContext, 1200, {owner: f.owner.id, sources: middleSources});
  assert.match(middlePrompt[0].content, /chars 11–27 of 27/);
  assert.deepEqual(middleSources.map((source) => source.page), [150]);
  assert.equal((await f.request(endpoint + '/citation/pdf-bytes', {headers: {'X-Pdf-Reference': middleSources[0].reference, 'X-Pdf-Page': '150', Range: 'bytes=0-31'}})).status, 206);
  const middleFirst = await lateRead({question: middleQuestion, limit: 14});
  assert.equal(middleFirst.offset, 0);
  assert.equal(middleFirst.totalChars, middleContext.sources[0].extracted.text.length);
  assert.equal(middleFirst.hasMore, true);
  const broad = await lateRead();
  assert.equal(broad.meta.pagesParsed, 300);
  const middleRest = await lateRead({question: middleQuestion, offset: middleFirst.offset + middleFirst.returnedChars});
  assert.equal(middleFirst.text + middleRest.text, middleContext.sources[0].extracted.text);
  const warmPage = await lateRead({question: 'Read page 151'});
  assert.equal(warmPage.offset, 0);
  assert.equal(warmPage.text, '[Page 151]\nEarlier page 151');
  assert.equal(warmPage.totalChars, warmPage.text.length);
  assert.equal(warmPage.meta.requestedPage, 151);
  assert.equal(warmPage.truncated, false);
  assert.equal(warmPage.meta.omittedPages, undefined);
  assert.equal(images.length, 22);
  const question = 'Read page 301';
  const pointer = '[Attached file: "long.pdf" (application/pdf) — fileId: ' + longUpload.body.id +
    '. Call read_attachment with this fileId to read its contents.]';
  const messages = [{role: 'user', content: question + '\n' + pointer, attachments: [{fileId: longUpload.body.id}]}];
  const context = await resolveAttachedText(messages, f.owner.id);
  const sources = [];
  const prompt = addAttachedText(messages, context, 1200, {owner: f.owner.id, sources});
  assert.match(prompt[0].content, /LATE NATIVE 301 unique proof/);
  assert.doesNotMatch(prompt[0].content, /Earlier page|Call read_attachment/);
  assert.deepEqual(sources.map((source) => source.page), [301]);
  const { normalizeTurnSource } = await import('@socrates/core/turnEvidence');
  assert.equal(normalizeTurnSource(sources[0]).page, 301);
  const headers = {'X-Pdf-Reference': sources[0].reference, 'X-Pdf-Page': '301', Range: 'bytes=0-31'};
  assert.equal((await f.request(endpoint + '/citation/pdf-bytes', {headers})).status, 206);
  assert.equal((await f.request(endpoint + '/citation/pdf-bytes', {headers, as: f.other})).status, 404);
  assert.equal((await f.request(endpoint + '/citation/pdf-bytes', {headers: {...headers, 'X-Pdf-Page': '302'}})).status, 404);
  // Page 301 is also citable when first discovered during a tool call.
  const { createTurnEventController } = await import('../src/services/turnEvents.js');
  const evidence = [];
  const publicRuntime = createTurnEventController((event) => evidence.push(event));
  const tool = await executeReadAttachment({fileId: longUpload.body.id, question},
    {id: 'late-native-page', name: 'read_attachment'},
    {req: {userId: f.owner.id, body: {messages: []}}, emitter: {event: () => {}}, publicRuntime});
  assert.match(tool.result.output, /Verified PDF page 301: pdf-source-1/);
  const toolSource = evidence.find((event) => event.type === 'source.upsert').source;
  assert.equal(toolSource.page, 301);
  assert.equal((await f.request(endpoint + '/citation/pdf-bytes', {headers: {...headers, 'X-Pdf-Reference': toolSource.reference}})).status, 206);
  const first = await lateRead({question, limit: 15});
  assert.equal(first.readable, true);
  assert.equal(first.pdfPage, 301);
  const second = await lateRead({question: 'Read page 301', offset: first.offset + first.returnedChars});
  assert.equal(first.text + second.text, '[Page 301]\nLATE NATIVE 301 unique proof');
  assert.equal(second.hasMore, false);
  const regular = await lateRead();
  assert.equal(regular.meta.pagesParsed, 300);
  assert.equal(regular.truncated, true);
  assert.doesNotMatch(regular.text, /LATE NATIVE/);
  assert.equal(images.length, 22);
  noText = false;
  const lateOcr = await lateRead({question: 'Read page 302'});
  assert.equal(lateOcr.pdfPage, 302);
  assert.equal(lateOcr.verifiedPdfRevision, undefined);
  assert.equal(lateOcr.text, '[Page 302]\nLATE SCAN 302 unique proof');
  assert.equal(images.length, 23);
  assert.equal(images[22], lateImage);
  await lateRead({question: 'Read page 302'});
  assert.equal(images.length, 23);
  const nonexisting = await lateRead({question: 'Read page 303'});
  assert.equal(nonexisting.pdfReadFailure, 'pdf_page_out_of_range');
  assert.equal(images.length, 23);


});

test('explicit PDF page evidence belongs to the named attachment, not every uploaded file', async () => {
  const mupdf = await import('mupdf');
  const { resolveAttachedText, addAttachedText } = await import('../src/routes/chat/prepare/attachments.js');
  const { executeReadAttachment } = await import('../src/routes/chat/pipeline/executors/readAttachment.js');
  async function upload(name, marker) {
    const doc = new mupdf.PDFDocument();
    try {
      const font = new mupdf.Font('Helvetica');
      const resources = doc.addObject({ Font: { F1: doc.addSimpleFont(font) } });
      font.destroy();
      for (let i = 1; i <= 3; i++) {
        doc.insertPage(-1, doc.addPage([0, 0, 350, 350], 0, resources,
          'BT /F1 12 Tf 25 250 Td (' + marker + ' page ' + i + ') Tj ET'));
      }
      const result = await multipart(endpoint, f.owner, doc.saveToBuffer('compress').asUint8Array(), name, 'application/pdf');
      assert.equal(result.status, 201);
      return result.body;
    } finally { doc.destroy(); }
  }
  const alpha = await upload('Alpha.pdf', 'ALPHA UNIQUE');
  const beta = await upload('Beta.pdf', 'BETA DISTINCT');
  const pointer = (file) => '[Attached file: "' + file.name + '" (application/pdf) — fileId: ' +
    file.id + '. Call read_attachment with this fileId to read its contents.]';
  const turn = (question, attachments = [alpha, beta]) => [{role: 'user',
    content: [question, ...attachments.map(pointer)].join('\n'), attachments: attachments.map((file) => ({fileId: file.id}))}];
  const prepare = async (messages) => {
    const context = await resolveAttachedText(messages, f.owner.id);
    const sources = [];
    return {context, sources, content: addAttachedText(messages, context, 2400, {owner: f.owner.id, sources})[0].content};
  };
  const named = turn('Read page 2 of Alpha.pdf');
  const explicit = await prepare(named);
  assert.match(explicit.content, /ALPHA UNIQUE page 2/);
  assert.doesNotMatch(explicit.content, /BETA DISTINCT|ALPHA UNIQUE page 1/);
  assert.deepEqual(explicit.sources.map((source) => [source.title, source.page]), [['Alpha.pdf', 2]]);
  assert.match(explicit.content, /page-local chars/);
  assert.equal(explicit.context.sources[0].extracted.text, '[Page 2]\nALPHA UNIQUE page 2');
  const ambiguous = await prepare(turn('Read page 2'));
  assert.doesNotMatch(ambiguous.content, /ALPHA UNIQUE|BETA DISTINCT|Verified PDF page/);
  assert.deepEqual(ambiguous.sources, []);
  assert.match(ambiguous.content, /clarify/i);
  const comparison = await prepare(turn('Compare the contents of Alpha.pdf and Beta.pdf'));
  assert.match(comparison.content, /ALPHA UNIQUE/);
  assert.match(comparison.content, /BETA DISTINCT/);
  const both = await prepare(turn('Compare page 2 of Alpha.pdf and Beta.pdf'));
  assert.doesNotMatch(both.content, /ALPHA UNIQUE|BETA DISTINCT/);
  assert.match(both.content, /read_attachment/);
  const single = await prepare(turn('Read page 2', [beta]));
  assert.match(single.content, /BETA DISTINCT page 2/);
  assert.deepEqual(single.sources.map((source) => [source.title, source.page]), [['Beta.pdf', 2]]);
  const events = [];
  const native = await executeReadAttachment({fileId: alpha.id, limit: 100},
    {id: 'named-page',name: 'read_attachment'},
    {req: {userId: f.owner.id, body: {messages: named}}, emitter: {event: (name, data) => events.push({name,data})}});
  assert.match(native.result.output, /ALPHA UNIQUE page 2/);
  assert.doesNotMatch(native.result.output, /ALPHA UNIQUE page 1/);
  assert.equal(events.find(({name}) => name === 'tool_result')?.data.offset, 0);

  // A comparison requests explicit fileId + page calls instead of
  // inheriting a named file's page from an ambiguous turn.
  const comparisonTool = await executeReadAttachment({fileId: beta.id, question: 'page 2', limit: 100},
    {id: 'comparison-page',name: 'read_attachment'},
    {req: {userId: f.owner.id, body: {messages: turn('Compare page 2 of Alpha.pdf and Beta.pdf')}}, emitter: {event: () => {}}});
  assert.match(comparisonTool.result.output, /BETA DISTINCT page 2/);
  assert.doesNotMatch(comparisonTool.result.output, /BETA DISTINCT page 1/);

  // Explicit tool reads can supply evidence that was not in the first prompt.
  const { createTurnEventController } = await import('../src/services/turnEvents.js');
  const { openPdfPageProof } = await import('../src/lib/pdfCitation.js');
  const turnEvents = [];
  const runtime = createTurnEventController((event) => turnEvents.push(event));
  runtime.registerPdfSources(explicit.sources);
  const read = (fileId, question, limit = 100, offset = 0, userId = f.owner.id) =>
    executeReadAttachment({fileId, question, limit, offset},
      {id: 'tool-read', name: 'read_attachment'},
      {req: {userId, body: {messages: []}}, emitter: {event: () => {}},
        publicRuntime: runtime});
  // A page marker alone is not evidence, and neither is a missing page.
  assert.equal((await read(beta.id, 'page 2', 3)).result.status, 'completed');
  await read(beta.id, 'page 4');
  await read(beta.id, 'page 2', 100, 99999);
  await read(beta.id, 'page 2', 100, 0, f.other.id);
  assert.equal(turnEvents.filter((event) => event.type === 'source.upsert').length, 1);

  const next = await read(beta.id, 'page 2');
  assert.equal(next.result.status, 'completed');
  assert.match(next.result.output, /Verified PDF page 2: pdf-source-2/);
  const registered = turnEvents.filter((event) => event.type === 'source.upsert').map((event) => event.source);
  assert.deepEqual(registered.map(({title, page}) => [title, page]), [['Alpha.pdf', 2], ['Beta.pdf', 2]]);
  const source = registered[1];
  assert.deepEqual(openPdfPageProof(source.reference, f.owner.id, '2'),
    {fileId: beta.id, sha256: beta.sha256});
  assert.ok(!next.result.output.includes(source.reference));
  const headers = {'X-Pdf-Reference': source.reference, 'X-Pdf-Page': '2', Range: 'bytes=0-31'};
  assert.equal((await f.request(endpoint + '/citation/pdf-bytes', {headers})).status, 206);
  assert.equal((await f.request(endpoint + '/citation/pdf-bytes', {headers, as: f.other})).status, 404);
  assert.equal((await f.request(endpoint + '/citation/pdf-bytes', {headers: {...headers, 'X-Pdf-Page': '1'}})).status, 404);
  const quote = 'Beta contains distinct content on page two.';
  assert.equal(runtime.citeSources({claims: [{quote, sourceIds: [source.id]}]}, quote).ok, true);
  assert.match((await read(beta.id, 'page 2')).result.output, /Verified PDF page 2: pdf-source-2/);
  assert.match((await read(alpha.id, 'page 2')).result.output, /Verified PDF page 2: pdf-source-1/);
  assert.equal(turnEvents.filter((event) => event.type === 'source.upsert').length, 2);

  // A client-provided pointer name must not override metadata in storage.
  const mismatched = await prepare(turn('Read page 2 of Alpha.pdf', [
    {...beta, name: 'Alpha.pdf'}, {...alpha, name: 'Beta.pdf'},
  ]));
  assert.deepEqual(mismatched.sources.map((source) => [source.title, source.page]), [['Alpha.pdf', 2]]);
  assert.doesNotMatch(mismatched.content, /BETA DISTINCT/);
  const duplicate = await upload('Alpha.pdf', 'DUPLICATE');
  const duplicates = await prepare(turn('Read page 2 of Alpha.pdf', [alpha, duplicate]));
  assert.deepEqual(duplicates.sources, []);
  assert.match(duplicates.content, /clarify/i);
});
