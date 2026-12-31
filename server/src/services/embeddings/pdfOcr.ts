/**
 * pdfOcr — vision-LLM OCR for PDF pages that have no text layer
 * (scanned or image-only pages).
 *
 * Why this exists: the PDF extractor marks such pages as "(no
 * extractable text)" and scanned documents used to be a dead end — the
 * model could only tell the user to re-upload images. Rendering the page
 * and asking a vision model to transcribe it recovers the content where
 * a vision-capable provider is configured.
 *
 * Provider model: the user's OWN active API key. `api_keys.isMultimodal`
 * is the gate — it is the same flag that lets image attachments reach
 * the chat model, so OCR inherits the operator/user's provider choice
 * instead of adding a second credential surface. Model selection order:
 *   1. OCR_VISION_MODEL env (operator override)
 *   2. a per-host default (SiliconFlow hosts get deepseek-ai/DeepSeek-OCR —
 *      free-tier and purpose-built for document OCR; the key's configured
 *      chat model may not be a vision model even when the flag is on)
 *   3. the key's configured model
 *
 * Rendering uses the same self-contained MuPDF engine as text extraction.
 * Pages render at ~144 dpi.
 *
 * Budget: a scan job must not hold a chat turn open forever. At most
 * OCR_PAGE_MAX pages per document, OCR_CONCURRENCY in flight, one shared
 * wall-clock budget; pages past the budget are reported as skipped and
 * keep their "(no extractable text)" marker.
 *
 * Failure is per-page and non-fatal: a failed page keeps its marker and
 * is listed in meta.ocrFailedPages. The whole OCR pass returns null when
 * no vision-capable provider exists so callers keep the old note.
 */
import fs from 'node:fs/promises';
import { formatPdfPages } from '../fileParsers/pdf.js';
import { getActiveApiKey } from '../core/apiKey.js';
import { callChatCompletion } from '../core/llm/complete.js';

const OCR_PAGE_MAX = 20;
const OCR_CONCURRENCY = 3;
const OCR_TOTAL_BUDGET_MS = 90_000;
const OCR_PAGE_TIMEOUT_MS = 45_000;
const RENDER_SCALE = 2; // 72dpi base * 2 ≈ 144 dpi
const PNG_MAX_BYTES = 8 * 1024 * 1024; // same ceiling as the vision service
const OCR_MAX_TOKENS = 4096;

/* DeepSeek-OCR grounding tags that leak into transcriptions on the
   SiliconFlow endpoint — strip them so page text stays clean. */
const OCR_ARTIFACT_RE = /<\|[^|>]*\|>/g;

const OCR_MODEL_BY_HOST: Record<string, string> = {
  'api.siliconflow.cn': 'deepseek-ai/DeepSeek-OCR',
  'api.siliconflow.com': 'deepseek-ai/DeepSeek-OCR',
};

const OCR_PROMPT =
  'Transcribe this document page image into plain text. Preserve reading order, ' +
  'headings, lists and tables (use markdown tables where the layout is tabular). ' +
  'Output only the transcription — no commentary and no code fences.';

export interface PdfOcrOutcome {
  /** 1-based page number → transcribed text. */
  pageTexts: Map<number, string>;
  /** model id that produced the transcriptions (for meta/diagnostics). */
  engine: string;
  failedPages: number[];
  skippedPages: number[];
}

function compressPageList(pages: number[]): string {
  const sorted = [...pages].sort((a, b) => a - b);
  return sorted.length > 20
    ? `${sorted.slice(0, 20).join(',')},… (${sorted.length} pages)`
    : sorted.join(',');
}

/**
 * Splice OCR text into a PDF ExtractResult in place and refresh the
 * no-text-layer meta markers. Returns the page numbers still unread —
 * the caller uses them for the user-facing note.
 */
export function applyOcrOutcome(
  result: {
    text: string;
    meta: Record<string, unknown>;
    pages?: string[];
    pagesMissingText?: number[];
    pdfFirstPage?: number;
  },
  ocr: PdfOcrOutcome,
): { stillMissing: number[] } {
  const missing = result.pagesMissingText ?? [];
  const stillMissing = missing.filter((n) => !ocr.pageTexts.has(n));
  if (ocr.pageTexts.size && result.pages) {
    const bodies = result.pages.slice();
    const firstPage = result.pdfFirstPage ?? 1;
    for (const [pageNumber, text] of ocr.pageTexts) {
      const index = pageNumber - firstPage;
      if (index < 0 || index >= bodies.length) continue;
      const native = bodies[index];
      // OCR is an additional transcription, not a replacement for known
      // native text on mixed pages. Keep their provenance distinct.
      bodies[index] = native
        ? '[Embedded text]\n' + native + '\n\n[OCR transcription]\n' + text
        : text;
    }
    result.pages = bodies;
    result.pagesMissingText = stillMissing;
    result.text = formatPdfPages(bodies, firstPage);
    result.meta.ocrPages = compressPageList([...ocr.pageTexts.keys()]);
    result.meta.ocrEngine = ocr.engine;
    if (!stillMissing.length) {
      delete result.meta.scanned;
      delete result.meta.pagesWithoutText;
      result.meta.textLayer = 'ocr';
    } else {
      /* partial coverage: list only the pages still image-only, and drop
         the whole-document "scanned" flag — text exists now. */
      delete result.meta.scanned;
      result.meta.pagesWithoutText = compressPageList(stillMissing);
    }
  }
  if (ocr.failedPages.length) result.meta.ocrFailedPages = compressPageList(ocr.failedPages);
  if (ocr.skippedPages.length) result.meta.ocrSkippedPages = compressPageList(ocr.skippedPages);
  return { stillMissing };
}

