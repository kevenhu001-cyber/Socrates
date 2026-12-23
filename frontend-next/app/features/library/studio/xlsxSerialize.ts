/* XLSX writer — the inverse of the preview parser. The editor works on plain
   cell text, so the serialized workbook carries values only: numbers as
   numeric cells, everything else as inline strings. Formulas, styles, column
   widths and merged ranges from the original file are not preserved; the
   surface warns about that before the first save. */

import { zipSync, strToU8 } from 'fflate';
import type { XlsxSheet } from '../preview/ooxml';

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function columnName(index: number): string {
  let name = '';
  let rest = index;
  for (;;) {
    name = String.fromCharCode(65 + (rest % 26)) + name;
    rest = Math.floor(rest / 26) - 1;
    if (rest < 0) return name;
  }
}

const NUMERIC = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;

function cellXml(row: number, col: number, value: string, sourceType: string): string {
  if (value === '') return '';
  const ref = columnName(col) + (row + 1);
  const trimmed = value.trim();
  /* Cells that were text in the source stay text even when they look numeric
     (ids, phone-like strings); only source-numeric or freshly typed canonical
     numbers serialize as numbers. Booleans round-trip as booleans. */
  if (sourceType === 'b' && (value === 'TRUE' || value === 'FALSE')) {
    return `<c r="${ref}" t="b"><v>${value === 'TRUE' ? 1 : 0}</v></c>`;
  }
  const textTyped = sourceType === 's' || sourceType === 'inlineStr' || sourceType === 'str';
  if (
    !textTyped &&
    NUMERIC.test(trimmed) &&
    trimmed.length <= 15 &&
    !/^-?0\d/.test(trimmed)
  ) {
    return `<c r="${ref}"><v>${escapeXml(trimmed)}</v></c>`;
  }
  const space = value !== value.trim() ? ' xml:space="preserve"' : '';
  return `<c r="${ref}" t="inlineStr"><is><t${space}>${escapeXml(value)}</t></is></c>`;
}

function sheetXml(rows: string[][], cellTypes: string[][] | undefined): string {
  const body = rows
    .map((cells, row) => {
      const content = cells
        .map((value, col) => cellXml(row, col, value, cellTypes?.[row]?.[col] ?? ''))
        .join('');
      return `<row r="${row + 1}">${content}</row>`;
    })
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<sheetData>${body}</sheetData></worksheet>`
  );
}

/** Serialize plain cell text into a valid xlsx archive Excel/Sheets can open. */
export function serializeXlsx(sheets: XlsxSheet[]): Uint8Array {
  const workbookSheets = sheets
    .map(
      (sheet, index) =>
        `<sheet name="${escapeXml(sheet.name || 'Sheet' + (index + 1))}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`,
    )
    .join('');
  const workbookRels = sheets
    .map(
      (_sheet, index) =>
        `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
    )
    .join('');
  const overrides = sheets
    .map(
      (_sheet, index) =>
        `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        overrides +
        '</Types>',
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>',
    ),
    'xl/workbook.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheets>${workbookSheets}</sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        workbookRels +
        '</Relationships>',
    ),
  };
  sheets.forEach((sheet, index) => {
    files[`xl/worksheets/sheet${index + 1}.xml`] = strToU8(sheetXml(sheet.rows, sheet.cellTypes));
  });
  return zipSync(files, { level: 6 });
}

/** True when any worksheet xml still carries live formulas, which a save
    through this writer would flatten into their last cached values. */
export function workbookHasFormulas(archive: {
  names(): string[];
  text(name: string): string | undefined;
}): boolean {
  return archive.names().some((path) => {
    if (!/^xl\/worksheets\/.+\.xml$/.test(path)) return false;
    /* producers prefix tags differently (<f>, <x:f>, <x14ac:…>); match the
       local name regardless of namespace prefix */
    return /<(?:[A-Za-z0-9]+:)?f[\s>]/.test(archive.text(path) ?? '');
  });
}
