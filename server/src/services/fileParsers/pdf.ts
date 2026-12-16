/**
 * Extract uploaded PDFs in the file-parser worker, using the same MuPDF
 * engine as the OCR renderer. Its bundled CMaps also cover CJK documents
 * without a ToUnicode table. Never rasterize a page just to read its text.
 */
import fs from 'node:fs/promises';
import type { Document, Page, StructuredText } from 'mupdf';
import { parseError } from './text.js';

const PDF_MAX_PAGES = 300;
const PDF_PARSE_TIMEOUT_MS = 60_000;
const MIN_CHARS_ON_IMAGE_PAGE = 20;

export function formatPdfPages(pages: string[]): string {
  return pages
    .map((body, i) => `[Page ${i + 1}]\n${body || '(no extractable text on this page)'}`)
    .join('\n\n');
}

// Only sparse, non-empty pages need an image check: a page number on a
// scan should not block OCR, but a short equation is valid embedded text.
function hasImage(page: Page): boolean {
  const blocks = page.toStructuredText('preserve-images');
  try {
    let found = false;
    blocks.walk({
      onImageBlock(_box, _matrix, image) {
        found = true;
        image.destroy();
      },
    });
    return found;
  } finally {
    blocks.destroy();
  }
}

/* Plain-text extraction turns a raised 2 into a full-size digit: I²R
   becomes I2R. Only mark smaller, vertically offset runs within the same
   horizontal line. Do not guess at fractions or reconstruct equations. */
function markScripts(text: StructuredText, plain: string): string {
  // The JS character walker only emits BMP code points. Use MuPDF's UTF-8
  // text directly when the sheet includes supplementary characters.
  const inspectScripts = /[A-Za-z0-9=]/.test(plain) && !/[\u{10000}-\u{10FFFF}]/u.test(plain);
  if (!inspectScripts) return plain;

  let horizontal = false;
  let baseY = 0;
  let baseSize = 0;
  let script = '';
  let marked = false;
  let body = '';

  text.walk({
    beginLine(_box, mode, direction) {
      horizontal = mode === 0 && Math.abs(direction[1]) < 0.01;
      baseSize = 0;
    },
    onChar(c, origin, font, size) {
      font.destroy();
      const shift = baseY - origin[1];
      const raisedOrLowered =
        horizontal && size < baseSize * 0.9 && Math.abs(shift) >= baseSize * 0.15 && c.trim();
      const next = raisedOrLowered ? (shift > 0 ? '^' : '_') : '';
      if (next !== script) {
        if (script) body += '}';
        if (next) body += next + '{';
        marked = true;
        script = next;
      }
      if (!next && c.trim()) {
        baseY = origin[1];
        baseSize = size;
      }
      body += c;
    },
    endLine() {
      if (script) body += '}';
      script = '';
      body += '\n';
    },
    endTextBlock() {
      body += '\n';
    },
  });
  return marked ? body.trim() : plain;
}

export async function extract(filepath: string) {
  const data = await fs.readFile(filepath);
  const mupdf = await import('mupdf');
  let doc: Document | undefined;
  try {
    doc = mupdf.Document.openDocument(data, 'application/pdf');
    if (doc.needsPassword()) {
      throw parseError('ENCRYPTED', 'pdf_encrypted: this PDF is password-protected.');
    }
    const pageCount = doc.countPages();
    if (!doc.isPDF() || !pageCount) throw parseError('PARSE_FAILED', 'pdf_parse_failed: no pages');

    const pages: string[] = [];
    const pagesMissingText: number[] = [];
    const deadline = Date.now() + PDF_PARSE_TIMEOUT_MS;
    // The worker has its own hard timeout. Keep an upper bound between
    // pages for the inline fallback too, and never schedule OCR past the cap.
    for (let i = 0; i < Math.min(pageCount, PDF_MAX_PAGES); i++) {
      if (Date.now() >= deadline) throw parseError('PARSE_TIMEOUT', 'pdf_timeout');
      const page = doc.loadPage(i);
      try {
        const text = page.toStructuredText('');
        let plain: string;
        try {
          plain = text.asText().trim();
          pages.push(markScripts(text, plain));
        } finally {
          text.destroy();
        }
        const sparse = plain.replace(/\s+/g, '').length < MIN_CHARS_ON_IMAGE_PAGE;
        if (!plain || (sparse && hasImage(page))) pagesMissingText.push(i + 1);
      } finally {
        page.destroy();
      }
    }

    const meta: Record<string, unknown> = { pageCount };
    const title = doc.getMetaData(mupdf.Document.META_INFO_TITLE)?.trim();
    if (title) meta.title = title;
    const truncated = pages.length < pageCount;
    if (truncated) {
      meta.pagesParsed = pages.length;
      meta.omittedPages = pageCount - pages.length;
      meta.omitted = `pages ${pages.length + 1}–${pageCount}`;
    }
    if (!pages.some(Boolean)) {
      meta.scanned = true;
      meta.textLayer = 'none';
    } else if (pagesMissingText.length) {
      meta.pagesWithoutText =
        pagesMissingText.length > 20
          ? `${pagesMissingText.slice(0, 20).join(',')},… (${pagesMissingText.length} pages)`
          : pagesMissingText.join(',');
    }
    return { text: formatPdfPages(pages), truncated, meta, pages, pagesMissingText };
  } catch (err) {
    if (err instanceof Error && 'code' in err) throw err;
    throw parseError('PARSE_FAILED', 'pdf_parse_failed: ' + String(err));
  } finally {
    doc?.destroy();
  }
}
