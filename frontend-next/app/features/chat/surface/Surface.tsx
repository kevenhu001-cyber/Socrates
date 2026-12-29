import { Button as HeroButton } from '@heroui/react/button';
import { Separator } from '@heroui/react/separator';
import { Typography } from '@heroui/react/typography';
import { ProgramContext, ProgramState } from './programState';
import { Table } from '@heroui/react/table';
import { Progress } from '../../../ui/Status';
import { Button } from '@heroui/react/button';
import { Switch } from '../../../ui/ChoiceControls';

import {
  CheckIcon,
  ChevronDownIcon,
  CodeIcon,
  CopyIcon,
  ExternalLinkIcon,
  UndoIcon,
} from '../../../ui/icons';
import { useCopyFeedback } from '../../../lib/clipboard';
import { Modal } from '../../../ui/Modal';
import {
  Component,
  lazy,
  memo,
  useDeferredValue,
  Suspense,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  initialStateForNodes,
  isSafeIntelligentUiStateKey,
  normalizeIntelligentUiImageUrl,
  normalizeIntelligentUiTone,
  parseIntelligentUiRecords,
  resolveIntelligentUiValue,
  type IntelligentUiNode,
  type IntelligentUiNodeType,
  type IntelligentUiState,
} from '@socrates/core/intelligentUi';
import { bindFunctionExpression, bindingKey } from '@socrates/core/visualizationNormalize';
import { useLanguage } from '../../../lib/language';
import { TranscriptReadOnlyContext } from '../sessionContext';
import styles from '../chat.module.css';
import { ArcTabs, TabView } from './arc/ArcTabs';
import Visualization from '../viz/Visualization';
import Learning from './Learning';
import { ResultTable } from './ResultTable';
import SurfaceSlider from './SurfaceSlider';
import { ExpandableSurface } from './ExpandableSurface';
import OpenUiView from './openui/OpenUiView';
import { publishWidgetContext, unpublishWidgetContext } from './widgetContext';
import {
  asNumber,
  asText,
  childMap,
  dispatchPrompt,
  executeAction,
  isRecord,
  mergeDefaults,
  resolve,
  resolveVisible,
  setBoundValue,
  type RenderContext,
  type UiAction,
} from './runtime';
import { RichText } from '../RichText';

/**
 * Renders an intelligent UI surface (`render_intelligent_ui` nodes).
 *
 * The node vocabulary is shared with the legacy client through
 * `@socrates/core/intelligentUi`: parsing, validation and value resolution are
 * the same code, so the two clients cannot disagree about a document. The
 * component set covers the server-exposed primitives: control panels,
 * metrics, tables, steps, tabbed content, entity and gallery media, prose,
 * learning cards, the native `visualization` card and bounded declarative
 * `openui` programs — plus the `physics`/`demonstration` simulations, whose
 * shared compiler runs in a dedicated worker so the main thread only lays
 * out pre-sampled frames. Unsupported future node types still render an
 * explicit placeholder: a surface never silently disappears.
 */

const Program = lazy(() => import('./Program'));
const Simulation = lazy(() => import('./simulation/Simulation'));
const NO_TOOLS: ReadonlyArray<unknown> = [];
const EXPANDABLE_NODE_TYPES = new Set<IntelligentUiNodeType>([
  'chart',
  'demonstration',
  'entity',
  'image-gallery',
  'openui',
  'physics',
  'table',
  'tabs',
  'visualization',
]);

function surfaceNodes(source: string): IntelligentUiNode[] {
  const text = String(source || '').trim();
  if (!text) return [];
  return parseIntelligentUiRecords(text);
}

