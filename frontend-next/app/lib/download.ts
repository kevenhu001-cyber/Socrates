export function downloadFile(blob: Blob, title: string, extension: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download =
    (title
      .replace(/[\\/:*?"<>|]/g, '-')
      .trim()
      .slice(0, 96) || 'figure') +
    '.' +
    extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function csvCell(value: string) {
  // Spreadsheet importers otherwise interpret model-supplied labels as formulas.
  const numeric = /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value);
  const safe = !numeric && /^\s*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function downloadCsvRows(title: string, rows: string[][]) {
  const content = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  downloadFile(new Blob(['\ufeff', content], { type: 'text/csv;charset=utf-8' }), title, 'csv');
}
