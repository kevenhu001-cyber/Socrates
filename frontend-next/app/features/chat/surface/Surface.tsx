import {
  Box, Button, Divider, Group, Progress, SimpleGrid, Slider, Stack, Switch, Table, Tabs, Text,
} from '@mantine/core';
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  initialStateForNodes, parseIntelligentUiRecords,
  type IntelligentUiNode, type IntelligentUiState,
} from '@socrates/core/intelligentUi';
import { useLanguage } from '../../../lib/language';
import styles from '../chat.module.css';
import Visualization from '../viz/Visualization';
import Learning from './Learning';
import {
  asNumber, asText, childMap, executeAction, isRecord, mergeDefaults, resolve, setBoundValue,
  type RenderContext, type UiAction,
} from './runtime';

import { RichText } from '../Markdown';
import { PendingFigure } from '../PendingFigure';

const Simulation = lazy(() => import('./Simulation'));
const OpenProgram = lazy(() => import('./OpenProgram'));

function surfaceNodes(source: string): IntelligentUiNode[] {
  const text = String(source || '').trim();
  if (!text) return [];
  return parseIntelligentUiRecords(text);
}

function Unsupported({ node }: { node: IntelligentUiNode }) {
  const t = useLanguage();
  return <Box className={styles.surfaceUnsupported} role="note">
    {t({
      en: `This "${String(node.type)}" component needs a renderer this build does not ship yet.`,
      zh: `「${String(node.type)}」组件需要当前版本尚未包含的渲染器。`,
    })}
  </Box>;
}

function SurfaceText({ text }: { text: string }) {
  return <div className={styles.surfaceText}><RichText text={text} /></div>;
}

function Metric({ node, context }: { node: IntelligentUiNode; context: RenderContext }) {
  const label = asText(resolve(node.label, context));
  const value = asText(resolve(node.value, context));
  const prefix = asText(resolve(node.prefix, context));
  const suffix = asText(resolve(node.suffix, context));
  const delta = asText(resolve(node.delta, context));
  const trend = typeof node.trend === 'string' ? node.trend : delta.startsWith('-') ? 'down' : 'up';
  return <Box className={styles.surfaceMetric}>
    {label && <Text className={styles.surfaceMetricLabel}><RichText inline text={label} /></Text>}
    <Text className={styles.surfaceMetricValue}
      data-highlight={node.highlight === true || undefined}><RichText inline text={prefix + value + suffix} /></Text>
    {delta && <Text size="xs" c={trend === 'down' ? 'red' : trend === 'flat' ? 'dimmed' : 'teal'}>
      {trend === 'down' ? '↓' : trend === 'flat' ? '→' : '↑'} {delta}
    </Text>}
  </Box>;
}

function MarkdownSafeTable({ node, context }: { node: IntelligentUiNode; context: RenderContext }) {
  const t = useLanguage();
  const columns = Array.isArray(node.columns) ? node.columns.slice(0, 8) : [];
  const rows = Array.isArray(node.rows) ? node.rows.slice(0, 24) : [];
  const normalized = columns.map((column, index) => {
    if (typeof column === 'string') return { key: column, label: column };
    if (isRecord(column)) {
      const key = typeof column.key === 'string' ? column.key : `col-${index}`;
      return { key, label: asText(resolve(column.label ?? key, context)) };
    }
    return { key: `col-${index}`, label: '' };
  });
  if (!normalized.length) return null;
  if (!rows.length) return <Text size="sm" c="dimmed">{t({ en: 'No data', zh: '暂无数据' })}</Text>;
  /* Hairline row rules only: no outer box, no zebra stripes. A purely
     numeric cell past the first column reads as a number, so it aligns to
     the end edge in tabular figures instead of starting ragged. */
  const numericCell = (value: string) => /^-?[\d][\d.,]*%?$/.test(value.trim());
  return <div className={styles.surfaceTableWrap}>
    <Table className={styles.surfaceTable}>
      <Table.Thead><Table.Tr>
        {normalized.map((column) => <Table.Th key={column.key}><RichText inline text={column.label} /></Table.Th>)}
      </Table.Tr></Table.Thead>
      <Table.Tbody>
        {rows.map((row, rowIndex) => {
          const record = isRecord(row) ? row : {};
          return <Table.Tr key={`row-${rowIndex}`}>
            {normalized.map((column, columnIndex) => {
              const value = asText(resolve(record[column.key], context));
              return <Table.Td key={column.key}
                data-numeric={columnIndex > 0 && numericCell(value) || undefined}>
                <RichText inline text={value} />
              </Table.Td>;
            })}
          </Table.Tr>;
        })}
      </Table.Tbody>
    </Table>
  </div>;
}

