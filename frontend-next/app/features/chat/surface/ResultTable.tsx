import { Table } from '@heroui/react/table';

import { Button } from '../../../ui/Button';
import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLanguage } from '../../../lib/language';
import { ChevronDownIcon } from '../../../ui/icons';
import styles from '../chat.module.css';
import { ExpandedSurfaceContext } from './ExpandableSurface';

const INLINE_ROWS = 6;

/** Both table formats sort and format the full data set before previewing it.
 * Keep the disclosure outside the horizontal scroller, even on wide tables. */
type ResultSort = { column: string; direction: 'ascending' | 'descending' };

export function ResultTable<T>({
  caption,
  children,
  rows,
  renderRow,
  sortDescriptor,
  onSortChange,
}: {
  caption?: ReactNode;
  children: ReactNode;
  rows: readonly T[];
  renderRow: (row: T, index: number) => ReactNode;
  sortDescriptor?: ResultSort;
  onSortChange?: (descriptor: ResultSort) => void;
}) {
  const t = useLanguage();
  const id = useId();
  const expanded = useContext(ExpandedSurfaceContext);
  const [showAll, setShowAll] = useState(false);
  const scrollBox = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);
  useEffect(() => {
    const box = scrollBox.current;
    if (!box) return;
    const measure = () => setScrollable(box.scrollWidth > box.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    measure();
    return () => observer.disconnect();
  }, []);
  const preview = !expanded && rows.length > INLINE_ROWS;
  return (
    <div className={styles.resultTable}>
      {caption && (
        <div id={`${id}-caption`} className={styles.resultTableTitle}>
          {caption}
        </div>
      )}
      <Table>
        <Table.ScrollContainer
          ref={scrollBox}
          id={id}
          className={styles.surfaceTableWrap}
          role={scrollable ? 'region' : undefined}
          aria-label={
            scrollable ? t({ en: 'Scrollable table', zh: '可横向滚动的表格' }) : undefined
          }
          tabIndex={scrollable ? 0 : undefined}
        >
          <Table.Content
            className={styles.surfaceTable}
            aria-labelledby={caption ? `${id}-caption` : undefined}
            aria-label={caption ? undefined : t({ en: 'Results', zh: '结果' })}
            sortDescriptor={sortDescriptor}
            onSortChange={(descriptor) =>
              onSortChange?.({
                column: String(descriptor.column),
                direction: descriptor.direction,
              })
            }
          >
            {children}
            <Table.Body>
              {(preview && !showAll ? rows.slice(0, INLINE_ROWS) : rows).map(renderRow)}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
      {preview && (
        <Button
          color="secondary"
          variant="ghost"
          size="md"
          className={styles.resultDisclosure}
          aria-controls={id}
          aria-expanded={showAll}
          onClick={(event) => {
            const button = event.currentTarget;
            setShowAll(!showAll);
            if (showAll) requestAnimationFrame(() => button.scrollIntoView({ block: 'nearest' }));
          }}
        >
          {showAll
            ? t({ en: 'Show fewer rows', zh: '收起表格' })
            : t({ en: `Show all ${rows.length} rows`, zh: `查看全部 ${rows.length} 行` })}
          <ChevronDownIcon size={16} aria-hidden />
        </Button>
      )}
    </div>
  );
}
