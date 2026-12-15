/* XLSX preview engine — every sheet becomes a plain table behind a tab strip.
   Formulas are shown as their last cached value; styling and column widths
   come from the grid, not the workbook theme. */

import { parseXlsx, readArchive, type XlsxSheet } from './ooxml';
import type { PreviewEngine, PreviewEngineCallbacks } from './types';

function tableEl(sheet: XlsxSheet): HTMLTableElement {
  const table = document.createElement('table');
  table.className = 'xlsx-table';
  const body = document.createElement('tbody');
  sheet.rows.forEach((cells, rowIndex) => {
    const tr = document.createElement('tr');
    cells.forEach((value) => {
      const cell = document.createElement(rowIndex === 0 ? 'th' : 'td');
      cell.textContent = value;
      tr.appendChild(cell);
    });
    body.appendChild(tr);
  });
  table.appendChild(body);
  return table;
}

export async function loadXlsxEngine(
  data: ArrayBuffer,
  container: HTMLElement,
  callbacks: PreviewEngineCallbacks,
  options: { sheetsLabel: string; sheetId: string },
): Promise<PreviewEngine> {
  const parsed = parseXlsx(readArchive(data));
  if (!parsed || !parsed.sheets.length) {
    callbacks.onError('load', 'No worksheets found.');
    throw new Error('No worksheets found.');
  }

  const tabsEl = document.createElement('div');
  tabsEl.className = 'xlsx-tabs';
  tabsEl.setAttribute('role', 'tablist');
  tabsEl.setAttribute('aria-label', options.sheetsLabel);
  const gridEl = document.createElement('div');
  gridEl.className = 'xlsx-grid';
  gridEl.id = options.sheetId;
  gridEl.tabIndex = 0;
  gridEl.setAttribute('role', 'tabpanel');
  const host = document.createElement('div');
  host.className = 'doc-preview-xlsx';
  host.appendChild(tabsEl);
  host.appendChild(gridEl);
  container.replaceChildren(host);

  const show = (index: number) => {
    gridEl.replaceChildren(tableEl(parsed.sheets[index]));
    gridEl.setAttribute('aria-labelledby', tabButtons[index].id);
    gridEl.scrollTo(0, 0);
    for (let at = 0; at < tabButtons.length; at++) {
      tabButtons[at].tabIndex = at === index ? 0 : -1;
      tabButtons[at].setAttribute('aria-selected', String(at === index));
    }
  };

  const tabButtons: HTMLButtonElement[] = parsed.sheets.map((sheet, index) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'xlsx-tab';
    tab.textContent = sheet.name;
    tab.id = options.sheetId + '-' + index;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', gridEl.id);
    tab.addEventListener('keydown', (event) => {
      const count = tabButtons.length;
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? count - 1
            : event.key === 'ArrowLeft'
              ? (index + count - 1) % count
              : event.key === 'ArrowRight'
                ? (index + 1) % count
                : -1;
      if (next < 0) return;
      event.preventDefault();
      show(next);
      tabButtons[next].focus();
    });
    tab.addEventListener('click', () => show(index));
    tabsEl.appendChild(tab);
    return tab;
  });

  show(0);
  callbacks.onReady();
  return {
    destroy() {
      container.replaceChildren();
    },
  };
}