/** Bar/line/pie over the legacy `points` shape. A `chart` node that carries
 *  the full `template`/`payload` contract is routed to the native
 *  visualization renderer instead. */
function PointsChart({ node, context }: { node: IntelligentUiNode; context: RenderContext }) {
  const points = Array.isArray(node.points) ? node.points.slice(0, 24) : [];
  const series = points.flatMap((point) => {
    if (!isRecord(point)) return [];
    const value = asNumber(resolve(point.value, context), Number.NaN);
    if (!Number.isFinite(value)) return [];
    return [{ label: asText(resolve(point.label, context)), value }];
  });
  if (!series.length) return null;
  const max = Math.max(...series.map((point) => Math.abs(point.value)), 1);
  const width = 320;
  const height = 140;
  const step = width / series.length;
  return <Box className={styles.surfaceChart} role="img"
    aria-label={asText(resolve(node.title ?? node.caption, context)) || undefined}>
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" width="100%" height={height}>
      {series.map((point, index) => {
        const barHeight = Math.max(2, (Math.abs(point.value) / max) * (height - 24));
        return <rect key={`${point.label}-${index}`} x={index * step + step * 0.15}
          y={height - barHeight} width={step * 0.7} height={barHeight} rx={4}
          fill="var(--sc-brand-fill, #4baffb)" />;
      })}
    </svg>
    <Group gap={8} wrap="wrap" className={styles.surfaceChartLabels}>
      {series.map((point, index) => <Text key={`${point.label}-${index}`} size="xs" c="dimmed">
        {point.label || index + 1} {point.value}
      </Text>)}
    </Group>
  </Box>;
}

/* A bound widget's payload carries live references: {state}/{op} expression
   records, and "{key}" placeholders inside expression strings (for example
   "sin(x*{k})" under a slider bound to k). Resolve both against surface
   state so the chart, its annotations and the readouts move together — the
   composition a model emits is the widget, not a picture of one. Strings
   without a matching state key pass through untouched. */
function resolvePayloadValue(value: unknown, context: RenderContext): unknown {
  if (Array.isArray(value)) return value.map((item) => resolvePayloadValue(item, context));
  if (isRecord(value)) {
    const keys = Object.keys(value);
    const isReference =
      (typeof value.state === 'string' && keys.length <= 2) || typeof value.op === 'string';
    if (isReference) return resolve(value, context);
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) out[key] = resolvePayloadValue(entry, context);
    return out;
  }
  if (typeof value === 'string' && value.includes('{')) {
    return value.replace(/\{([A-Za-z0-9._:-]+)\}/g, (whole, key: string) => {
      const bound = context.state[key];
      return bound == null ? whole : String(bound);
    });
  }
  return value;
}

/** `visualization` (and a `chart` that carries the full contract) hands its
 *  spec to the native renderer. The legacy `points` shape stays on the local
 *  SVG bar chart below. */
function VisualizationNode({ node, context }: { node: IntelligentUiNode; context: RenderContext }) {
  const title = asText(resolve(node.title, context));
  const template = typeof node.template === 'string' ? node.template
    : typeof node.kind === 'string' ? node.kind : '';
  const rawPayload = isRecord(node.payload) ? node.payload : null;
  /* Memoised by value: an unrelated control ticking must not re-spec (and
     re-animate) a static chart in the same panel. */
  const payloadKey = JSON.stringify(rawPayload ? resolvePayloadValue(rawPayload, context) : null);
  const payload = useMemo(() => JSON.parse(payloadKey) as Record<string, unknown> | null, [payloadKey]);
  if (!template || !payload) return null;
  const summary = typeof node.accessibilitySummary === 'string' ? node.accessibilitySummary
    : typeof node.summary === 'string' ? node.summary : undefined;
  const caption = asText(resolve(node.caption, context));
  return <Visualization template={template} title={title} payload={payload}
    caption={caption || undefined} accessibilitySummary={summary} />;
}