function ocrModelFor(provider: { url: string; model: string }): string {
  const env = process.env.OCR_VISION_MODEL;
  if (env && env.trim()) return env.trim();
  try {
    const mapped = OCR_MODEL_BY_HOST[new URL(provider.url).host.toLowerCase()];
    if (mapped) return mapped;
  } catch {
    /* empty-catch: intentional — fall through to the configured model */
  }
  return provider.model;
}

/* mupdf objects hold wasm memory — always destroy them. */
type MupdfModule = typeof import('mupdf');

function renderPagePng(
  mupdf: MupdfModule,
  doc: InstanceType<MupdfModule['Document']>,
  pageNumber: number,
): Buffer {
  const page = doc.loadPage(pageNumber - 1);
  try {
    const pixmap = page.toPixmap(
      mupdf.Matrix.scale(RENDER_SCALE, RENDER_SCALE),
      mupdf.ColorSpace.DeviceRGB,
      false,
    );
    try {
      return Buffer.from(pixmap.asPNG());
    } finally {
      pixmap.destroy();
    }
  } finally {
    page.destroy();
  }
}

async function ocrPageImage(args: {
  apiBase: string;
  apiKey: string;
  model: string;
  png: Buffer;
}): Promise<string> {
  const { content } = await callChatCompletion({
    apiBase: args.apiBase,
    apiKey: args.apiKey,
    model: args.model,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: OCR_PROMPT },
          {
            type: 'image_url',
            image_url: { url: `data:image/png;base64,${args.png.toString('base64')}` },
          },
        ],
      },
    ],
    maxTokens: OCR_MAX_TOKENS,
    temperature: 0,
    signal: AbortSignal.timeout(OCR_PAGE_TIMEOUT_MS),
  });
  return String(content || '')
    .replace(OCR_ARTIFACT_RE, '')
    .trim();
}

/**
 * Transcribe the given 1-based pages of the PDF at `pdfPath` using the
 * caller's own vision-capable provider. Returns null when no such
 * provider is configured — the caller then keeps the original
 * "no text layer" notes.
 */
export interface OcrProvider {
  url: string;
  model: string;
  keyPlaintext: string | null;
  isMultimodal?: boolean;
}

export async function ocrPdfPages(opts: {
  pdfPath: string;
  pages: number[];
  userId: string;
  /** test seam — bypasses getActiveApiKey. */
  provider?: OcrProvider | null;
}): Promise<PdfOcrOutcome | null> {
  const provider =
    opts.provider !== undefined
      ? opts.provider
      : await getActiveApiKey(opts.userId).catch(() => null);
  if (!provider || provider.isMultimodal !== true) return null;
  const apiKey = provider.keyPlaintext;
  if (!provider.url || !apiKey) return null;

  const model = ocrModelFor(provider);
  const requested = opts.pages.slice(0, OCR_PAGE_MAX);
  const skippedPages = opts.pages.slice(OCR_PAGE_MAX);
  if (!requested.length) {
    return { pageTexts: new Map(), engine: model, failedPages: [], skippedPages };
  }

  const mupdf = await import('mupdf');
  const data = await fs.readFile(opts.pdfPath);
  const doc = mupdf.Document.openDocument(data, 'application/pdf');
  const pageTexts = new Map<number, string>();
  const failedPages: number[] = [];
  const deadline = Date.now() + OCR_TOTAL_BUDGET_MS;

  try {
    const pageCount = doc.countPages();
    const queue = requested.filter((n) => n >= 1 && n <= pageCount);
    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length) {
        if (Date.now() >= deadline) {
          skippedPages.push(...queue.slice(cursor));
          return;
        }
        const pageNumber = queue[cursor++];
        try {
          const png = renderPagePng(mupdf, doc, pageNumber);
          if (png.length > PNG_MAX_BYTES) {
            failedPages.push(pageNumber);
            continue;
          }
          const text = await ocrPageImage({
            apiBase: provider.url,
            apiKey,
            model,
            png,
          });
          if (text) pageTexts.set(pageNumber, text);
          else failedPages.push(pageNumber);
        } catch {
          failedPages.push(pageNumber);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(OCR_CONCURRENCY, queue.length) }, worker));
  } finally {
    doc.destroy();
  }

  return { pageTexts, engine: model, failedPages, skippedPages };
}