function contextText(value: unknown, length = 80) {
  const text = asText(value).replace(/\s+/g, ' ').trim();
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

function controlValueText(
  node: IntelligentUiNode,
  value: unknown,
  resolution: { state: IntelligentUiState; tools: ReadonlyArray<unknown> },
) {
  if (node.type === 'choice' && Array.isArray(node.options)) {
    for (const option of node.options.filter(isRecord)) {
      if (Object.is(resolveIntelligentUiValue(option.value, resolution), value))
        return contextText(resolveIntelligentUiValue(option.label ?? option.value, resolution));
    }
  }
  if (node.type === 'tabs' && Array.isArray(node.tabs)) {
    for (const tab of node.tabs.filter(isRecord)) {
      if (tab.id === value)
        return contextText(resolveIntelligentUiValue(tab.label ?? tab.id, resolution));
    }
  }
  if (node.type === 'steps' && typeof value === 'number' && Array.isArray(node.items)) {
    const item = node.items.filter(isRecord)[Math.max(0, Math.round(value))];
    if (item) return contextText(resolveIntelligentUiValue(item.title ?? item.label, resolution));
  }
  const suffix = contextText(resolveIntelligentUiValue(node.suffix, resolution), 16);
  const text = contextText(value);
  return suffix && text ? `${text} ${suffix}` : text;
}

function tabViewStateKey(id: string) {
  return `tab:${id}`;
}

type StateResolution = { state: IntelligentUiState; tools: ReadonlyArray<unknown> };

function tabIds(node: IntelligentUiNode): string[] {
  if (!Array.isArray(node.tabs)) return [];
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const rawTab of node.tabs.slice(0, 8)) {
    if (!isRecord(rawTab)) continue;
    const id = typeof rawTab.id === 'string' ? rawTab.id.trim() : '';
    if (!isSafeIntelligentUiStateKey(id) || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

function selectedTabId(
  node: IntelligentUiNode,
  resolution: StateResolution,
  viewState: IntelligentUiState,
) {
  const ids = tabIds(node);
  if (!ids.length) return '';
  const bind =
    typeof node.bind === 'string' && isSafeIntelligentUiStateKey(node.bind) ? node.bind : '';
  const candidate = bind
    ? asText(resolution.state[bind])
    : asText(viewState[tabViewStateKey(node.id)]);
  return ids.includes(candidate) ? candidate : ids[0];
}

/* Unbound tab navigation is a report of what the reader is looking at, not a
   durable document value. Once a nested group leaves the active tab path (or
   a `when` boundary hides it), its stored selection must leave the context too. */
function visibleInCurrentView(
  node: IntelligentUiNode,
  nodesById: ReadonlyMap<string, IntelligentUiNode>,
  resolution: StateResolution,
  viewState: IntelligentUiState,
) {
  let current: IntelligentUiNode | undefined = node;
  const seen = new Set<string>();
  while (current) {
    if (seen.has(current.id)) return false;
    seen.add(current.id);
    if ('when' in current && !resolveIntelligentUiValue(current.when, resolution)) return false;
    const parentId = typeof current.parent === 'string' ? current.parent : '';
    if (!parentId) return true;
    const parent = nodesById.get(parentId);
    if (!parent) return false;
    if (parent.type === 'tabs') {
      const tab = typeof current.tab === 'string' ? current.tab : '';
      if (tab && tab !== selectedTabId(parent, resolution, viewState)) return false;
    }
    current = parent;
  }
  return true;
}

function widgetDetails(
  nodes: ReadonlyArray<IntelligentUiNode>,
  nodesById: ReadonlyMap<string, IntelligentUiNode>,
  state: IntelligentUiState,
  defaults: IntelligentUiState,
  tools: ReadonlyArray<unknown>,
  viewState: IntelligentUiState,
) {
  const resolution = { state, tools };
  const seen = new Set<string>();
  const parts: string[] = [];
  let omitted = 0;
  for (const node of nodes) {
    const bind = typeof node.bind === 'string' ? node.bind : '';
    let key: string;
    let current: unknown;
    if (bind && bind in state && !Object.is(state[bind], defaults[bind])) {
      key = bind;
      current = state[bind];
    } else if (
      !bind &&
      node.type === 'tabs' &&
      tabViewStateKey(node.id) in viewState &&
      visibleInCurrentView(node, nodesById, resolution, viewState)
    ) {
      key = tabViewStateKey(node.id);
      current = viewState[key];
    } else {
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    if (parts.length >= 6) {
      omitted += 1;
      continue;
    }
    const label =
      contextText(resolveIntelligentUiValue(node.label ?? node.title, resolution), 52) || key;
    const value = controlValueText(node, current, resolution);
    if (value) parts.push(`${label}: ${value}`);
  }
  if (omitted) parts.push(`+${omitted} more changed controls`);
  return parts.join('; ');
}

function serializedKey(value: unknown, prefix: string) {
  try {
    const serialized = JSON.stringify(value);
    if (serialized) return `${prefix}:${serialized}`;
  } catch {
    // empty-catch: intentional — fall through to the type-tagged representation below.
  }
  return `${prefix}:${typeof value}`;
}

/** Content-derived keys move with the row they describe; an occurrence suffix
 *  only disambiguates rows that are indistinguishable to the renderer. */
function stableContentKeys(values: readonly unknown[], prefix: string) {
  const seen = new Map<string, number>();
  return values.map((value) => {
    const base = serializedKey(value, prefix);
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    return occurrence ? `${base}#${occurrence}` : base;
  });
}

function explicitKey(value: unknown, fallback: string) {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : fallback;
}

function metricTrend(nodeTrend: unknown, delta: string) {
  if (typeof nodeTrend === 'string') return nodeTrend;
  return delta.startsWith('-') ? 'down' : 'up';
}

function metricTrendColor(trend: string) {
  if (trend === 'down') return 'red';
  if (trend === 'flat') return 'dimmed';
  return 'teal';
}

function metricTrendGlyph(trend: string) {
  if (trend === 'down') return '↓';
  if (trend === 'flat') return '→';
  return '↑';
}

function Unsupported({ node }: Readonly<{ node: IntelligentUiNode }>) {
  const t = useLanguage();
  return (
    <div className={styles.surfaceUnsupported} role="note">
      {t({
        en: `This "${String(node.type)}" component needs a renderer this build does not ship yet.`,
        zh: `「${String(node.type)}」组件需要当前版本尚未包含的渲染器。`,
      })}
    </div>
  );
}

function SurfaceText({ text }: Readonly<{ text: string }>) {
  /* Surface prose is plain text with optional $$…$$ display math; the markdown
     renderer owns the formatting, so a paragraph node stays a paragraph. */
  return (
    <div className={styles.surfaceText}>
      <RichText text={text} />
    </div>
  );
}

function Metric({ node, context }: Readonly<{ node: IntelligentUiNode; context: RenderContext }>) {
  const label = asText(resolve(node.label, context));
  const value = asText(resolve(node.value, context));
  const prefix = asText(resolve(node.prefix, context));
  const suffix = asText(resolve(node.suffix, context));
  const delta = asText(resolve(node.delta, context));
  const trend = metricTrend(node.trend, delta);
  return (
    <div className={styles.surfaceMetric}>
      {label && (
        <Typography.Paragraph className={styles.surfaceMetricLabel}>
          <RichText inline text={label} />
        </Typography.Paragraph>
      )}
      <Typography.Paragraph
        className={styles.surfaceMetricValue}
        data-highlight={node.highlight === true || undefined}
      >
        <RichText inline text={prefix + value + suffix} />
      </Typography.Paragraph>
      {delta && (
        <Typography.Paragraph size="xs" style={{ color: metricTrendColor(trend) }}>
          {metricTrendGlyph(trend)} {delta}
        </Typography.Paragraph>
      )}
    </div>
  );
}

function MarkdownSafeTable({
  node,
  context,
}: Readonly<{ node: IntelligentUiNode; context: RenderContext }>) {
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
  if (!rows.length)
    return (
      <Typography.Paragraph size="sm" color="muted">
        {t({ en: 'No data', zh: '暂无数据' })}
      </Typography.Paragraph>
    );
  // Align the entire column, including its header. Mixed labels stay left-aligned.
  const cells = rows.map((row) =>
    normalized.map(({ key }) => asText(resolve(isRecord(row) ? row[key] : undefined, context))),
  );
  const numeric = normalized.map((_, index) => {
    const values = cells.map((row) => row[index].trim()).filter(Boolean);
    return index > 0 && values.length > 0 && values.every((value) => /^-?\d[\d.,]*%?$/.test(value));
  });
  const rowKeys = stableContentKeys(rows, `${node.id}-row`);
  return (
    <ResultTable
      rows={cells}
      renderRow={(row, rowIndex) => (
        <Table.Row key={rowKeys[rowIndex]}>
          {row.map((value, index) => (
            <Table.Cell key={normalized[index].key} data-numeric={numeric[index] || undefined}>
              <RichText inline text={value} />
            </Table.Cell>
          ))}
        </Table.Row>
      )}
    >
      <Table.Header>
        {normalized.map((column, index) => (
          <Table.Column
            key={column.key}
            isRowHeader={index === 0}
            data-numeric={numeric[index] || undefined}
          >
            <RichText inline text={column.label} />
          </Table.Column>
        ))}
      </Table.Header>
    </ResultTable>
  );
}

/* A bound widget's payload carries live references: {state}/{op} expression
   records, and "{key}" placeholders inside expression strings (for example
   "sin(x*{k})" under a slider bound to k). Resolve both against surface
   state so the chart, its annotations and the readouts move together — the
   composition a model emits is the widget, not a picture of one. Strings
   without a matching state key pass through untouched. */
function expressionReplacement(bound: unknown, whole: string) {
  if (bound == null) return whole;
  if (typeof bound === 'string') return bound;
  if (typeof bound === 'number' || typeof bound === 'boolean' || typeof bound === 'bigint')
    return String(bound);
  try {
    return JSON.stringify(bound) ?? whole;
  } catch {
    return whole;
  }
}

/* Field names whose strings are parsed as math, not prose. Only these get
   the negative-number parenthesisation — a label like "a={a}" must keep the
   bare "-2" a reader expects. */
const FORMULA_FIELDS = new Set([
  'expression',
  'expressions',
  'expr',
  'formula',
  'equation',
  'eq',
  'fn',
  'f',
  'functions',
]);

function resolvePayloadValue(
  value: unknown,
  context: RenderContext,
  formula = false,
  formulaFields: ReadonlySet<string> | null = null,
): unknown {
  // Keep immutable data series by identity so unrelated control changes
  // do not trigger normalization, sampling and setOption on static charts.
  if (Array.isArray(value)) {
    let copy: unknown[] | undefined;
    for (let index = 0; index < value.length; index++) {
      const item = value[index];
      const next = resolvePayloadValue(item, context, formula, formulaFields);
      if (!Object.is(item, next)) (copy ??= value.slice())[index] = next;
    }
    return copy ?? value;
  }
  if (isRecord(value)) {
    if (typeof value.op === 'string' ||
        (typeof value.state === 'string' && Object.keys(value).length <= 2))
      return resolve(value, context);
    let copy: Record<string, unknown> | undefined;
    for (const [key, entry] of Object.entries(value)) {
      const next = resolvePayloadValue(entry, context, formulaFields?.has(key), formulaFields);
      if (!Object.is(entry, next)) (copy ??= { ...value })[key] = next;
    }
    return copy ?? value;
  }
  if (typeof value === 'string' && value.includes('{')) {
    /* Formula fields substitute through the shared binder: every numeric
       value is parenthesised so `-2` under an exponent and `2{a}x` stay
       correct, and unknown keys keep their braces. */
    if (formula) return bindFunctionExpression(value, context.state);
    /* The contract documents {state:key} alongside bare {key}; strip the
       prefix through the shared binder rule so prose labels never leak the
       literal braces the formula path already resolves. */
    return value.replace(/\{([A-Za-z0-9._:-]+)\}/g, (whole, key: string) =>
      expressionReplacement(context.state[bindingKey(context.state, key)], whole),
    );
  }
  return value;
}

function visualizationTemplate(node: IntelligentUiNode, shorthand: boolean) {
  if (shorthand) return node.kind === 'line' ? 'line' : 'bar';
  if (typeof node.template === 'string') return node.template;
  return typeof node.kind === 'string' ? node.kind : '';
}

function pointEntries(points: readonly unknown[], context: RenderContext) {
  return points.slice(0, 50).flatMap((point, index) => {
    if (!isRecord(point)) return [];
    const value = asNumber(resolve(point.value, context), Number.NaN);
    if (!Number.isFinite(value)) return [];
    return [{ label: asText(resolve(point.label, context)) || String(index + 1), value }];
  });
}

function visualizationPayload(
  rawPayload: Record<string, unknown> | null,
  points: readonly unknown[] | null,
  context: RenderContext,
  formulaTemplate = false,
) {
  if (points) {
    const entries = pointEntries(points, context);
    return {
      categories: entries.map(({ label }) => label),
      series: entries.length ? [{ data: entries.map(({ value }) => value) }] : [],
    };
  }
  if (!rawPayload) return null;
  const resolved = resolvePayloadValue(
    rawPayload,
    context,
    false,
    formulaTemplate ? FORMULA_FIELDS : null,
  );
  return isRecord(resolved) ? resolved : null;
}

function visualizationSummary(
  node: IntelligentUiNode,
  shorthand: boolean,
  title: string,
  caption: string,
) {
  if (typeof node.accessibilitySummary === 'string') return node.accessibilitySummary;
  if (typeof node.summary === 'string') return node.summary;
  if (!shorthand) return undefined;
  return title || caption || undefined;
}

/** `visualization` and `chart` both resolve into the shared native engine
 *  contract; legacy points are translated rather than drawn by a second
 *  renderer. */
function VisualizationNode({
  node,
  context,
}: Readonly<{ node: IntelligentUiNode; context: RenderContext }>) {
  const title = asText(resolve(node.title, context));
  const caption = asText(resolve(node.caption, context));
  const shorthand =
    node.type === 'chart' && !(typeof node.template === 'string' && isRecord(node.payload));
  const template = visualizationTemplate(node, shorthand);
  const rawPayload = !shorthand && isRecord(node.payload) ? node.payload : null;
  const points = shorthand && Array.isArray(node.points) ? node.points : null;
  /* Resolve both old points and structured data into the same engine contract. */
  const payload = useMemo(
    () => visualizationPayload(rawPayload, points, context, template === 'function'),
    [rawPayload, points, context, template],
  );
  if (!template || !payload) return null;
  /* A figure nested in a panel that already carries the same title would
    print it twice; identical titles collapse to the panel's, anything else
    keeps its own heading. The region stays labelled either way. */
  const parent = node.parent ? context.nodesById.get(node.parent) : undefined;
  const showTitle = parent?.type !== 'panel' || title !== asText(resolve(parent.title, context));
  return (
    <Visualization
      template={template}
      title={title}
      payload={payload}
      showTitle={showTitle}
      embedded
      caption={caption || undefined}
      accessibilitySummary={visualizationSummary(node, shorthand, title, caption)}
    />
  );
}

function stepStatus(value: unknown, index: number, current: number) {
  if (typeof value === 'string') return value.toLowerCase();
  if (index < current) return 'completed';
  return index === current ? 'current' : 'upcoming';
}

function Steps({ node, context }: Readonly<{ node: IntelligentUiNode; context: RenderContext }>) {
  const bind = typeof node.bind === 'string' ? node.bind : '';
  const current = Math.max(0, Math.round(asNumber(resolve(node.current, context), 0)));
  const items = Array.isArray(node.items) ? node.items.filter(isRecord) : [];
  if (!items.length) return null;
  const fallbackKeys = stableContentKeys(items, `${node.id}-step`);
  return (
    <ol className={styles.surfaceSteps}>
      {items.map((item, index) => {
        const title = asText(resolve(item.title ?? item.label, context)) || `Step ${index + 1}`;
        const description = asText(resolve(item.description ?? item.detail, context));
        const status = stepStatus(item.status, index, current);
        return (
          <li key={explicitKey(item.id, fallbackKeys[index])} data-status={status}>
            <HeroButton
              variant="ghost"
              type="button"
              isDisabled={!bind}
              onPress={() => bind && setBoundValue(context, bind, index)}
            >
              <span className={styles.surfaceStepIndex}>
                {status === 'completed' ? '✓' : index + 1}
              </span>
              <span>
                <span className={styles.surfaceStepTitle}>
                  <RichText inline text={title} />
                </span>
                {description && (
                  <span className={styles.surfaceStepDetail}>
                    <RichText inline text={description} />
                  </span>
                )}
              </span>
            </HeroButton>
          </li>
        );
      })}
    </ol>
  );
}

function Accordion({
  node,
  context,
}: Readonly<{ node: IntelligentUiNode; context: RenderContext }>) {
  const rawItems = Array.isArray(node.items) ? node.items.filter(isRecord) : [];
  const fallbackKeys = stableContentKeys(rawItems, `${node.id}-section`);
  const items = rawItems.map((item, index) => ({
    id: explicitKey(item.id, fallbackKeys[index]),
    title: asText(resolve(item.title ?? item.label, context)) || `Section ${index + 1}`,
    content: asText(resolve(item.content ?? item.text ?? item.description, context)),
    open: Boolean(item.defaultOpen ?? item.open ?? index === 0),
  }));
  if (!items.length) return null;
  /* Native details keep their open state across surface state changes, so a
    slider drag never snaps a disclosure the reader opened shut. */
  return (
    <div className={styles.surfaceAccordion}>
      {items.map((item) => (
        <details key={item.id} className={styles.surfaceAccordionItem} open={item.open}>
          <summary>
            <RichText inline text={item.title} />
          </summary>
          {item.content && (
            <div className={styles.surfaceAccordionBody}>
              <RichText text={item.content} />
            </div>
          )}
        </details>
      ))}
    </div>
  );
}

function ImageNode({
  node,
  context,
}: Readonly<{ node: IntelligentUiNode; context: RenderContext }>) {
  const src = asText(resolve(node.src ?? node.url, context));
  const alt = asText(resolve(node.alt ?? node.imageAlt, context));
  const caption = asText(resolve(node.caption, context));
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  const safe = /^(https?:\/\/|\/)/i.test(src);
  if (!safe) return null;
  return (
    <figure className={styles.surfaceImage}>
      <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />
      {caption && (
        <figcaption>
          <RichText inline text={caption} />
        </figcaption>
      )}
    </figure>
  );
}

type TabItem = { id: string; label: string };

function normalizedTabs(node: IntelligentUiNode, context: RenderContext): TabItem[] {
  if (!Array.isArray(node.tabs)) return [];
  const tabs: TabItem[] = [];
  const seen = new Set<string>();
  for (const rawTab of node.tabs.slice(0, 8)) {
    if (!isRecord(rawTab)) continue;
    const id = typeof rawTab.id === 'string' ? rawTab.id.trim() : '';
    if (!isSafeIntelligentUiStateKey(id) || seen.has(id)) continue;
    seen.add(id);
    tabs.push({ id, label: asText(resolve(rawTab.label ?? id, context)) || id });
  }
  return tabs;
}

function TabsNode({
  node,
  context,
}: Readonly<{ node: IntelligentUiNode; context: RenderContext }>) {
  const t = useLanguage();
  const tabs = normalizedTabs(node, context);
  if (!tabs.length) return null;
  const bind =
    typeof node.bind === 'string' && isSafeIntelligentUiStateKey(node.bind) ? node.bind : '';
  const active = selectedTabId(node, context, context.viewState);
  const kids = context.children.get(node.id) || [];
  const selectTab = (id: string) => {
    if (bind) setBoundValue(context, bind, id);
    else context.setViewState(tabViewStateKey(node.id), id);
  };
  return (
    <ArcTabs
      active={active}
      onChange={selectTab}
      label={asText(resolve(node.label, context)) || t({ en: 'Views', zh: '视图' })}
      tabs={tabs.map(({ id, label }) => ({ id, label: <RichText inline text={label} /> }))}
    >
      {kids.map((child) => (
        <TabView key={child.id} visible={!child.tab || child.tab === active}>
          <Node node={child} context={context} />
        </TabView>
      ))}
    </ArcTabs>
  );
}

function safeExternalUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password)
      return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

function SurfaceImage({
  src,
  alt,
  caption,
  entity = false,
}: Readonly<{ src: string; alt: string; caption?: string; entity?: boolean }>) {
  const t = useLanguage();
  const trigger = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<'inline' | 'open' | 'closing' | 'failed'>('inline');
  if (state === 'failed')
    return (
      <output className={styles.surfaceGalleryFailed}>
        {t({ en: 'Image unavailable', zh: '图片不可用' })}
      </output>
    );
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={entity ? styles.surfaceEntityImageButton : styles.surfaceGalleryButton}
        aria-label={entity ? t({ en: `Preview image: ${alt}`, zh: `预览图片：${alt}` }) : alt}
        aria-haspopup="dialog"
        onClick={() => setState('open')}
      >
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setState('failed')}
        />
      </button>
      {state !== 'inline' && (
        <Modal
          opened={state === 'open'}
          onClose={() => setState('closing')}
          onExitTransitionEnd={() => {
            setState('inline');
            requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
          }}
          size="xl"
          title={<span className={styles.surfaceGalleryTitle}>{caption || alt}</span>}
        >
          <img
            className={styles.surfaceGalleryModalImage}
            src={src}
            alt={alt}
            referrerPolicy="no-referrer"
            draggable={false}
          />
        </Modal>
      )}
    </>
  );
}

const INLINE_FIELDS = 4;

function EntityNode({
  node,
  context,
}: Readonly<{ node: IntelligentUiNode; context: RenderContext }>) {
  const t = useLanguage();
  const [showAll, setShowAll] = useState(false);
  const fieldsId = useId();
  const title = asText(resolve(node.title, context));
  const subtitle = asText(resolve(node.subtitle, context));
  const description = asText(resolve(node.description, context));
  const imageUrl = normalizeIntelligentUiImageUrl(resolve(node.image, context));
  const imageAlt =
    asText(resolve(node.imageAlt, context)) || title || subtitle || t({ en: 'Image', zh: '图片' });
  const entityImages = galleryImages(node, context).slice(0, 3);
  const badge = asText(resolve(node.badge, context));
  const fields = (Array.isArray(node.fields) ? node.fields.slice(0, 20) : [])
    .filter(isRecord)
    .map((field) => ({
      label: asText(resolve(field.label, context)),
      value: asText(resolve(field.value, context)),
    }))
    .filter(({ label, value }) => label || value);
  const preview = !context.expanded && fields.length > INLINE_FIELDS;
  const action = isRecord(node.action) ? (node.action as UiAction) : null;
  const actionLabel = asText(resolve(node.actionLabel, context));
  const showAction = Boolean(
    action &&
    actionLabel &&
    !(context.readOnly && (action?.type === 'prompt' || action?.type === 'follow_up')),
  );
  if (
    !title &&
    !subtitle &&
    !description &&
    !imageUrl &&
    !entityImages.length &&
    !fields.length &&
    !context.children.get(node.id)?.length
  )
    return null;
  const compact = !context.expanded;
  const leadImage = entityImages[0] ?? (imageUrl ? { src: imageUrl, alt: imageAlt } : null);
  return (
    <article
      className={`${styles.surfaceEntity}${leadImage ? ` ${styles.surfaceEntityMedia}` : ''}`}
    >
      {leadImage && compact && (
        <div className={styles.surfaceEntityRow}>
          <SurfaceImage
            key={leadImage.src}
            src={leadImage.src}
            alt={leadImage.alt || imageAlt}
            caption={'caption' in leadImage ? leadImage.caption || title || imageAlt : imageAlt}
            entity
          />
          <div className={styles.surfaceEntityRowText}>
            {title && (
              <Typography.Paragraph className={styles.surfaceEntityTitle}>
                <RichText inline text={title} />
              </Typography.Paragraph>
            )}
            {subtitle && (
              <Typography.Paragraph className={styles.surfaceEntitySubtitle}>
                <RichText inline text={subtitle} />
              </Typography.Paragraph>
            )}
          </div>
          {badge && (
            <span
              className={`${styles.surfaceBadge} ${styles.surfaceEntityBadge}`}
              data-tone={normalizeIntelligentUiTone(node.tone)}
            >
              <RichText inline text={badge} />
            </span>
          )}
        </div>
      )}
      {!compact && entityImages.length > 0 && (
        <div className={styles.surfaceEntityGallery} data-count={entityImages.length}>
          {entityImages.map((image, index) => (
            <SurfaceImage
              key={`${image.src}-${index}`}
              src={image.src}
              alt={image.alt || imageAlt}
              caption={image.caption || title || imageAlt}
            />
          ))}
        </div>
      )}
      {!compact && !entityImages.length && imageUrl && (
        <SurfaceImage key={imageUrl} src={imageUrl} alt={imageAlt} entity />
      )}
      <div className={styles.surfaceEntityBody}>
        {(title || subtitle || badge) && !(compact && leadImage) && (
          <div className={styles.surfaceEntityHead}>
            <div className={styles.surfaceEntityHeadText}>
              {title && (
                <Typography.Paragraph className={styles.surfaceEntityTitle}>
                  <RichText inline text={title} />
                </Typography.Paragraph>
              )}
              {subtitle && (
                <Typography.Paragraph className={styles.surfaceEntitySubtitle}>
                  <RichText inline text={subtitle} />
                </Typography.Paragraph>
              )}
            </div>
            {badge && (
              <span
                className={`${styles.surfaceBadge} ${styles.surfaceEntityBadge}`}
                data-tone={normalizeIntelligentUiTone(node.tone)}
              >
                <RichText inline text={badge} />
              </span>
            )}
          </div>
        )}
        {description && (
          <div className={styles.surfaceEntityDescription}>
            <RichText text={description} />
          </div>
        )}
        {fields.length > 0 && (
          <dl className={styles.surfaceEntityFields} id={fieldsId}>
            {(preview && !showAll ? fields.slice(0, INLINE_FIELDS) : fields).map(
              ({ label, value }, index) => (
                <div key={`${node.id}-field-${index}`}>
                  <dt>
                    <RichText inline text={label} />
                  </dt>
                  <dd>
                    <RichText inline text={value} />
                  </dd>
                </div>
              ),
            )}
          </dl>
        )}
        {preview && (
          <HeroButton
            variant="ghost"
            className={styles.resultDisclosure}
            aria-controls={fieldsId}
            aria-expanded={showAll}
            onPress={() => setShowAll(!showAll)}
          >
            {showAll
              ? t({ en: 'Show less', zh: '收起' })
              : t({ en: `Show all ${fields.length} details`, zh: `查看全部 ${fields.length} 项` })}
            <ChevronDownIcon size={16} aria-hidden />
          </HeroButton>
        )}
        {(context.children.get(node.id) || []).map((child) => (
          <Node key={child.id} node={child} context={context} />
        ))}
        {showAction && (
          <HeroButton
            className={styles.surfaceEntityAction}
            onPress={() => action && executeAction(action, context)}
          >
            <RichText inline text={actionLabel} />
          </HeroButton>
        )}
      </div>
    </article>
  );
}

type GalleryImage = { src: string; alt: string; caption: string; sourceUrl?: string };

function galleryImages(node: IntelligentUiNode, context: RenderContext): GalleryImage[] {
  if (!Array.isArray(node.images)) return [];
  const images: GalleryImage[] = [];
  for (const rawImage of node.images.slice(0, 8)) {
    if (!isRecord(rawImage)) continue;
    const src = normalizeIntelligentUiImageUrl(resolve(rawImage.src, context));
    if (!src) continue;
    const caption = asText(resolve(rawImage.caption, context));
    images.push({
      src,
      alt: asText(resolve(rawImage.alt, context)) || caption,
      caption,
      sourceUrl: safeExternalUrl(resolve(rawImage.sourceUrl, context)),
    });
  }
  return images;
}

function GalleryTile({ image, index }: Readonly<{ image: GalleryImage; index: number }>) {
  const t = useLanguage();
  const alt = image.alt || t({ en: `Image ${index + 1}`, zh: `第 ${index + 1} 张图片` });
  return (
    <figure className={styles.surfaceGalleryItem}>
      <SurfaceImage src={image.src} alt={alt} caption={image.caption} />
      {(image.caption || image.sourceUrl) && (
        <figcaption>
          {image.caption && (
            <span>
              <RichText inline text={image.caption} />
            </span>
          )}
          {image.sourceUrl && (
            <a href={image.sourceUrl} target="_blank" rel="noopener noreferrer">
              {t({ en: 'Image source', zh: '图片来源' })}
              <ExternalLinkIcon size={14} aria-hidden />
            </a>
          )}
        </figcaption>
      )}
    </figure>
  );
}

function ImageGalleryNode({
  node,
  context,
}: Readonly<{ node: IntelligentUiNode; context: RenderContext }>) {
  const t = useLanguage();
  const images = galleryImages(node, context);
  if (!images.length && node.photoQuery)
    return (
      <output className={node.photoDone ? undefined : styles.surfacePhotoPending}>
        {node.photoDone
          ? t({ en: 'Image unavailable.', zh: '暂无可用图片。' })
          : t({ en: 'Finding images…', zh: '正在查找图片…' })}
      </output>
    );
  if (!images.length) return null;
  const label = asText(resolve(node.label ?? node.title, context));
  const columns = Math.min(
    images.length,
    4,
    Math.max(1, Math.round(asNumber(resolve(node.columns, context), images.length > 4 ? 3 : 2))),
  );
  return (
    <section
      className={styles.surfaceGallery}
      data-photo={Boolean(node.photoQuery) && !context.expanded ? true : undefined}
      aria-label={label || t({ en: 'Image gallery', zh: '图片集' })}
    >
      {label && (
        <Typography.Paragraph className={styles.surfaceGalleryLabel}>
          <RichText inline text={label} />
        </Typography.Paragraph>
      )}
      <div
        className={styles.surfaceGalleryGrid}
        data-strip={(!context.expanded && images.length >= 3 && !node.columns) || undefined}
        style={{ '--surface-gallery-columns': columns } as CSSProperties}
      >
        {images.map((image, index) => (
          <GalleryTile key={`${image.src}-${index}`} image={image} index={index} />
        ))}
      </div>
    </section>
  );
}

type NodeProps = Readonly<{ node: IntelligentUiNode; context: RenderContext }>;

function renderChildren(nodes: readonly IntelligentUiNode[], context: RenderContext) {
  return nodes.map((child) => <Node key={child.id} node={child} context={context} />);
}

/* A run of metrics is one stat strip across the column; stacking them
   full-width turned every value into its own slab. Everything else
   keeps its own row in document order. */
function panelBlocks(
  kids: readonly IntelligentUiNode[],
  primary: readonly IntelligentUiNode[],
  context: RenderContext,
) {
  const blocks: ReactNode[] = [];
  let metricRun: IntelligentUiNode[] = [];
  const flushMetrics = () => {
    if (!metricRun.length) return;
    const run = metricRun;
    metricRun = [];
    blocks.push(
      <div key={`metrics-${run[0].id}`} className={styles.surfaceMetricRow}>
        {renderChildren(run, context)}
      </div>,
    );
  };
  for (const child of kids) {
    if (primary.includes(child) || child.type === 'badge') continue;
    if (child.type === 'metric') {
      metricRun.push(child);
      continue;
    }
    flushMetrics();
    blocks.push(<Node key={child.id} node={child} context={context} />);
  }
  flushMetrics();
  return blocks;
}

function PanelNode({ node, context }: NodeProps) {
  const kids = context.children.get(node.id) || [];
  const title = asText(resolve(node.title, context));
  const description = asText(resolve(node.description, context));
  const primary = kids.filter((child) => child.type === 'button');
  /* A badge child is the panel's live readout chip: it belongs in the
     head row opposite the title (the "Q = 5.0" slot), not as a body row.
     Tool activity names the action, not the content. A title-only
     panel may itself be the entire result, including after an edit. */
  const badges = kids.filter((child) => child.type === 'badge');
  const blocks = panelBlocks(kids, primary, context);
  const hasViz = kids.some((child) => child.type === 'visualization' || child.type === 'chart');
  const className = hasViz
    ? `${styles.surfacePanel} ${styles.surfacePanelWidget}`
    : styles.surfacePanel;
  return (
    <div className={className}>
      {(title || description || badges.length > 0) && (
        <div className={styles.surfacePanelHead}>
          {(title || description) && (
            <div className={styles.surfacePanelHeadText}>
              {title && (
                <Typography.Paragraph className={styles.surfacePanelTitle}>
                  <RichText inline text={title} />
                </Typography.Paragraph>
              )}
              {description && (
                <Typography.Paragraph size="sm" color="muted">
                  <RichText inline text={description} />
                </Typography.Paragraph>
              )}
            </div>
          )}
          {badges.length > 0 && (
            <div className={styles.surfacePanelChips}>{renderChildren(badges, context)}</div>
          )}
        </div>
      )}
      {blocks.length > 0 && <div className={styles.surfacePanelContent}>{blocks}</div>}
      {primary.length > 0 && (
        <div className={styles.surfacePanelActions}>
          {renderChildren(primary, context)}
        </div>
      )}
    </div>
  );
}

function GridNode({ node, context }: NodeProps) {
  const kids = context.children.get(node.id) || [];
  const columns = Math.min(4, Math.max(1, Math.round(asNumber(resolve(node.columns, context), 2))));
  return (
    <div
      className={styles.surfaceGrid}
      style={{ '--surface-columns': columns } as CSSProperties}
    >
      {renderChildren(kids, context)}
    </div>
  );
}

function ProgressNode({ node, context }: NodeProps) {
  const max = Math.max(1, asNumber(resolve(node.max, context), 100));
  const value = Math.max(0, Math.min(max, asNumber(resolve(node.value, context), 0)));
  const label = asText(resolve(node.label, context));
  const readout =
    asText(resolve(node.displayValue, context)) || `${Math.round((value / max) * 100)}%`;
  return (
    <div className={styles.surfaceProgress}>
      {label && (
        <div
          className="flex items-center flex-wrap gap-4"
          style={{ justifyContent: 'space-between' }}
        >
          <Typography.Paragraph size="xs" color="muted">
            <RichText inline text={label} />
          </Typography.Paragraph>
          <Typography.Paragraph size="xs" color="muted">
            {readout}
          </Typography.Paragraph>
        </div>
      )}
      <Progress value={(value / max) * 100} size="sm" />
    </div>
  );
}

function CalloutNode({ node, context }: NodeProps) {
  const kids = context.children.get(node.id) || [];
  const title = asText(resolve(node.title, context));
  const text = asText(resolve(node.text, context));
  const tone = typeof node.tone === 'string' ? node.tone : 'neutral';
  return (
    <div className={styles.surfaceCallout} data-tone={tone} role="note">
      {title && (
        <div className={styles.surfaceCalloutTitle}>
          <RichText inline text={title} />
        </div>
      )}
      {text && (
        <div className={styles.surfaceCalloutText}>
          <RichText text={text} />
        </div>
      )}
      {renderChildren(kids, context)}
    </div>
  );
}

function BadgeNode({ node, context }: NodeProps) {
  const tone = typeof node.tone === 'string' ? node.tone : undefined;
  return (
    <span className={styles.surfaceBadge} data-tone={tone}>
      <RichText inline text={asText(resolve(node.label ?? node.text, context))} />
    </span>
  );
}

function SliderNode({ node, context }: NodeProps) {
  const bind = typeof node.bind === 'string' ? node.bind : '';
  const min = asNumber(resolve(node.min, context), 0);
  const max = Math.max(min, asNumber(resolve(node.max, context), 100));
  const step = Math.max(Number.EPSILON, asNumber(resolve(node.step, context), 1));
  const value = Math.max(min, Math.min(max, asNumber(context.state[bind], min)));
  const label = asText(resolve(node.label, context));
  const display = asText(resolve(node.displayValue, context)) || String(value);
  return (
    <SurfaceSlider
      label={label}
      readout={display}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(next) => {
        if (bind) setBoundValue(context, bind, next);
      }}
    />
  );
}

