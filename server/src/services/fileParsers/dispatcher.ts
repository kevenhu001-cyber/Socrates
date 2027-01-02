/**
 * Office / document text extraction — dispatcher.
 *
 * Each parser returns `{ text, truncated, meta }` where:
 *   - text:      extracted plain text (UTF-8, normalized line endings)
 *   - truncated: true if the output was capped at MAX_TEXT_BYTES
 *   - meta:      parser-specific info (sheetCount, slideCount, pageCount, …)
 */

import { extract as docxExtract } from './docx.js';
import { extract as xlsxExtract } from './xlsx.js';
import { extract as pptxExtract } from './pptx.js';
import { extract as epubExtract } from './epub.js';
import { extract as rtfExtract } from './rtf.js';
import { extract as legacyDocExtract } from './legacyDoc.js';
import { extract as legacyXlsExtract } from './legacyXls.js';
import { extractOdt, extractOds, extractOdp } from './odf.js';
import { extract as pdfExtract } from './pdf.js';
import { parseError } from './text.js';

export type ExtractResult = {
  text: string;
  truncated: boolean;
  meta: Record<string, unknown>;
  /* PDF only: per-page text bodies and the 1-based page numbers that had
     no usable text layer, so a caller can splice OCR output back into the
     right `[Page N]` blocks. Absent on every other parser. */
  pages?: string[];
  pagesMissingText?: number[];
  /** Physical page of the first body for a bounded targeted PDF read. */
  pdfFirstPage?: number;
  /** XLSX only: normalized extraction offsets from the worksheet writer, never cell markup. */
  xlsxSheets?: import('./xlsx.js').WorksheetSpan[];
};

export type Parser = (filepath: string) => Promise<ExtractResult>;

/* A Map rather than a plain object: `PARSERS[mimeType]` on an object
   literal also resolves inherited members, so a caller sending
   `mimeType = "constructor"` would reach `Object` instead of an
   extractor. `Map.get` only ever returns a value that was registered. */
export const PARSERS = new Map<string, Parser>([
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', docxExtract],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xlsxExtract],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation', pptxExtract],
  ['application/epub+zip', epubExtract],
  ['application/rtf', rtfExtract],
  ['text/rtf', rtfExtract],
  /* Legacy Office — OLE/BIFF binaries via word-extractor / SheetJS. */
  ['application/msword', legacyDocExtract],
  ['application/vnd.ms-excel', legacyXlsExtract],
  /* OpenDocument — ZIP+XML via the same JSZip+xml2js stack as PPTX. */
  ['application/vnd.oasis.opendocument.text', extractOdt],
  ['application/vnd.oasis.opendocument.spreadsheet', extractOds],
  ['application/vnd.oasis.opendocument.presentation', extractOdp],
  /* PDF — MuPDF with page markers and scanned/encrypted detection. */
  ['application/pdf', pdfExtract],
  /* Legacy .ppt has no pure-JS extractor — intentionally unmapped so
     callers fall back to the metadata-only note instead of crashing. */
]);

export const SUPPORTED_MIMES = [...PARSERS.keys()];

export async function dispatchParser(mimeType: string, filepath: string, requestedPdfPage?: number): Promise<ExtractResult> {
  /* Keep dispatch as direct calls instead of invoking a function retrieved
     from a user-selected map key. PARSERS remains exported for capability
     reporting; this switch makes executable targets explicit to reviewers
     and static analysis. */
  switch (mimeType) {
    case 'application/pdf':
      return await pdfExtract(filepath, requestedPdfPage);
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
      return await docxExtract(filepath);
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
      return await xlsxExtract(filepath);
    case 'application/vnd.openxmlformats-officedocument.presentationml.presentation':
      return await pptxExtract(filepath);
    case 'application/epub+zip':
      return await epubExtract(filepath);
    case 'application/rtf':
    case 'text/rtf':
      return await rtfExtract(filepath);
    case 'application/msword':
      return await legacyDocExtract(filepath);
    case 'application/vnd.ms-excel':
      return await legacyXlsExtract(filepath);
    case 'application/vnd.oasis.opendocument.text':
      return await extractOdt(filepath);
    case 'application/vnd.oasis.opendocument.spreadsheet':
      return await extractOds(filepath);
    case 'application/vnd.oasis.opendocument.presentation':
      return await extractOdp(filepath);
    default:
      throw parseError('UNSUPPORTED_MIME', `unsupported_mime:${mimeType}`);
  }
}