function Steps({ node, context }: { node: IntelligentUiNode; context: RenderContext }) {
  const bind = typeof node.bind === 'string' ? node.bind : '';
  const current = Math.max(0, Math.round(asNumber(resolve(node.current, context), 0)));
  const items = Array.isArray(node.items) ? node.items.filter(isRecord) : [];
  if (!items.length) return null;
  return <ol className={styles.surfaceSteps}>
    {items.map((item, index) => {
      const title = asText(resolve(item.title ?? item.label, context)) || `Step ${index + 1}`;
      const description = asText(resolve(item.description ?? item.detail, context));
      const status = typeof item.status === 'string'
        ? item.status.toLowerCase()
        : index < current ? 'completed' : index === current ? 'current' : 'upcoming';
      return <li key={String(item.id ?? index)} data-status={status}>
        <button type="button" disabled={!bind} onClick={() => bind && setBoundValue(context, bind, index)}>
          <span className={styles.surfaceStepIndex}>{status === 'completed' ? '✓' : index + 1}</span>
          <span>
            <span className={styles.surfaceStepTitle}><RichText inline text={title} /></span>
            {description && <span className={styles.surfaceStepDetail}><RichText inline text={description} /></span>}
          </span>
        </button>
      </li>;
    })}
  </ol>;
}

function Accordion({ node, context }: { node: IntelligentUiNode; context: RenderContext }) {
  const items = (Array.isArray(node.items) ? node.items.filter(isRecord) : []).map((item, index) => ({
    id: String(item.id ?? index),
    title: asText(resolve(item.title ?? item.label, context)) || `Section ${index + 1}`,
    content: asText(resolve(item.content ?? item.text ?? item.description, context)),
    open: Boolean(item.defaultOpen ?? item.open ?? index === 0),
  }));
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set(items.filter((item) => item.open).map((item) => item.id)));
  if (!items.length) return null;
  return <div className={styles.surfaceAccordion}>
    {items.map((item) => {
      const open = openIds.has(item.id);
      return <div key={item.id} className={styles.surfaceAccordionItem}>
        <button type="button" aria-expanded={open} onClick={() => setOpenIds((previous) => {
          const next = new Set(previous);
          if (next.has(item.id)) next.delete(item.id); else next.add(item.id);
          return next;
        })}>
          <RichText inline text={item.title} />
        </button>
        {open && item.content && <div className={styles.surfaceAccordionBody}><RichText text={item.content} /></div>}
      </div>;
    })}
  </div>;
}

function ImageNode({ node, context }: { node: IntelligentUiNode; context: RenderContext }) {
  const src = asText(resolve(node.src ?? node.url, context));
  const alt = asText(resolve(node.alt ?? node.imageAlt, context));
  const caption = asText(resolve(node.caption, context));
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  const safe = /^(https?:\/\/|\/)/i.test(src);
  if (!safe) return null;
  return <figure className={styles.surfaceImage}>
    <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />
    {caption && <figcaption><RichText inline text={caption} /></figcaption>}
  </figure>;
}