function ChoiceNode({ node, context }: NodeProps) {
  const bind = typeof node.bind === 'string' ? node.bind : '';
  const label = asText(resolve(node.label, context));
  const options = (Array.isArray(node.options) ? node.options : []).filter(isRecord).slice(0, 8);
  return (
    <div className={styles.surfaceControl}>
      {label && (
        <Typography.Paragraph size="xs" color="muted">
          <RichText inline text={label} />
        </Typography.Paragraph>
      )}
      <div className="flex items-center flex-wrap" style={{ gap: 6, marginTop: 6 }}>
        {options.map((option, index) => {
          const optionValue = resolve(option.value, context);
          const selected = context.state[bind] === optionValue;
          return (
            <Button
              key={`${node.id}-${index}`}
              size="sm"
              variant={selected ? 'primary' : 'tertiary'}
              aria-pressed={selected}
              onClick={() => bind && setBoundValue(context, bind, optionValue)}
            >
              <RichText inline text={asText(resolve(option.label ?? option.value, context))} />
            </Button>
          );
        })}
      </div>
    </div>
  );
}

function ToggleNode({ node, context }: NodeProps) {
  const t = useLanguage();
  const bind = typeof node.bind === 'string' ? node.bind : '';
  const label = asText(resolve(node.label, context));
  const description = asText(resolve(node.description, context));
  const bound = context.state[bind];
  const checked = typeof bound === 'boolean' ? bound : node.checked === true;
  return (
    <div
      className="flex"
      style={{
        gap: 12,
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        flexWrap: 'nowrap',
      }}
    >
      <div>
        {label && (
          <Typography.Paragraph size="sm">
            <RichText inline text={label} />
          </Typography.Paragraph>
        )}
        {description && (
          <Typography.Paragraph size="xs" color="muted">
            <RichText inline text={description} />
          </Typography.Paragraph>
        )}
      </div>
      <Switch
        checked={checked}
        aria-label={label || t({ en: 'Toggle', zh: '开关' })}
        onChange={(event) => bind && setBoundValue(context, bind, event.currentTarget.checked)}
      />
    </div>
  );
}

