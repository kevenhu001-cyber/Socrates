import { Tabs } from '@heroui/react/tabs';
import { Button as HeroButton } from '@heroui/react/button';
/* XLSX grid editor — plain-value cell editing over the preview parser's
   sheet model. Structure edits append rows and columns. Save patches the
   original OOXML parts; formula results are cached and read-only. */

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';

import { flushSync } from 'react-dom';
import { Alert } from '../../../ui/Alert';
import { useLanguage } from '../../../lib/language';
import { parseXlsx, readArchive, xlsxValueEditable, type XlsxSheet } from '../preview/ooxml';
import { serializeXlsx } from './xlsxSerialize';
import type { OfficeEditorHandle, OfficeSurfaceProps } from './officeApi';
import styles from './OfficeXlsxSurface.module.css';

function columnName(index: number): string {
  let name = '';
  let rest = index;
  for (;;) {
    name = String.fromCharCode(65 + (rest % 26)) + name;
    rest = Math.floor(rest / 26) - 1;
    if (rest < 0) return name;
  }
}

interface Cell {
  row: number;
  col: number;
}

export const OfficeXlsxSurface = forwardRef<OfficeEditorHandle, OfficeSurfaceProps>(
  function OfficeXlsxSurface({ bytes, onChange, onPendingChange, onRequestSave }, ref) {
    const t = useLanguage();
    const parsed = useMemo(() => {
      try {
        const archive = readArchive(
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
        );
        const workbook = parseXlsx(archive);
        return { archive, workbook, formulas: workbook?.sheets.some((sheet) => sheet.formulaCells.size) ?? false };
      } catch {
        return { archive: null, workbook: null, formulas: false };
      }
    }, [bytes]);

    const [sheets, setSheets] = useState<XlsxSheet[]>(() => parsed.workbook?.sheets ?? []);
    const [active, setActive] = useState(0);
    /* Rows mount in chunks: a sparse sheet whose data starts thousands of
       rows down must not freeze the tab before editing even begins. */
    const ROW_CHUNK = 200;
    const [visibleRows, setVisibleRows] = useState(ROW_CHUNK);
    const [selected, setSelected] = useState<Cell>({ row: 0, col: 0 });
    const [editing, setEditing] = useState<(Cell & { value: string }) | null>(null);
    const tabsRef = useRef<HTMLDivElement>(null);
    const gridRef = useRef<HTMLTableSectionElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const sheet = sheets[Math.min(active, sheets.length - 1)];
    const cols = useMemo(
      () => (sheet ? sheet.rows.reduce((max, row) => Math.max(max, row.length), 0) : 0),
      [sheet],
    );

    const mutate = useCallback(
      (change: (draft: XlsxSheet[]) => void) => {
        setSheets((current) => {
          const draft = current.map((item) => ({
            ...item,
            rows: item.rows.map((row) => [...row]),
            cellTypes: item.cellTypes.map((row) => [...row]),
          }));
          change(draft);
          return draft;
        });
        onChange();
      },
      [onChange],
    );

    const writeCell = useCallback(
      (row: number, col: number, value: string) => {
        if (!sheet || !xlsxValueEditable(sheet, row, col) || (sheet.rows[row]?.[col] ?? '') === value) return;
        mutate((draft) => {
          const target = draft[Math.min(active, draft.length - 1)];
          if (!target) return;
          while (target.rows.length <= row) {
            target.rows.push([]);
            target.cellTypes.push([]);
          }
          const line = target.rows[row];
          const types = (target.cellTypes[row] ??= []);
          while (line.length <= col) {
            line.push('');
            types.push('');
          }
          line[col] = value;
          types[col] = '';
        });
      },
      [active, mutate, sheet],
    );

    const updateEditing = useCallback((next: typeof editing) => {
      setEditing(next);
      onPendingChange?.(next !== null && next.value !== (sheet?.rows[next.row]?.[next.col] ?? ''));
    }, [onPendingChange, sheet]);

    const commitEdit = useCallback(
      (move?: Cell) => {
        if (!editing) return;
        writeCell(editing.row, editing.col, editing.value);
        setSelected({ row: editing.row, col: editing.col });
        updateEditing(null);
        if (move) {
          setSelected((cell) => {
            const next = {
              row: Math.max(0, cell.row + move.row),
              col: Math.max(0, cell.col + move.col),
            };
            setVisibleRows((count) => Math.max(count, next.row + 1));
            return next;
          });
        }
      },
      [editing, updateEditing, writeCell],
    );

    useEffect(() => {
      // Arrow navigation should stay in the tab list until the user enters the grid.
      if (!editing && !tabsRef.current?.contains(document.activeElement)) {
        gridRef.current
          ?.querySelector<HTMLElement>(`[data-cell="${selected.row}:${selected.col}"]`)
          ?.focus();
      }
    }, [selected, editing]);

    useImperativeHandle(
      ref,
      () => ({
        commitPendingEdit: () => {
          // This is an explicit save/export action. Commit the draft before
          // the host captures the editor handle and its revision.
          if (editing) flushSync(() => commitEdit());
        },
        save: async () => parsed.archive && parsed.workbook
          ? serializeXlsx(parsed.archive, parsed.workbook.sheets, sheets) ?? bytes
          : null,
        getEditor: () => null,
      }),
      [bytes, commitEdit, editing, parsed, sheets],
    );

    const startEdit = useCallback(
      (cell: Cell, initial?: string) => {
        if (!sheet || !xlsxValueEditable(sheet, cell.row, cell.col)) return;
        const current = sheet.rows[cell.row]?.[cell.col] ?? '';
        updateEditing({ ...cell, value: initial ?? current });
        requestAnimationFrame(() => {
          inputRef.current?.focus();
          const end = inputRef.current?.value.length ?? 0;
          inputRef.current?.setSelectionRange(end, end);
        });
      },
      [sheet, updateEditing],
    );

    const onGridKey = useCallback(
      (event: React.KeyboardEvent) => {
        if (editing || !sheet) return;
        const rows = sheet.rows.length;
        const move = (dr: number, dc: number) => {
          event.preventDefault();
          setSelected((cell) => {
            const next = {
              row: Math.min(rows - 1, Math.max(0, cell.row + dr)),
              col: Math.min(Math.max(0, cols - 1), Math.max(0, cell.col + dc)),
            };
            /* the window follows the selection — keyboard movement must never
               land on an unmounted row, or Delete/typing would act on a cell
               the user cannot see */
            setVisibleRows((count) => Math.max(count, next.row + 1));
            return next;
          });
        };
        if (event.key === 'ArrowUp') return move(-1, 0);
        if (event.key === 'ArrowDown') return move(1, 0);
        if (event.key === 'ArrowLeft') return move(0, -1);
        if (event.key === 'ArrowRight') return move(0, 1);
        if (event.key === 'Tab') {
          /* Excel-style row wrapping: Tab past the last column continues at the
             first column of the next row. Only the very last/first cell lets
             focus leave the grid, so sheet tabs and controls stay reachable. */
          const flat = selected.row * cols + selected.col + (event.shiftKey ? -1 : 1);
          if (flat < 0 || flat >= rows * cols) return;
          event.preventDefault();
          const row = Math.floor(flat / cols);
          const col = flat % cols;
          setSelected({ row, col });
          setVisibleRows((count) => Math.max(count, row + 1));
          return;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          return startEdit(selected);
        }
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault();
          return writeCell(selected.row, selected.col, '');
        }
        if ((event.key === 's' || event.key === 'S') && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          return onRequestSave();
        }
        if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
          event.preventDefault();
          startEdit(selected, event.key);
        }
      },
      [editing, sheet, cols, selected, startEdit, writeCell, onRequestSave],
    );

    const addRow = useCallback(() => {
      mutate((draft) => {
        const target = draft[Math.min(active, draft.length - 1)];
        if (!target) return;
        target.rows.push(Array.from({ length: cols }, () => ''));
        target.cellTypes.push(Array.from({ length: cols }, () => ''));
      });
    }, [active, cols, mutate]);

    const addColumn = useCallback(() => {
      mutate((draft) => {
        const target = draft[Math.min(active, draft.length - 1)];
        if (!target) return;
        if (!target.rows.length) {
          target.rows.push([]);
          target.cellTypes.push([]);
        }
        target.rows.forEach((row, index) => {
          const types = (target.cellTypes[index] ??= []);
          while (row.length <= cols) {
            row.push('');
            types.push('');
          }
        });
      });
    }, [active, cols, mutate]);

    if (!parsed.workbook) {
      return (
        <Alert color="red" role="alert" className={styles.state}>
          {t({
            en: 'This workbook could not be parsed. Download the original file instead.',
            zh: '无法解析这个工作簿，请下载原始文件。',
          })}
        </Alert>
      );
    }

    return (
      <Tabs
        className={styles.xlsxEditor}
        selectedKey={String(active)}
        onSelectionChange={(key) => {
          commitEdit();
          setActive(Number(key));
          setSelected({ row: 0, col: 0 });
          setVisibleRows(ROW_CHUNK);
        }}
      >
        {parsed.formulas && (
          <Alert color="yellow" className={styles.notice}>
            {t({
              en: 'Formulas are preserved. Their read-only results are from the last calculation; recalculate in Excel after editing.',
              zh: '公式将完整保留。只读的公式结果为上次计算值，编辑后请在 Excel 中重新计算。',
            })}
          </Alert>
        )}
        <div className={styles.tools}>
          <Tabs.ListContainer className={styles.sheetTabs}>
            <Tabs.List ref={tabsRef} aria-label={t({ en: 'Sheets', zh: '工作表' })}>
              {sheets.map((item, index) => (
                <Tabs.Tab key={index} id={String(index)}>
                  {item.name}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
          <div className={styles.structure}>
            <HeroButton variant="secondary" size="sm" type="button" onPress={addRow}>
              {t({ en: 'Add row', zh: '添加行' })}
            </HeroButton>
            <HeroButton variant="secondary" size="sm" type="button" onPress={addColumn}>
              {t({ en: 'Add column', zh: '添加列' })}
            </HeroButton>
          </div>
        </div>
        <Tabs.Panel id={String(active)} key={active} className={styles.gridScroll}>
          <table className={styles.grid} role="grid" aria-label={sheet?.name}>
            <thead>
              <tr>
                <th className={styles.corner} aria-hidden />
                {Array.from({ length: cols }, (_, col) => (
                  <th key={col} className={styles.colHead}>
                    {columnName(col)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody ref={gridRef} onKeyDown={onGridKey}>
              {sheet?.rows.slice(0, visibleRows).map((row, rowIndex) => (
                <tr key={rowIndex}>
                  <th className={styles.rowHead}>{rowIndex + 1}</th>
                  {Array.from({ length: cols }, (_, col) => {
                    const isEditing = editing?.row === rowIndex && editing?.col === col;
                    const isSelected = selected.row === rowIndex && selected.col === col;
                    const readOnly = !xlsxValueEditable(sheet, rowIndex, col);
                    return (
                      <td
                        key={col}
                        data-cell={`${rowIndex}:${col}`}
                        tabIndex={isSelected ? 0 : -1}
                        role="gridcell"
                        aria-selected={isSelected}
                        aria-readonly={readOnly || undefined}
                        title={readOnly ? t({ en: 'Formula or merged cell (read-only)', zh: '公式或合并单元格（只读）' }) : undefined}
                        className={
                          styles.cell +
                          (isSelected ? ' ' + styles.cellSelected : '') +
                          (isEditing ? ' ' + styles.cellEditing : '')
                        }
                        onClick={() => {
                          commitEdit();
                          setSelected({ row: rowIndex, col });
                        }}
                        onDoubleClick={() => startEdit({ row: rowIndex, col })}
                      >
                        {isEditing ? (
                          <input
                            ref={inputRef}
                            className={styles.input}
                            value={editing.value}
                            aria-label={t({ en: 'Cell value', zh: '单元格内容' })}
                            onChange={(event) =>
                              updateEditing({ ...editing, value: event.currentTarget.value })
                            }
                            onBlur={() => commitEdit()}
                            onKeyDown={(event) => {
                              if ((event.key === 's' || event.key === 'S') && (event.metaKey || event.ctrlKey)) {
                                event.preventDefault();
                                onRequestSave();
                              } else if (event.key === 'Enter') {
                                event.preventDefault();
                                commitEdit({ row: 1, col: 0 });
                              } else if (event.key === 'Tab') {
                                event.preventDefault();
                                commitEdit({ row: 0, col: event.shiftKey ? -1 : 1 });
                              } else if (event.key === 'Escape') {
                                event.preventDefault();
                                updateEditing(null);
                              }
                              event.stopPropagation();
                            }}
                          />
                        ) : (
                          (row[col] ?? '')
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {sheet && sheet.rows.length > visibleRows && (
            <HeroButton
              variant="ghost"
              type="button"
              className={styles.moreRows}
              onPress={() => setVisibleRows((count) => count + ROW_CHUNK)}
            >
              {t({
                en: `Show more rows (${sheet.rows.length - visibleRows} hidden)`,
                zh: `显示更多行（还有 ${sheet.rows.length - visibleRows} 行）`,
              })}
            </HeroButton>
          )}
        </Tabs.Panel>
      </Tabs>
    );
  },
);
