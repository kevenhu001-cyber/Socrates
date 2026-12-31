/**
 * Extract uploaded PDFs in the file-parser worker, using the same MuPDF
 * engine as the OCR renderer. Its bundled CMaps also cover CJK documents
 * without a ToUnicode table. Never rasterize a page just to read its text.
 */
import fs from 'node:fs/promises';
import type { Document, Page, Rect, StructuredText } from 'mupdf';
import { parseError } from './text.js';

export const PDF_MAX_PAGES = 300;
const PDF_PARSE_TIMEOUT_MS = 60_000;
const MIN_CHARS_ON_IMAGE_PAGE = 20;
const MAX_HEADER_FOOTER_CHARS = 240;

export function formatPdfPages(pages: string[], firstPage = 1): string {
  return pages
    .map((body, i) => `[Page ${i + firstPage}]\n${body || '(no extractable text on this page)'}`)
    .join('\n\n');
}

// A scanned page may have an embedded header and footer but no actual body
// text. Do not let those lines suppress OCR of a dominant raster body.
// Inspect only text-light pages; dense text pages do not need image decoding.
function imageNeedsText(page: Page, chars: number): boolean {
  const blocks = page.toStructuredText('preserve-images');
  try {
    const pageBox = page.getBounds();
    const pageArea = (pageBox[2] - pageBox[0]) * (pageBox[3] - pageBox[1]);
    const lines: Rect[] = [];
    const bodies: Rect[] = [];
    let found = false;
    blocks.walk({
      beginLine(box) {
        lines.push(box);
      },
      onImageBlock(box, _matrix, image) {
        found = true;
        const width = Math.max(0, Math.min(box[2], pageBox[2]) - Math.max(box[0], pageBox[0]));
        const height = Math.max(0, Math.min(box[3], pageBox[3]) - Math.max(box[1], pageBox[1]));
        // Exclude stretched backgrounds/tiles and small illustrated figures.
        if (width * height >= pageArea * 0.65 && image.getWidth() >= 300 && image.getHeight() >= 300)
          bodies.push(box);
        image.destroy();
      },
    });
    if (chars < MIN_CHARS_ON_IMAGE_PAGE) return found;
    return bodies.some((box) => !lines.some((line) => {
      const x = (line[0] + line[2]) / 2;
      const y = (line[1] + line[3]) / 2;
      return x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];
    }));
  } finally {
    blocks.destroy();
  }
}

/* Plain-text extraction turns a raised 2 into a full-size digit: I²R
   becomes I2R. Only mark smaller, vertically offset runs within the same
   horizontal line. Do not guess at fractions or reconstruct equations. */
function markScripts(text: StructuredText, plain: string): string {
  // Greek and mathematical alphabet symbols also carry script geometry.
  if (!/[A-Za-z0-9=\p{Script=Greek}\u{1D400}-\u{1D7FF}]/u.test(plain)) return plain;

  // MuPDF's JS walker narrows supplementary code points to 16 bits. Its
  // JSON lines preserve the original UTF-8 characters. Pair each rune with
  // the walker's geometry, and keep native plain text if the streams differ.
  const unicodeLines = /[\u{10000}-\u{10FFFF}]/u.test(plain)
    ? (JSON.parse(text.asJSON()) as { blocks: { lines?: { text: string }[] }[] }).blocks
        .flatMap((block) => block.lines ?? [])
        .map((line) => Array.from(line.text))
    : null;
  let lineIndex = 0;
  let runeIndex = 0;
  let runes: string[] | undefined;
  let aligned = true;
  let horizontal = false;
  let baseY = 0;
  let baseSize = 0;
  let script = '';
  let marked = false;
  let body = '';

  text.walk({
    beginLine(_box, mode, direction) {
      runes = unicodeLines?.[lineIndex++];
      runeIndex = 0;
      horizontal = mode === 0 && Math.abs(direction[1]) < 0.01;
      baseSize = 0;
    },
    onChar(c, origin, font, size) {
      font.destroy();
      if (unicodeLines) {
        const rune = runes?.[runeIndex++];
        if (rune && String.fromCharCode(rune.codePointAt(0)!) === c) c = rune;
        else aligned = false;
      }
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
      if (unicodeLines && runeIndex !== runes?.length) aligned = false;
      if (script) body += '}';
      script = '';
      body += '\n';
    },
    endTextBlock() {
      body += '\n';
    },
  });
  return marked && aligned && (!unicodeLines || lineIndex === unicodeLines.length) ? body.trim() : plain;
}

export async function extract(filepath: string, requestedPage?: number) {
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

    const targeted = requestedPage !== undefined && Number.isSafeInteger(requestedPage) && requestedPage > PDF_MAX_PAGES;
    const firstPage = targeted ? requestedPage : 1;
    const lastPage = targeted ? Math.min(firstPage, pageCount) : Math.min(pageCount, PDF_MAX_PAGES);
    const pages: string[] = [];
    const pagesMissingText: number[] = [];
    const deadline = Date.now() + PDF_PARSE_TIMEOUT_MS;
    // The worker has its own hard timeout. Keep an upper bound between
    // pages for the inline fallback too. A late explicit read loads exactly
    // its physical page, not the intervening pages.
    for (let i = firstPage - 1; i < lastPage; i++) {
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
        const chars = plain.replace(/\s+/g, '').length;
        if (!plain || (chars < MAX_HEADER_FOOTER_CHARS && imageNeedsText(page, chars)))
          pagesMissingText.push(i + 1);
      } finally {
        page.destroy();
      }
    }

    const meta: Record<string, unknown> = { pageCount };
    const title = doc.getMetaData(mupdf.Document.META_INFO_TITLE)?.trim();
    if (title) meta.title = title;
    const truncated = !targeted && pages.length < pageCount;
    if (targeted) meta.requestedPage = firstPage;
    if (truncated) {
      meta.pagesParsed = pages.length;
      meta.omittedPages = pageCount - pages.length;
      meta.omitted = `pages ${pages.length + 1}–${pageCount}`;
    }
    if (pages.length && !pages.some(Boolean)) {
      meta.scanned = true;
      meta.textLayer = 'none';
    } else if (pagesMissingText.length) {
      meta.pagesWithoutText =
        pagesMissingText.length > 20
          ? `${pagesMissingText.slice(0, 20).join(',')},… (${pagesMissingText.length} pages)`
          : pagesMissingText.join(',');
    }
    return { text: formatPdfPages(pages, firstPage), truncated, meta, pages, pagesMissingText,
      ...(targeted && { pdfFirstPage: firstPage }) };
  } catch (err) {
    if (err instanceof Error && 'code' in err) throw err;
    throw parseError('PARSE_FAILED', 'pdf_parse_failed: ' + String(err));
  } finally {
    doc?.destroy();
  }
}