function ButtonNode({ node, context }: NodeProps) {
  const label = asText(resolve(node.label, context));
  const action = isRecord(node.action) ? (node.action as UiAction) : null;
  if (!label || !action) return null;
  if (context.readOnly && (action.type === 'prompt' || action.type === 'follow_up')) return null;
  return (
    <Button
      size="sm"
      variant={node.primary === true ? 'primary' : 'tertiary'}
      onClick={() => executeAction(action, context)}
    >
      <RichText inline text={label} />
    </Button>
  );
}

function PendingOutput({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <output data-typesetting className={styles.inlineSurfacePending}>
      {children}
    </output>
  );
}

function OpenUiNode({ node }: Readonly<{ node: IntelligentUiNode }>) {
  if (typeof node.source !== 'string') return <Unsupported node={node} />;
  return <OpenUiView source={node.source} expandable={false} />;
}

function simulationSource(node: IntelligentUiNode) {
  if (node.type === 'demonstration')
    return { kind: 'demonstration' as const, program: node.program };
  const parameters = isRecord(node.parameters)
    ? node.parameters
    : {
        separation: node.separation,
        wavelength: node.wavelength,
        aperture: node.aperture,
      };
  return {
    kind: 'physics' as const,
    scene: asText(node.scene),
    parameters,
  };
}