function Node({ node, context }: { node: IntelligentUiNode; context: RenderContext }) {
  const t = useLanguage();
  const kids = context.children.get(node.id) || [];
  switch (node.type) {
    case 'demonstration':
    case 'physics':
      return <Suspense fallback={<PendingFigure />}><Simulation node={node} /></Suspense>;
    case 'openui':
      return <Suspense fallback={<PendingFigure />}><OpenProgram key={String(node.source)} source={String(node.source ?? '')} /></Suspense>;
    case 'tabs': {
      const tabs = Array.isArray(node.tabs) ? node.tabs.filter(isRecord) : [];
      const bind = typeof node.bind === 'string' ? node.bind : '';
      const active = tabs.find(tab => tab.id === context.state[bind]) ?? tabs[0];
      if (!active) return null;
      return <Tabs defaultValue={String(active.id)} value={bind ? String(active.id) : undefined}
        onChange={value => { if (value && bind) setBoundValue(context, bind, value); }}>
        <Tabs.List>{tabs.map(tab => <Tabs.Tab key={String(tab.id)} value={String(tab.id)}>
          <RichText inline text={asText(resolve(tab.label ?? tab.id, context))} />
        </Tabs.Tab>)}</Tabs.List>
        {tabs.map(tab => <Tabs.Panel key={String(tab.id)} value={String(tab.id)} pt="xs">
          {kids.filter(child => child.tab === tab.id).map(child => <Node key={child.id} node={child} context={context} />)}
        </Tabs.Panel>)}
      </Tabs>;
    }
    case 'image-gallery': {
      const images = Array.isArray(node.images) ? node.images : [];
      return <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="xs">{images.map((item, i) =>
        <ImageNode key={i} context={context} node={{ ...(isRecord(item) ? item : { src: item }), id: String(i), type: 'image' }} />)}
      </SimpleGrid>;
    }
    case 'entity': {
      const fields = Array.isArray(node.fields) ? node.fields.filter(isRecord) : [];
      return <Stack gap="xs">
        <ImageNode node={{ ...node, src: node.image }} context={context} />
        <strong><RichText inline text={asText(resolve(node.title, context))} /></strong>
        <RichText text={asText(resolve(node.subtitle, context))} />
        <RichText text={asText(resolve(node.description, context))} />
        {fields.map((item, i) => <Group key={i} justify="space-between">
          <RichText inline text={asText(resolve(item.label, context))} />
          <RichText inline text={asText(resolve(item.value, context))} />
        </Group>)}
        {kids.map(child => <Node key={child.id} node={child} context={context} />)}
        {!!node.action && <Node node={{ ...node, type: 'button', label: node.actionLabel }} context={context} />}
      </Stack>;
    }
    case 'panel': {
      const title = asText(resolve(node.title, context));
      const description = asText(resolve(node.description, context));
      const primary = kids.filter((child) => child.type === 'button');
      /* A run of metrics is one stat strip across the column; stacking them
         full-width turned every value into its own slab. Everything else
         keeps its own row in document order. */
      const blocks: ReactNode[] = [];
      let metricRun: IntelligentUiNode[] = [];
      const flushMetrics = () => {
        if (!metricRun.length) return;
        const run = metricRun;
        metricRun = [];
        blocks.push(<div key={`metrics-${run[0].id}`} className={styles.surfaceMetricRow}>
          {run.map((child) => <Node key={child.id} node={child} context={context} />)}
        </div>);
      };
      /* Bound readouts sit beside the heading, above the figure. */
      const badges = kids.filter((child) => child.type === 'badge');
      const hasViz = kids.some((child) => child.type === 'visualization' || child.type === 'chart');
      const showHeadTitles = Boolean(title || description);
      for (const child of kids) {
        if (primary.includes(child) || child.type === 'badge') continue;
        if (child.type === 'metric') { metricRun.push(child); continue; }
        flushMetrics();
        blocks.push(<Node key={child.id} node={child} context={context} />);
      }
      flushMetrics();
      return <Box className={`${styles.surfacePanel}${hasViz ? ` ${styles.surfacePanelWidget}` : ''}`}>
        {(showHeadTitles || badges.length > 0) && <div className={styles.surfacePanelHead}>
          <div className={styles.surfacePanelHeadText}>
            {showHeadTitles && title && <Text className={styles.surfacePanelTitle}><RichText inline text={title} /></Text>}
            {showHeadTitles && description && <Text size="sm" c="dimmed"><RichText inline text={description} /></Text>}
          </div>
          {badges.length > 0 && <div className={styles.surfacePanelChips}>
            {badges.map((child) => <Node key={child.id} node={child} context={context} />)}
          </div>}
        </div>}
        <Stack gap={12}>{blocks}</Stack>
        {primary.length > 0 && <Group gap={6} mt="sm">
          {primary.map((child) => <Node key={child.id} node={child} context={context} />)}
        </Group>}
      </Box>;
    }
    case 'stack':
      return <Stack gap={10}>{kids.map((child) => <Node key={child.id} node={child} context={context} />)}</Stack>;
    case 'grid':
      return <SimpleGrid cols={{ base: 1, sm: Math.min(4, Math.max(1, Math.round(asNumber(resolve(node.columns, context), 2)))) }} spacing={10}>
        {kids.map((child) => <Node key={child.id} node={child} context={context} />)}
      </SimpleGrid>;
    case 'text':
      return <SurfaceText text={asText(resolve(node.text ?? node.value, context))} />;
    case 'divider':
      return <Divider />;
    case 'metric':
      return <Metric node={node} context={context} />;
    case 'progress': {
      const max = Math.max(1, asNumber(resolve(node.max, context), 100));
      const value = Math.max(0, Math.min(max, asNumber(resolve(node.value, context), 0)));
      const label = asText(resolve(node.label, context));
      return <Box className={styles.surfaceProgress}>
        {label && <Group justify="space-between"><Text size="xs" c="dimmed"><RichText inline text={label} /></Text>
          <Text size="xs" c="dimmed">{asText(resolve(node.displayValue, context)) || `${Math.round((value / max) * 100)}%`}</Text>
        </Group>}
        <Progress value={(value / max) * 100} size="sm" radius="xl" />
      </Box>;
    }
    case 'callout': {
      const title = asText(resolve(node.title, context));
      const text = asText(resolve(node.text, context));
      const tone = typeof node.tone === 'string' ? node.tone : 'neutral';
      return <Box className={styles.surfaceCallout} data-tone={tone} role="note">
        {title && <div className={styles.surfaceCalloutTitle}><RichText inline text={title} /></div>}
        {text && <div className={styles.surfaceCalloutText}><RichText text={text} /></div>}
        {kids.map((child) => <Node key={child.id} node={child} context={context} />)}
      </Box>;
    }
    case 'badge': {
      const tone = typeof node.tone === 'string' ? node.tone : undefined;
      return <span className={styles.surfaceBadge} data-tone={tone}>
        <RichText inline text={asText(resolve(node.label ?? node.text, context))} />
      </span>;
    }
    case 'slider': {
      const bind = typeof node.bind === 'string' ? node.bind : '';
      const min = asNumber(resolve(node.min, context), 0);
      const max = Math.max(min, asNumber(resolve(node.max, context), 100));
      const step = Math.max(Number.EPSILON, asNumber(resolve(node.step, context), 1));
      const value = Math.max(min, Math.min(max, asNumber(context.state[bind], min)));
      const label = asText(resolve(node.label, context));
      const display = asText(resolve(node.displayValue, context)) || String(value);
      const tick = (entry: number) => String(Math.round(entry * 100) / 100);
      const mid = min + (max - min) / 2;
      return <Box className={styles.surfaceControl}>
        <Group justify="space-between" gap={8} align="baseline">
          <Text className={styles.surfaceControlLabel}><RichText inline text={label} /></Text>
          <Text className={styles.surfaceControlValue}><RichText inline text={display} /></Text>
        </Group>
        <Slider min={min} max={max} step={step} value={value} radius="xl" label={null}
          marks={[{ value: min, label: tick(min) }, { value: mid, label: tick(mid) }, { value: max, label: tick(max) }]}
          thumbLabel={label || t({ en: 'Value', zh: '数值' })}
          onChange={(next) => bind && setBoundValue(context, bind, next)} />
      </Box>;
    }
    case 'choice': {
      const bind = typeof node.bind === 'string' ? node.bind : '';
      const label = asText(resolve(node.label, context));
      const options = (Array.isArray(node.options) ? node.options : []).filter(isRecord).slice(0, 8);
      return <Box className={styles.surfaceControl}>
        {label && <Text size="xs" c="dimmed"><RichText inline text={label} /></Text>}
        <Group gap={6} mt={6}>
          {options.map((option, index) => {
            const optionValue = resolve(option.value, context);
            const selected = context.state[bind] === optionValue;
            return <Button key={`${node.id}-${index}`} size="compact-sm" radius="xl"
              variant={selected ? 'filled' : 'default'} aria-pressed={selected}
              onClick={() => bind && setBoundValue(context, bind, optionValue)}>
              <RichText inline text={asText(resolve(option.label ?? option.value, context))} />
            </Button>;
          })}
        </Group>
      </Box>;
    }
    case 'toggle': {
      const bind = typeof node.bind === 'string' ? node.bind : '';
      const label = asText(resolve(node.label, context));
      const description = asText(resolve(node.description, context));
      const bound = context.state[bind];
      const checked = typeof bound === 'boolean' ? bound : node.checked === true;
      return <Group justify="space-between" align="flex-start" gap={12} wrap="nowrap">
        <div>
          {label && <Text size="sm"><RichText inline text={label} /></Text>}
          {description && <Text size="xs" c="dimmed"><RichText inline text={description} /></Text>}
        </div>
        <Switch checked={checked} aria-label={label || t({ en: 'Toggle', zh: '开关' })}
          onChange={(event) => bind && setBoundValue(context, bind, event.currentTarget.checked)} />
      </Group>;
    }
    case 'button': {
      const label = asText(resolve(node.label, context));
      const action = isRecord(node.action) ? (node.action as UiAction) : null;
      if (!label || !action) return null;
      return <Button size="compact-sm" radius="xl"
        variant={node.primary === true ? 'filled' : 'default'}
        onClick={() => executeAction(action, context)}><RichText inline text={label} /></Button>;
    }
    case 'table': return <MarkdownSafeTable node={node} context={context} />;
    case 'steps': return <Steps node={node} context={context} />;
    case 'accordion': return <Accordion node={node} context={context} />;
    case 'image': return <ImageNode node={node} context={context} />;
    case 'visualization': return <VisualizationNode node={node} context={context} />;
    case 'learning': return <Learning node={node} />;
    case 'chart':
      return typeof node.template === 'string' && isRecord(node.payload)
        ? <VisualizationNode node={node} context={context} />
        : <PointsChart node={node} context={context} />;
    default: return <Unsupported node={node} />;
  }
}

