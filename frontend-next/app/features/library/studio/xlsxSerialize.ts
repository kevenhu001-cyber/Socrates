/* Update the original workbook, not a values-only replacement. The grid
   edits literal cells only; unedited OOXML parts retain their original bytes. */
import { zipSync, strToU8 } from 'fflate';
import {
  childrenByLocal,
  firstChildByLocal,
  parseXml,
  xlsxCellAddress,
  xlsxCellRange,
  xlsxValueEditable,
  type OoxmlArchive,
  type XlsxSheet,
} from '../preview/ooxml';

function columnName(index: number): string {
  let name = '';
  for (let col = index; col >= 0; col = Math.floor(col / 26) - 1)
    name = String.fromCharCode(65 + (col % 26)) + name;
  return name;
}

function element(parent: Element, name: string): Element {
  return parent.ownerDocument.createElementNS(parent.namespaceURI, parent.prefix ? `${parent.prefix}:${name}` : name);
}

const NUMERIC = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function isNumericValue(value: string): boolean {
  if (!NUMERIC.test(value) || /^[+-]?0\d/.test(value)) return false;
  // A long integer may be an identifier; preserve its digits as text.
  if (/^[+-]?\d{16,}$/.test(value)) return false;
  const significant = value.split(/[eE]/)[0].replace(/[+.-]/g, '').replace(/^0+|0+$/g, '');
  const number = Number(value);
  if (!Number.isFinite(number) || (significant && Math.abs(number) < 2.2250738585072014e-308)
    || Math.abs(number) > 9.99999999999999e307) {
    throw new Error('Number is outside the spreadsheet numeric range. Edit the cell and try again.');
  }
  if (significant.length > 15) {
    throw new Error('Use at most 15 significant digits for numeric cells, or enter an identifier as text.');
  }
  return true;
}

function writeValue(cell: Element, value: string, sourceType: string) {
  // Retain cell style and other independent metadata; replace only the value.
  for (const child of Array.from(cell.children)) {
    if (['v', 'is', 'f'].includes(child.localName)) child.remove();
  }
  cell.removeAttribute('t');
  if (!value) return;
  const trimmed = value.trim();
  const textTyped = ['s', 'inlineStr', 'str'].includes(sourceType);
  if (sourceType === 'b' && (value === 'TRUE' || value === 'FALSE')) {
    cell.setAttribute('t', 'b');
    const node = element(cell, 'v');
    node.textContent = value === 'TRUE' ? '1' : '0';
    cell.insertBefore(node, cell.firstElementChild);
  } else if (!textTyped && isNumericValue(trimmed)) {
    const node = element(cell, 'v');
    node.textContent = trimmed;
    cell.insertBefore(node, cell.firstElementChild);
  } else {
    cell.setAttribute('t', 'inlineStr');
    const inline = element(cell, 'is');
    const text = element(inline, 't');
    if (value !== trimmed) text.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    text.textContent = value;
    inline.appendChild(text);
    cell.insertBefore(inline, cell.firstElementChild);
  }
}