function SimulationNode({ node, context }: NodeProps) {
  const t = useLanguage();
  const title = asText(resolve(node.title, context));
  const fallback = (
    <PendingOutput>{t({ en: 'Preparing simulation…', zh: '正在准备模拟…' })}</PendingOutput>
  );
  return (
    <Suspense fallback={fallback}>
      <Simulation
        source={simulationSource(node)}
        title={title || undefined}
        expanded={context.expanded}
      />
    </Suspense>
  );
}

// Keep controls synchronous while expensive consumers follow the latest
// committed bindings. Interrupted chart updates need no timer or cleanup.
const Chart = memo(VisualizationNode);
function DeferredChart({ node, context }: NodeProps) {
  const deferred = useDeferredValue(context);
  return <Chart node={node} context={deferred} />;
}

const renderers = new Map<string, (props: NodeProps) => ReactNode>([
  ['panel', PanelNode],
  ['grid', GridNode],
  [
    'stack',
    ({ node, context }) => (
      <div className="flex flex-col" style={{ gap: 10 }}>
        {renderChildren(context.children.get(node.id) ?? [], context)}
      </div>
    ),
  ],
  [
    'text',
    ({ node, context }) => <SurfaceText text={asText(resolve(node.text ?? node.value, context))} />,
  ],
  ['divider', () => <Separator />],
  ['metric', Metric],
  ['progress', ProgressNode],
  ['callout', CalloutNode],
  ['badge', BadgeNode],
  ['slider', SliderNode],
  ['choice', ChoiceNode],
  ['toggle', ToggleNode],
  ['button', ButtonNode],
  ['table', MarkdownSafeTable],
  ['steps', Steps],
  ['accordion', Accordion],
  ['image', ImageNode],
  ['tabs', TabsNode],
  ['entity', EntityNode],
  ['image-gallery', ImageGalleryNode],
  ['visualization', DeferredChart],
  ['chart', DeferredChart],
  ['learning', Learning],
  ['ui-program', ({ node }) => <Program source={String(node.source)} />],
  ['openui', OpenUiNode],
  ['physics', SimulationNode],
  ['demonstration', SimulationNode],
]);

