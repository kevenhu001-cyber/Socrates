import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { applyOcrOutcome, ocrPdfPages } from '../src/services/embeddings/pdfOcr.js';

function pdfResult(overrides = {}) {
  return {
    text: '[Page 1]\nchapter one text\n\n[Page 2]\n(no extractable text on this page)\n\n[Page 3]\n(no extractable text on this page)',
    meta: { pageCount: 3, pagesWithoutText: '2,3' },
    pages: ['chapter one text', '', ''],
    pagesMissingText: [2, 3],
    ...overrides,
  };
}

describe('applyOcrOutcome', () => {
  test('splices OCR text into the right pages and clears scanned markers on full recovery', () => {
    const result = pdfResult({ meta: { pageCount: 3, scanned: true, textLayer: 'none' } });
    const ocr = {
      pageTexts: new Map([
        [2, 'transcribed page two'],
        [3, 'transcribed page three'],
      ]),
      engine: 'deepseek-ai/DeepSeek-OCR',
      failedPages: [],
      skippedPages: [],
    };
    const { stillMissing } = applyOcrOutcome(result, ocr);
    assert.deepEqual(stillMissing, []);
    assert.match(result.text, /\[Page 2\]\ntranscribed page two/);
    assert.match(result.text, /\[Page 3\]\ntranscribed page three/);
    assert.match(result.text, /\[Page 1\]\nchapter one text/);
    assert.equal(result.meta.ocrPages, '2,3');
    assert.equal(result.meta.ocrEngine, 'deepseek-ai/DeepSeek-OCR');
    assert.equal(result.meta.textLayer, 'ocr');
    assert.equal(result.meta.scanned, undefined);
    assert.equal(result.meta.pagesWithoutText, undefined);
  });

  test('partial recovery re-lists only the still-missing pages', () => {
    const result = pdfResult({ meta: { pageCount: 3, scanned: true, textLayer: 'none' } });
    const ocr = {
      pageTexts: new Map([[2, 'page two text']]),
      engine: 'vlm',
      failedPages: [3],
      skippedPages: [],
    };
    const { stillMissing } = applyOcrOutcome(result, ocr);
    assert.deepEqual(stillMissing, [3]);
    assert.deepEqual(result.pagesMissingText, [3]);
    assert.deepEqual(result.pages, ['chapter one text', 'page two text', '']);
    assert.equal(result.meta.pagesWithoutText, '3');
    assert.equal(result.meta.scanned, undefined);
    assert.match(result.text, /\[Page 2\]\npage two text/);
    assert.match(result.text, /\[Page 3\]\n\(no extractable text on this page\)/);
    assert.equal(result.meta.ocrFailedPages, '3');
  });

  test('retains native text distinctly when OCR transcribes a mixed page', () => {
    const result = pdfResult({ pages: ['chapter one text', 'Northern ridge, east trail.', ''] });
    applyOcrOutcome(result, {
      pageTexts: new Map([[2, 'Image label: ridge elevation 300 m.']]),
      engine: 'vlm', failedPages: [3], skippedPages: [],
    });
    assert.match(result.pages[1], /\[Embedded text\]\nNorthern ridge, east trail\.\n\n\[OCR transcription\]\nImage label: ridge elevation 300 m\./);
    assert.deepEqual(result.pagesMissingText, [3]);
    assert.match(result.text, /\[Page 2\]\n\[Embedded text\]/);
  });

  test('empty outcome leaves text and markers untouched, only reports skips', () => {
    const result = pdfResult();
    const before = result.text;
    const { stillMissing } = applyOcrOutcome(result, {
      pageTexts: new Map(),
      engine: 'vlm',
      failedPages: [],
      skippedPages: [2, 3],
    });
    assert.deepEqual(stillMissing, [2, 3]);
    assert.equal(result.text, before);
    assert.equal(result.meta.pagesWithoutText, '2,3');
    assert.equal(result.meta.ocrSkippedPages, '2,3');
  });
});

describe('ocrPdfPages (render + OpenAI-compatible vision call)', () => {
  async function makePdf(pages) {
    const mupdf = await import('mupdf');
    const doc = new mupdf.PDFDocument();
    const resources = doc.addObject({
      Font: {
        F1: { Type: { name: 'Font' }, Subtype: { name: 'Type1' }, BaseFont: { name: 'Helvetica' } },
      },
    });
    for (const label of pages) {
      const contents = `BT /F1 24 Tf 100 700 Td (${label}) Tj ET`;
      const pageObj = doc.addPage(
        [0, 0, 595, 842],
        0,
        resources,
        new mupdf.Buffer(Buffer.from(contents)),
      );
      doc.insertPage(-1, pageObj);
    }
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ocr-fixture-'));
    const file = path.join(dir, 'doc.pdf');
    await fs.writeFile(file, Buffer.from(doc.saveToBuffer('compress').asUint8Array()));
    return file;
  }

  function stubVisionServer(handler) {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => handler(JSON.parse(body || '{}'), res));
    });
    return new Promise((resolve) =>
      server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })),
    );
  }

  test('renders the page, posts image_url, returns transcription', async () => {
    const pdfPath = await makePdf(['HELLO SCAN']);
    let sawImage = false;
    let sawModel = '';
    const { server, port } = await stubVisionServer((body, res) => {
      sawModel = body.model;
      const parts = body.messages?.[0]?.content || [];
      sawImage = parts.some(
        (p) =>
          p.type === 'image_url' &&
          String(p.image_url?.url || '').startsWith('data:image/png;base64,'),
      );
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: 'transcribed: HELLO SCAN' } }] }));
    });
    try {
      const out = await ocrPdfPages({
        pdfPath,
        pages: [1],
        userId: 'u',
        provider: {
          url: `http://127.0.0.1:${port}/v1`,
          model: 'stub-vlm',
          keyPlaintext: 'k',
          isMultimodal: true,
        },
      });
      assert.equal(out.pageTexts.get(1), 'transcribed: HELLO SCAN');
      assert.equal(out.engine, 'stub-vlm');
      assert.equal(sawImage, true, 'request must carry the rendered page as image_url');
      assert.equal(sawModel, 'stub-vlm');
      assert.deepEqual(out.failedPages, []);
    } finally {
      server.close();
    }
  });

  test('provider failure marks the page failed, not fatal', async () => {
    const pdfPath = await makePdf(['X']);
    const { server, port } = await stubVisionServer((_body, res) => {
      res.statusCode = 500;
      res.end('nope');
    });
    try {
      const out = await ocrPdfPages({
        pdfPath,
        pages: [1],
        userId: 'u',
        provider: {
          url: `http://127.0.0.1:${port}/v1`,
          model: 'stub-vlm',
          keyPlaintext: 'k',
          isMultimodal: true,
        },
      });
      assert.equal(out.pageTexts.size, 0);
      assert.deepEqual(out.failedPages, [1]);
    } finally {
      server.close();
    }
  });

  test('non-multimodal or keyless provider short-circuits to null', async () => {
    const pdfPath = await makePdf(['X']);
    assert.equal(
      await ocrPdfPages({
        pdfPath,
        pages: [1],
        userId: 'u',
        provider: { url: 'http://x/v1', model: 'm', keyPlaintext: 'k', isMultimodal: false },
      }),
      null,
    );
    assert.equal(
      await ocrPdfPages({
        pdfPath,
        pages: [1],
        userId: 'u',
        provider: { url: 'http://x/v1', model: 'm', keyPlaintext: null, isMultimodal: true },
      }),
      null,
    );
  });
});