function updateSheet(archive: OoxmlArchive, original: XlsxSheet, edited: XlsxSheet): Uint8Array | null {
  const changes = edited.rows.flatMap((row, rowIndex) => row.flatMap((value, col) =>
    value !== (original.rows[rowIndex]?.[col] ?? '') || col >= (original.rows[rowIndex]?.length ?? 0)
      ? [{ row: rowIndex, col, value, type: edited.cellTypes[rowIndex]?.[col] ?? '' }]
      : [],
  ));
  if (!changes.length && edited.rows.length === original.rows.length) return null;
  const markup = archive.text(original.partPath);
  if (!markup) throw new Error('Original worksheet is missing.');
  const doc = parseXml(markup);
  const root = doc.documentElement;
  const data = firstChildByLocal(root, 'sheetData');
  if (!data) throw new Error('This worksheet cannot be edited.');
  const rows = new Map<number, Element>();
  let nextRow = 0;
  for (const row of childrenByLocal(data, 'row')) {
    const index = row.hasAttribute('r') ? Number(row.getAttribute('r')) - 1 : nextRow;
    rows.set(index, row);
    nextRow = index + 1;
  }
  const ensureRow = (index: number) => {
    let row = rows.get(index);
    if (!row) {
      row = element(data, 'row');
      row.setAttribute('r', String(index + 1));
      const following = [...rows].find(([key]) => key > index)?.[1] ?? null;
      data.insertBefore(row, following);
      rows.set(index, row);
    }
    return row;
  };
  for (const change of changes) {
    const { row: rowIndex, col, value, type } = change;
    if (!xlsxValueEditable(original, rowIndex, col)) {
      if (!value && !original.rows[rowIndex]?.[col]) continue;
      throw new Error('Formula or merged cells must be edited in a spreadsheet application.');
    }
    if (rowIndex >= 1048576 || col >= 16384) throw new Error('The worksheet exceeds Excel size limits.');
    const row = ensureRow(rowIndex);
    const cells = childrenByLocal(row, 'c');
    let nextCol = 0;
    const indexed = cells.map((cell) => {
      const index = xlsxCellAddress(cell.getAttribute('r') ?? '')?.col ?? nextCol;
      nextCol = index + 1;
      return { cell, col: index };
    });
    let cell = indexed.find((entry) => entry.col === col)?.cell;
    if (!cell) {
      cell = element(row, 'c');
      cell.setAttribute('r', columnName(col) + (rowIndex + 1));
      const following = indexed.find((entry) => entry.col > col)?.cell ?? firstChildByLocal(row, 'extLst');
      row.insertBefore(cell, following);
    }
    writeValue(cell, value, type);
  }
  // Preserve an explicitly added blank row, even if it has no cells yet.
  for (let index = original.rows.length; index < edited.rows.length; index++) ensureRow(index);
  const dimension = firstChildByLocal(root, 'dimension');
  const bounds = xlsxCellRange(dimension?.getAttribute('ref') ?? '');
  if (dimension && bounds) {
    for (const change of changes) {
      bounds.firstRow = Math.min(bounds.firstRow, change.row);
      bounds.lastRow = Math.max(bounds.lastRow, change.row);
      bounds.firstCol = Math.min(bounds.firstCol, change.col);
      bounds.lastCol = Math.max(bounds.lastCol, change.col);
    }
    dimension.setAttribute('ref', columnName(bounds.firstCol) + (bounds.firstRow + 1) + ':' + columnName(bounds.lastCol) + (bounds.lastRow + 1));
  }
  return strToU8(new XMLSerializer().serializeToString(doc));
}

/** Returns the edited ZIP, or null when no workbook content changed. */
export function serializeXlsx(archive: OoxmlArchive, original: XlsxSheet[], edited: XlsxSheet[]): Uint8Array | null {
  const updates = new Map<string, Uint8Array>();
  for (const sheet of edited) {
    const before = original.find((entry) => entry.partPath === sheet.partPath);
    if (!before) throw new Error('Original worksheet is missing.');
    const result = updateSheet(archive, before, sheet);
    if (result) updates.set(sheet.partPath, result);
  }
  if (!updates.size) return null;
  if (original.some((sheet) => sheet.formulaCells.size)) {
    const workbook = archive.text('xl/workbook.xml');
    if (!workbook) throw new Error('Original workbook is missing.');
    const doc = parseXml(workbook);
    const root = doc.documentElement;
    let calc = firstChildByLocal(root, 'calcPr');
    if (!calc) {
      calc = element(root, 'calcPr');
      const following = Array.from(root.children).find((child) =>
        ['oleSize', 'customWorkbookViews', 'pivotCaches', 'smartTagPr', 'smartTagTypes', 'webPublishing', 'fileRecoveryPr', 'webPublishObjects', 'extLst'].includes(child.localName),
      );
      root.insertBefore(calc, following ?? null);
    }
    calc.setAttribute('fullCalcOnLoad', '1');
    calc.setAttribute('forceFullCalc', '1');
    updates.set('xl/workbook.xml', strToU8(new XMLSerializer().serializeToString(doc)));
  }
  const files: Record<string, Uint8Array> = {};
  for (const name of archive.names()) {
    const content = updates.get(name) ?? archive.get(name);
    if (content) files[name] = content;
  }
  return zipSync(files, { level: 6 });
}