function Node({ node, context }: NodeProps) {
  if (!resolveVisible(node, context)) return null;
  const Renderer = renderers.get(node.type) ?? Unsupported;
  return <Renderer node={node} context={context} />;
}

function SurfaceFallback({
  source,
  title,
  error,
  onRetry,
}: Readonly<{
  source: string;
  title?: string;
  error: string;
  onRetry: () => void;
}>) {
  const t = useLanguage();
  const readOnly = useContext(TranscriptReadOnlyContext);
  const clipped = source.length > 4000 ? `${source.slice(0, 4000)}\n…` : source;
  const repair = () => {
    const subjectEn = title ? ` "${title.replace(/\s+/g, ' ').slice(0, 100)}"` : '';
    const subjectZh = title ? `「${title.replace(/\s+/g, ' ').slice(0, 100)}」` : '';
    const reason = error ? `: ${error}` : '';
    dispatchPrompt(
      t({
        en: `Repair the interactive result${subjectEn} in this conversation. The renderer failed${reason}. Regenerate a complete declarative render_intelligent_ui document that preserves the intended data and controls, and keep the essential explanation in prose.`,
        zh: `修复当前对话中的交互结果${subjectZh}。渲染器执行失败${reason ? `（${error}）` : ''}。请重新生成完整、声明式的 render_intelligent_ui 文档，保留原有数据和交互控件，并在正文中保留关键解释。`,
      }),
    );
  };
  return (
    <div className={styles.surfaceError}>
      <div className={styles.surfaceErrorCopy} role="alert">
        <strong>
          {t({ en: 'This interactive result could not be displayed.', zh: '该交互结果无法显示。' })}
        </strong>
        <span>
          {t({
            en: 'The conversation is intact. Retry the local renderer, or ask AI to repair the component.',
            zh: '对话内容仍然保留。可以重试本地渲染，或让 AI 修复该组件。',
          })}
        </span>
      </div>
      <div className={styles.surfaceErrorActions}>
        <HeroButton variant="secondary" size="sm" onPress={onRetry}>
          {t({ en: 'Retry', zh: '重试' })}
        </HeroButton>
        {!readOnly && (
          <HeroButton variant="ghost" size="sm" onPress={repair}>
            {t({ en: 'Fix with AI', zh: '让 AI 修复' })}
          </HeroButton>
        )}
      </div>
      <details className={styles.surfaceSource}>
        <summary>{t({ en: 'View component source', zh: '查看组件源数据' })}</summary>
        <pre>{clipped}</pre>
      </details>
    </div>
  );
}

