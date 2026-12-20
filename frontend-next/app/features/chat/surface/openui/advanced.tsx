import {
  Anchor,
  Button,
  Group,
  Progress,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  UnstyledButton,
} from '@mantine/core';
import { ArcTabs, TabView } from '../arc/ArcTabs';
import { useStateField, type ComponentRenderProps } from '@openuidev/react-lang';
import { calculatorStep, initialCalculatorState } from '@socrates/core/calculator';
import { lazy, Suspense, useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';
import { useLanguage } from '../../../../lib/language';
import { normalizeIntelligentUiImageUrl } from '@socrates/core/intelligentUi';
import { FigureStatus } from '../../viz/FigureCard';
import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon } from '../../../../ui/icons';
import { RichText } from '../../../../ui/RichText';
import type { Components } from 'react-markdown';
import styles from '../../chat.module.css';

const Simulation = lazy(() => import('../simulation/Simulation'));
const keys = [
  'C',
  'Backspace',
  '±',
  '÷',
  '7',
  '8',
  '9',
  '×',
  '4',
  '5',
  '6',
  '−',
  '1',
  '2',
  '3',
  '+',
  '0',
  '.',
  '=',
];
const rows = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const finite = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function InlineText({ value }: { value: unknown }) {
  return (
    <RichText
      inline
      text={text(value)}
      className={styles.markdown}
      skeletonClassName={styles.proseSkeleton}
    />
  );
}

function BlockText({ value }: { value: unknown }) {
  const t = useLanguage();
  const components = useMemo<Components>(
    () => ({
      table: ({ children }) => (
        <div
          className={styles.tableScroll}
          role="region"
          tabIndex={0}
          aria-label={t({ en: 'Scrollable table', zh: '可横向滚动的表格' })}
          data-slot="markdown-table"
        >
          <table>{children}</table>
        </div>
      ),
    }),
    [t],
  );
  return (
    <RichText
      text={text(value)}
      className={styles.markdown}
      skeletonClassName={styles.proseSkeleton}
      components={components}
    />
  );
}

export function CalculatorView({ props }: ComponentRenderProps) {
  const t = useLanguage();
  const label = text(props.label) || t({ en: 'Calculator', zh: '计算器' });
  const [state, dispatch] = useReducer(calculatorStep, initialCalculatorState);
  return (
    <Stack
      gap={6}
      className={styles.openUiCalculator}
      role="group"
      aria-label={label}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === 'Enter' && event.target !== event.currentTarget) return;
        if (
          !/^[0-9.+*/=-]$/.test(event.key) &&
          !['Enter', 'Escape', 'Backspace'].includes(event.key)
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        dispatch(event.key);
      }}
    >
      <Text component="output" className={styles.openUiCalculatorDisplay} aria-live="polite">
        {state.display === 'Error' ? t({ en: 'Error', zh: '计算错误' }) : state.display}
      </Text>
      <SimpleGrid cols={4} spacing={6}>
        {keys.map((key) => (
          <Button
            key={key}
            size="sm"
            variant={key === '=' ? 'filled' : 'light'}
            aria-label={key === 'Backspace' ? t({ en: 'Backspace', zh: '退格' }) : undefined}
            onClick={() => dispatch(key)}
          >
            {key === 'Backspace' ? '⌫' : key}
          </Button>
        ))}
      </SimpleGrid>
    </Stack>
  );
}

export function TextAreaView({ props, statementId }: ComponentRenderProps) {
  const id = useId();
  const label = text(props.label);
  const field = useStateField(statementId ?? id, props.value);
  return (
    <Textarea
      label={label ? <InlineText value={label} /> : undefined}
      aria-label={label || statementId || 'Text'}
      placeholder={text(props.placeholder)}
      rows={Math.max(2, Math.min(12, finite(props.rows, 3)))}
      value={text(field.value)}
      onChange={(event) => field.setValue(event.currentTarget.value)}
    />
  );
}