// Retain local controls across virtual row remounts, without writing chat
// content to disk or sharing values between different messages.
const controls = new Map<string, IntelligentUiState>();

export default function Surface({ source, title, storageKey }: { source: string; title?: string; storageKey?: string }) {
  const t = useLanguage();
  const nodes = useMemo(() => surfaceNodes(source), [source]);
  const defaults = useMemo(() => initialStateForNodes(nodes), [nodes]);
  const children = useMemo(() => childMap(nodes), [nodes]);
  const [state, setState] = useState<IntelligentUiState>(() =>
    storageKey ? { ...defaults, ...controls.get(storageKey) } : defaults);
  useEffect(() => {
    if (!storageKey) return;
    controls.delete(storageKey);
    controls.set(storageKey, state);
    if (controls.size > 80) controls.delete(controls.keys().next().value!);
  }, [state, storageKey]);
  const [seenDefaults, setSeenDefaults] = useState(defaults);
  if (seenDefaults !== defaults) {
    setSeenDefaults(defaults);
    setState((previous) => mergeDefaults(previous, defaults));
  }
  const roots = nodes.filter((node) => !node.parent);
  if (!roots.length) return <Box className={styles.surfaceUnsupported} role="status">
    {t({ en: 'This component could not be displayed.', zh: '该组件无法显示。' })}
  </Box>;
  const context: RenderContext = {
    state,
    setState,
    children,
    readOnly: false,
    surfaceRootId: roots.length === 1 && roots[0].type === 'panel' ? roots[0].id : undefined,
  };
  return <section className={styles.surface} data-surface
    aria-label={title || t({ en: 'Interactive result', zh: '交互结果' })}>
    <Stack gap={10}>
      {roots.map((node) => <Node key={node.id} node={node} context={context} />)}
    </Stack>
  </section>;
}