class SurfaceErrorBoundary extends Component<
  {
    children: ReactNode;
    fallback: (error: string, retry: () => void) => ReactNode;
    resetKey: string;
  },
  { error: string | null }
> {
  state = { error: null };

  static getDerivedStateFromError(error: unknown) {
    const message =
      error instanceof Error ? error.message.replace(/\s+/g, ' ').slice(0, 180) : 'Render error';
    return { error: message };
  }

  componentDidUpdate(previous: Readonly<{ resetKey: string }>) {
    if (previous.resetKey !== this.props.resetKey && this.state.error) this.retry();
  }

  retry = () => this.setState({ error: null });

  render() {
    if (this.state.error) return this.props.fallback(this.state.error, this.retry);
    return this.props.children;
  }
}

function Surface({
  source,
  title,
  tools = NO_TOOLS,
}: Readonly<{
  source: string;
  title?: string;
  tools?: ReadonlyArray<unknown>;
}>) {
  const t = useLanguage();
  const readOnly = useContext(TranscriptReadOnlyContext);
  const widgetId = useId();
  const [programState] = useState(() => new ProgramState());
  const nodes = useMemo(() => surfaceNodes(source), [source]);
  const defaults = useMemo(() => initialStateForNodes(nodes), [nodes]);
  const children = useMemo(() => childMap(nodes), [nodes]);
  const nodesById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const [state, setState] = useState<IntelligentUiState>(defaults);
  const [viewState, setViewState] = useState<IntelligentUiState>({});
  const [seenDefaults, setSeenDefaults] = useState(defaults);
  if (seenDefaults !== defaults) {
    setSeenDefaults(defaults);
    setState((previous) => mergeDefaults(previous, defaults));
  }
  const details = useMemo(
    () => widgetDetails(nodes, nodesById, state, defaults, tools, viewState),
    [nodes, nodesById, state, defaults, tools, viewState],
  );
  const documentTitle = useMemo(() => {
    if (title) return title;
    const titled = nodes.find((node) => !node.parent && node.title);
    return titled
      ? contextText(resolveIntelligentUiValue(titled.title, { state, tools }), 80)
      : undefined;
  }, [title, nodes, state, tools]);
  const expandable = nodes.some((node) => {
    if (
      (node.type === 'visualization' || node.type === 'chart') &&
      visualizationTemplate(node, false) === 'svg_illustration'
    )
      return false;
    return nodes.length >= 8 || EXPANDABLE_NODE_TYPES.has(node.type);
  });
  useEffect(() => {
    publishWidgetContext(widgetId, documentTitle, details);
    return () => unpublishWidgetContext(widgetId);
  }, [widgetId, documentTitle, details]);
  const roots = nodes.filter((node) => !node.parent);
  const resettable = nodes.some((node) => typeof node.bind === 'string');
  const changed = Object.keys(state).some((key) => !Object.is(defaults[key], state[key]));
  const [defining, setDefining] = useState(false);
  const definitionLabel = t({ en: 'View definition', zh: '查看定义' });
  if (!roots.length)
    return (
      <output className={styles.surfaceUnsupported}>
        {t({ en: 'This component could not be displayed.', zh: '该组件无法显示。' })}
      </output>
    );
  return (
    <>
      <ExpandableSurface
        label={t({ en: 'Interactive result', zh: '交互结果' })}
        expandable={expandable}
        objectActions={
          <>
            {resettable && changed && (
              <Button
                variant="ghost"
                size="sm"
                isIconOnly
                className={styles.surfaceIconAction}
                aria-label={t({ en: 'Reset interactive result', zh: '重置交互结果' })}
                onClick={() => setState(defaults)}
                render={(attributes) => (
                  <button
                    {...attributes}
                    title={t({ en: 'Reset interactive result', zh: '重置交互结果' })}
                  />
                )}
              >
                <UndoIcon size={16} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              isIconOnly
              className={styles.surfaceIconAction}
              aria-label={definitionLabel}
              onClick={() => setDefining(true)}
              render={(attributes) => <button {...attributes} title={definitionLabel} />}
            >
              <CodeIcon size={16} />
            </Button>
          </>
        }
        data-surface
      >
        {(expanded) => (
          <ProgramContext.Provider value={programState}>
            <div className={styles.surfaceRoots}>
              {roots.map((node) => (
                <Node
                  key={node.id}
                  node={node}
                  context={{
                    state,
                    setState,
                    viewState,
                    setViewState: (key, value) =>
                      setViewState((previous) =>
                        Object.is(previous[key], value) ? previous : { ...previous, [key]: value },
                      ),
                    children,
                    nodesById,
                    tools,
                    readOnly,
                    expanded,
                  }}
                />
              ))}
            </div>
          </ProgramContext.Provider>
        )}
      </ExpandableSurface>
      {/* Stay mounted across the close transition: unmounting on close would
          drop the modal before it can return focus to the opener. */}
      <SurfaceDefinition
        opened={defining}
        source={source}
        title={documentTitle}
        onClose={() => setDefining(false)}
      />
    </>
  );
}

/* The view-definition escape hatch (ADR 0031 phase 3): the surface reads as
 * part of the answer, so the document that produced it stays one click away
 * rather than framing the widget as a tool artifact. */
function SurfaceDefinition({
  opened,
  source,
  title,
  onClose,
}: Readonly<{ opened: boolean; source: string; title?: string; onClose: () => void }>) {
  const t = useLanguage();
  const { copy, status } = useCopyFeedback();
  const pretty = useMemo(() => {
    if (!opened) return '';
    try {
      return JSON.stringify(JSON.parse(source), null, 2);
    } catch {
      return source;
    }
  }, [opened, source]);
  const copyLabel =
    status === 'copied'
      ? t({ en: 'Copied', zh: '已复制' })
      : status === 'failed'
        ? t({ en: 'Copy failed', zh: '复制失败' })
        : t({ en: 'Copy definition', zh: '复制定义' });
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size="lg"
      title={
        <span className={styles.surfaceDefinitionTitle}>
          {t({ en: 'Surface definition', zh: '组件定义' })}
          {title ? ` · ${title}` : ''}
        </span>
      }
    >
      <div className={styles.surfaceDefinitionBar}>
        <HeroButton variant="secondary" size="sm" onPress={() => void copy(pretty)}>
          {status === 'copied' ? (
            <CheckIcon size={14} data-no-autosize />
          ) : (
            <CopyIcon size={14} data-no-autosize />
          )}
          {copyLabel}
        </HeroButton>
      </div>
      <pre className={styles.surfaceDefinitionCode} tabIndex={0}>
        {pretty}
      </pre>
    </Modal>
  );
}

function SurfaceWithBoundary(
  props: Readonly<{
    source: string;
    title?: string;
    tools?: ReadonlyArray<unknown>;
  }>,
) {
  return (
    <SurfaceErrorBoundary
      resetKey={props.source}
      fallback={(error, retry) => (
        <SurfaceFallback source={props.source} title={props.title} error={error} onRetry={retry} />
      )}
    >
      <Surface {...props} />
    </SurfaceErrorBoundary>
  );
}

export default memo(SurfaceWithBoundary);