export function DatePickerView({ props, statementId }: ComponentRenderProps) {
  const t = useLanguage();
  const id = useId();
  const label = text(props.label);
  const field = useStateField(statementId ?? id, props.value);
  return (
    <TextInput
      type="date"
      label={label ? <InlineText value={label} /> : undefined}
      aria-label={label || t({ en: 'Date', zh: '日期' })}
      min={text(props.min) || undefined}
      max={text(props.max) || undefined}
      value={text(field.value)}
      onChange={(event) => field.setValue(event.currentTarget.value)}
    />
  );
}

export function TimerView({ props, statementId }: ComponentRenderProps) {
  const t = useLanguage();
  const id = useId();
  const label = text(props.label) || t({ en: 'Timer', zh: '计时器' });
  const { value, setValue } = useStateField(statementId ?? id, props.seconds);
  const left = Math.max(0, Math.floor(finite(value, 0)));
  const [start, setStart] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const update = useRef(setValue);
  update.current = setValue;
  useEffect(() => {
    if (!running || left === 0) return;
    const timer = setTimeout(() => {
      update.current(left - 1);
      if (left === 1) setRunning(false);
    }, 1_000);
    return () => clearTimeout(timer);
  }, [left, running]);
  const clock = [Math.floor(left / 60), left % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
  return (
    <Group gap="xs">
      <Text role="timer" aria-label={label}>
        <InlineText value={label} /> · {clock}
      </Text>
      <Button
        size="compact-sm"
        variant="light"
        disabled={left === 0}
        onClick={() => {
          if (start == null) setStart(left);
          setRunning((previous) => !previous);
        }}
      >
        {running ? t({ en: 'Pause', zh: '暂停' }) : t({ en: 'Start', zh: '开始' })}
      </Button>
      <Button
        size="compact-sm"
        variant="subtle"
        disabled={start == null}
        onClick={() => {
          if (start != null) setValue(start);
          setRunning(false);
          setStart(null);
        }}
      >
        {t({ en: 'Reset', zh: '重置' })}
      </Button>
    </Group>
  );
}

export function StepPlayerView({ props, statementId }: ComponentRenderProps) {
  const t = useLanguage();
  const id = useId();
  const { value, setValue } = useStateField(statementId ?? id, props.index);
  const steps = rows(props.steps).slice(0, 32).map(text);
  const last = Math.max(0, steps.length - 1);
  const index = Math.max(0, Math.min(last, Math.trunc(finite(value, 0))));
  const [playing, setPlaying] = useState(false);
  const update = useRef(setValue);
  update.current = setValue;
  const interval = Math.max(400, Math.min(10_000, finite(props.intervalMs, 1_500)));
  useEffect(() => {
    if (!playing || index >= last) return;
    const timer = setTimeout(() => {
      update.current(index + 1);
      if (index + 1 === last) setPlaying(false);
    }, interval);
    return () => clearTimeout(timer);
  }, [index, interval, last, playing]);
  if (!steps.length) return null;
  const label = text(props.label) || t({ en: 'Worked example', zh: '分步演示' });
  const select = (next: number) => {
    setPlaying(false);
    setValue(next);
  };
  return (
    <Stack component="section" aria-label={label} gap={6}>
      <Text component="div" size="sm" aria-live="polite">
        <BlockText value={steps[index]} />
      </Text>
      <input
        type="range"
        min={0}
        max={last}
        value={index}
        aria-label={label}
        aria-valuetext={`${index + 1} / ${steps.length} · ${steps[index]}`}
        disabled={!last}
        onChange={(event) => select(event.currentTarget.valueAsNumber)}
      />
      <Group gap={6}>
        <Button
          size="compact-sm"
          variant="light"
          disabled={index <= 0}
          onClick={() => select(index - 1)}
        >
          {t({ en: 'Previous', zh: '上一步' })}
        </Button>
        <Button
          size="compact-sm"
          variant="light"
          disabled={!last}
          onClick={() => {
            if (!playing && index === last) setValue(0);
            setPlaying((previous) => !previous);
          }}
        >
          {playing ? t({ en: 'Pause', zh: '暂停' }) : t({ en: 'Play', zh: '播放' })}
        </Button>
        <Button
          size="compact-sm"
          variant="light"
          disabled={index >= last}
          onClick={() => select(index + 1)}
        >
          {t({ en: 'Next', zh: '下一步' })}
        </Button>
      </Group>
    </Stack>
  );
}

export function SwitcherView({ props, renderNode }: ComponentRenderProps) {
  const t = useLanguage();
  const views = rows(props.views)
    .slice(0, 12)
    .map(record)
    .filter((view) => text(view.id) && text(view.label));
  const [selected, setSelected] = useState(text(props.defaultView));
  const view = views.find((entry) => entry.id === selected) ?? views[0];
  if (!view) return null;
  return (
    <ArcTabs
      label={text(props.label) || t({ en: 'View', zh: '视图' })}
      active={text(view.id)}
      onChange={setSelected}
      tabs={views.map((entry) => ({
        id: text(entry.id),
        label: <InlineText value={entry.label} />,
      }))}
    >
      {views.map((entry) => (
        <TabView key={text(entry.id)} visible={view === entry}>
          {renderNode(entry.children)}
        </TabView>
      ))}
    </ArcTabs>
  );
}

function tableCell(row: Record<string, unknown>, key: string) {
  const value = Object.hasOwn(row, key) ? row[key] : undefined;
  return typeof value === 'boolean' ? String(value) : text(value);
}

export function TableView({ props }: ComponentRenderProps) {
  const t = useLanguage();
  const scrollBox = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);
  const columns = useMemo(
    () => rows(props.columns).slice(0, 16).map(record).filter((column) => text(column.key)),
    [props.columns],
  );
  const [sort, setSort] = useState<{ key: string; direction: 'ascending' | 'descending' }>();
  const active = props.sortable === true ? sort : undefined;
  const { records, numeric } = useMemo(() => {
    const data = rows(props.rows).slice(0, 100).map(record);
    // Keep alignment and sorting on the same numeric interpretation.
    const numeric = new Set(
      columns.map(({ key }) => text(key)).filter((key) => {
        const values = data.map((entry) => tableCell(entry, key)).filter((value) => value.trim());
        return values.length > 0 && values.every((value) => Number.isFinite(Number(value)));
      }),
    );
    if (active) {
      const { key, direction } = active;
      const sign = direction === 'ascending' ? 1 : -1;
      const isNumeric = numeric.has(key);
      data.sort((left, right) => {
        const a = tableCell(left, key);
        const b = tableCell(right, key);
        if (!a.trim() || !b.trim()) return Number(!a.trim()) - Number(!b.trim());
        return sign * (isNumeric ? Number(a) - Number(b) : collator.compare(a, b));
      });
    }
    return { records: data, numeric };
  }, [active, columns, props.rows]);
  useEffect(() => {
    const box = scrollBox.current;
    if (!box) return;
    const measure = () => setScrollable(box.scrollWidth > box.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    measure();
    return () => observer.disconnect();
  }, [columns.length]);
  if (!columns.length) return null;
  return (
    <div
      ref={scrollBox}
      className={styles.surfaceTableWrap}
      role={scrollable ? 'region' : undefined}
      aria-label={scrollable ? t({ en: 'Scrollable table', zh: '可横向滚动的表格' }) : undefined}
      tabIndex={scrollable ? 0 : undefined}
    >
      <Table className={styles.surfaceTable}>
        {text(props.caption) && (
          <caption>
            <InlineText value={props.caption} />
          </caption>
        )}
        <Table.Thead>
          <Table.Tr>
            {columns.map(({ key, label }) => {
              const name = text(key);
              return (
                <Table.Th
                  key={name}
                  scope="col"
                  data-numeric={numeric.has(name) || undefined}
                  aria-sort={active?.key === name ? active.direction : undefined}
                >
                  {props.sortable === true ? (
                    <UnstyledButton
                      onClick={() =>
                        setSort((previous) => ({
                          key: name,
                          direction:
                            previous?.key === name && previous.direction === 'ascending'
                              ? 'descending'
                              : 'ascending',
                        }))
                      }
                    >
                      <InlineText value={text(label) || name} />
                      {active?.key !== name ? (
                        <ChevronDownIcon size={14} aria-hidden />
                      ) : active.direction === 'ascending' ? (
                        <ArrowUpIcon size={14} aria-hidden />
                      ) : (
                        <ArrowDownIcon size={14} aria-hidden />
                      )}
                    </UnstyledButton>
                  ) : (
                    <InlineText value={text(label) || name} />
                  )}
                </Table.Th>
              );
            })}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {records.map((entry, index) => (
            <Table.Tr key={index}>
              {columns.map(({ key }) => {
                const name = text(key);
                return (
                  <Table.Td key={name} data-numeric={numeric.has(name) || undefined}>
                    <InlineText value={tableCell(entry, name)} />
                  </Table.Td>
                );
              })}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </div>
  );
}

export function MeterView({ props }: Pick<ComponentRenderProps, 'props'>) {
  const t = useLanguage();
  const min = finite(props.min, 0);
  const max = Math.max(min + Number.EPSILON, finite(props.max, 100));
  const value = finite(props.value, 0);
  const label = text(props.label) || t({ en: 'Meter', zh: '量表' });
  return (
    <Stack gap={4}>
      <Group justify="space-between">
        <Text size="sm">
          <InlineText value={label} />
        </Text>
        <Text size="xs" c="dimmed">
          {value} {text(props.unit)} · {min}–{max}
        </Text>
      </Group>
      <Progress
        aria-label={label}
        value={Math.min(100, Math.max(0, ((value - min) / (max - min || 1)) * 100))}
        size="sm"
      />
    </Stack>
  );
}

export function ComparisonView({ props }: ComponentRenderProps) {
  const items = rows(props.items).slice(0, 16).map(record);
  const max =
    Math.max(0, finite(props.scaleMax, 0), ...items.map((item) => finite(item.value, 0))) || 1;
  return (
    <Stack gap={8}>
      {items.map((item, index) => (
        <MeterView key={index} props={{ ...item, max, unit: props.unit }} />
      ))}
    </Stack>
  );
}

export function ImageView({ props }: ComponentRenderProps) {
  const source = normalizeIntelligentUiImageUrl(props.src);
  if (!source) return null;
  return (
    <figure className={styles.openUiImage}>
      <img
        src={source}
        alt={text(props.alt)}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
      />
      {text(props.caption) && (
        <Text component="figcaption" size="xs" c="dimmed">
          <InlineText value={props.caption} />
        </Text>
      )}
    </figure>
  );
}

export function LinkView({ props }: ComponentRenderProps) {
  try {
    const url = new URL(text(props.url));
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return (
      <Anchor href={url.href} target="_blank" rel="noopener noreferrer" size="sm">
        <InlineText value={text(props.text) || url.hostname} />
      </Anchor>
    );
  } catch {
    return null;
  }
}

export function FlashcardView({ props }: ComponentRenderProps) {
  const [flipped, setFlipped] = useState(false);
  return (
    <UnstyledButton
      className={styles.openUiFlashcard}
      aria-pressed={flipped}
      onClick={() => setFlipped((previous) => !previous)}
    >
      {text(props.label) && (
        <Text size="xs" c="dimmed">
          <InlineText value={props.label} />
        </Text>
      )}
      <Text size="sm">
        <InlineText value={flipped ? props.back : props.front} />
      </Text>
    </UnstyledButton>
  );
}

export function PhysicsView({
  props,
  scene,
}: ComponentRenderProps & { scene: 'rayleigh' | 'projectile' }) {
  const t = useLanguage();
  const parameters =
    scene === 'rayleigh'
      ? {
          separation: finite(props.separation, 2.4),
          wavelength: finite(props.wavelength, 550),
          aperture: finite(props.aperture, 100),
        }
      : {
          speed: finite(props.speed, 20),
          angle: finite(props.angle, 45),
          gravity: finite(props.gravity, 9.81),
        };
  return (
    <Suspense
      fallback={
        <FigureStatus>{t({ en: 'Preparing simulation…', zh: '正在准备模拟…' })}</FigureStatus>
      }
    >
      <Simulation
        source={{ kind: 'physics', scene, parameters }}
        title={text(props.title) || undefined}
      />
    </Suspense>
  );
}
