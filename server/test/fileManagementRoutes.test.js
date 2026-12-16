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
