import {
  Box, Button, Divider, Group, Modal, Progress, SimpleGrid, Stack, Switch, Table, Text,
} from '@mantine/core';
import { lazy, Suspense, useContext, useMemo, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import {
  initialStateForNodes, isSafeIntelligentUiStateKey, normalizeIntelligentUiImageUrl,
  parseIntelligentUiRecords,
  type IntelligentUiNode, type IntelligentUiState,
} from '@socrates/core/intelligentUi';
import { useLanguage } from '../../../lib/language';
import { TranscriptReadOnlyContext } from '../sessionContext';
import styles from '../chat.module.css';
import Visualization from '../viz/Visualization';
import Learning from './Learning';
import SurfaceSlider from './SurfaceSlider';
import {
  asNumber, asText, childMap, executeAction, isRecord, mergeDefaults, resolve, resolveVisible,
  setBoundValue, type RenderContext, type UiAction,
} from './runtime';
import { RichText } from '../Markdown';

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

const OpenUiBlock = lazy(() => import('./openui/OpenUiBlock'));
const Simulation = lazy(() => import('./simulation/Simulation'));

const SUPPORTED = new Set([
  'panel', 'stack', 'grid', 'text', 'metric', 'progress', 'divider', 'callout', 'badge',
  'slider', 'choice', 'toggle', 'button', 'table', 'steps', 'accordion', 'image', 'image-gallery',
  'chart', 'tabs', 'entity', 'visualization', 'learning', 'openui', 'physics', 'demonstration',
]);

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
  /* Surface prose is plain text with optional $$…$$ display math; the markdown
     renderer owns the formatting, so a paragraph node stays a paragraph. */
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

/** `visualization` and `chart` both resolve into the shared native engine
 *  contract; legacy points are translated rather than drawn by a second
 *  renderer. */
function VisualizationNode({ node, context }: { node: IntelligentUiNode; context: RenderContext }) {
  const title = asText(resolve(node.title, context));
  const caption = asText(resolve(node.caption, context));
  const shorthand = node.type === 'chart' && !(typeof node.template === 'string' && isRecord(node.payload));
  const template = shorthand ? (node.kind === 'line' ? 'line' : 'bar')
    : typeof node.template === 'string' ? node.template
      : typeof node.kind === 'string' ? node.kind : '';
  const rawPayload = !shorthand && isRecord(node.payload) ? node.payload : null;
  const points = shorthand && Array.isArray(node.points) ? node.points : null;
  /* Resolve both old points and structured data into the same engine contract. */
  const payloadKey = useMemo(
    () => JSON.stringify([rawPayload, points, context.state]),
    [rawPayload, points, context.state],
  );
  const payload = useMemo(() => {
    if (points) {
      const entries = points.slice(0, 50).flatMap((point, index) => {
        if (!isRecord(point)) return [];
        const value = asNumber(resolve(point.value, context), Number.NaN);
        return Number.isFinite(value)
          ? [{ label: asText(resolve(point.label, context)) || String(index + 1), value }]
          : [];
      });
      return { categories: entries.map(({ label }) => label),
        series: entries.length ? [{ data: entries.map(({ value }) => value) }] : [] };
    }
    if (!rawPayload) return null;
    const resolved = resolvePayloadValue(rawPayload, context);
    return isRecord(resolved) ? resolved : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- payloadKey captures payload+state by value
  }, [payloadKey]);
  if (!template || !payload) return null;
  const summary = typeof node.accessibilitySummary === 'string' ? node.accessibilitySummary
    : typeof node.summary === 'string' ? node.summary : undefined;
  /* A figure nested in a panel that already carries the same title would
     print it twice; identical titles collapse to the panel's, anything else
     keeps its own heading. The region stays labelled either way. */
  const parent = node.parent ? context.nodesById.get(node.parent) : undefined;
  const showTitle = parent?.type !== 'panel' || title !== asText(resolve(parent.title, context));
  return <Visualization template={template} title={title} payload={payload} showTitle={showTitle}
    caption={caption || undefined} accessibilitySummary={summary || (shorthand ? title || caption || undefined : undefined)} />;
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
  if (!items.length) return null;
  /* Native details keep their open state across surface state changes, so a
     slider drag never snaps a disclosure the reader opened shut. */
  return <div className={styles.surfaceAccordion}>
    {items.map((item) => <details key={item.id} className={styles.surfaceAccordionItem} open={item.open}>
      <summary><RichText inline text={item.title} /></summary>
      {item.content && <div className={styles.surfaceAccordionBody}><RichText text={item.content} /></div>}
    </details>)}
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

function TabsNode({ node, context }: { node: IntelligentUiNode; context: RenderContext }) {
  const t = useLanguage();
  const tabs = normalizedTabs(node, context);
  const [localTab, setLocalTab] = useState(() => tabs[0]?.id || '');
  if (!tabs.length) return null;
  const bind = typeof node.bind === 'string' && isSafeIntelligentUiStateKey(node.bind) ? node.bind : '';
  const candidate = bind ? asText(context.state[bind]) : localTab;
  const active = tabs.some((tab) => tab.id === candidate) ? candidate : tabs[0].id;
  const kids = context.children.get(node.id) || [];
  const panelId = `surface-tabpanel-${node.id}`;
  const activeTabId = `surface-tab-${node.id}-${active}`;
  const selectTab = (id: string) => {
    if (bind) setBoundValue(context, bind, id);
    else setLocalTab(id);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = tabs.length - 1;
    let next: number;
    if (event.key === 'ArrowRight') next = index === last ? 0 : index + 1;
    else if (event.key === 'ArrowLeft') next = index === 0 ? last : index - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    else return;
    event.preventDefault();
    selectTab(tabs[next].id);
    event.currentTarget.parentElement
      ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]
      ?.focus();
  };
  return <section className={styles.surfaceTabs}>
    <div className={styles.surfaceTabList} role="tablist"
      aria-label={asText(resolve(node.label, context)) || t({ en: 'Views', zh: '视图' })}>
      {tabs.map((tab, index) => <button key={tab.id} type="button" role="tab"
        id={`surface-tab-${node.id}-${tab.id}`} aria-controls={panelId}
        aria-selected={tab.id === active} tabIndex={tab.id === active ? 0 : -1}
        className={styles.surfaceTab} onClick={() => selectTab(tab.id)}
        onKeyDown={(event) => onKeyDown(event, index)}>
        <RichText inline text={tab.label} />
      </button>)}
    </div>
    <div className={styles.surfaceTabPanel} id={panelId} role="tabpanel"
      aria-labelledby={activeTabId} tabIndex={0}>
      {kids.map((child) => {
        const childTab = typeof child.tab === 'string' ? child.tab : '';
        if (childTab && childTab !== active) return null;
        return <Node key={child.id} node={child} context={context} />;
      })}
    </div>
  </section>;
}

function safeExternalUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

function EntityNode({ node, context }: { node: IntelligentUiNode; context: RenderContext }) {
  const t = useLanguage();
  const [imageOpen, setImageOpen] = useState(false);
  const title = asText(resolve(node.title, context));
  const subtitle = asText(resolve(node.subtitle, context));
  const description = asText(resolve(node.description, context));
  const imageUrl = normalizeIntelligentUiImageUrl(resolve(node.image, context));
  const imageAlt = asText(resolve(node.imageAlt, context)) || title;
  const fields = Array.isArray(node.fields) ? node.fields.slice(0, 20).filter(isRecord) : [];
  const action = isRecord(node.action) ? node.action as UiAction : null;
  const actionLabel = asText(resolve(node.actionLabel, context));
  const showAction = Boolean(action && actionLabel && !(context.readOnly && action?.type === 'prompt'));
  if (!title && !subtitle && !description && !imageUrl && !fields.length && !context.children.get(node.id)?.length) return null;
  return <article className={styles.surfaceEntity}>
    {imageUrl && <>
      <button type="button" className={styles.surfaceEntityImageButton}
        aria-label={t({ en: `Preview image${imageAlt ? `: ${imageAlt}` : ''}`, zh: `预览图片${imageAlt ? `：${imageAlt}` : ''}` })}
        onClick={() => setImageOpen(true)}>
        <img src={imageUrl} alt={imageAlt} loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} />
      </button>
      <Modal opened={imageOpen} onClose={() => setImageOpen(false)} size="xl"
        title={imageAlt || t({ en: 'Image preview', zh: '图片预览' })}>
        <img className={styles.surfaceGalleryModalImage} src={imageUrl} alt={imageAlt} referrerPolicy="no-referrer" draggable={false} />
      </Modal>
    </>}
    <div className={styles.surfaceEntityBody}>
      {(title || subtitle) && <div className={styles.surfaceEntityHead}>
        {title && <Text className={styles.surfaceEntityTitle}><RichText inline text={title} /></Text>}
        {subtitle && <Text className={styles.surfaceEntitySubtitle}><RichText inline text={subtitle} /></Text>}
      </div>}
      {description && <Text className={styles.surfaceEntityDescription}><RichText text={description} /></Text>}
      {fields.length > 0 && <dl className={styles.surfaceEntityFields}>
        {fields.map((field, index) => {
          const label = asText(resolve(field.label, context));
          const value = asText(resolve(field.value, context));
          if (!label && !value) return null;
          return <div key={`${node.id}-field-${index}`}>
            <dt><RichText inline text={label} /></dt>
            <dd><RichText inline text={value} /></dd>
          </div>;
        })}
      </dl>}
      {(context.children.get(node.id) || []).map((child) => <Node key={child.id} node={child} context={context} />)}
      {showAction && <Button size="compact-sm" radius="xl" variant="default"
        onClick={() => action && executeAction(action, context)}><RichText inline text={actionLabel} /></Button>}
    </div>
  </article>;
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

function GalleryTile({ image, index, onOpen }: { image: GalleryImage; index: number; onOpen(): void }) {
  const t = useLanguage();
  const [failed, setFailed] = useState(false);
  return <figure className={styles.surfaceGalleryItem}>
    {failed ? <div className={styles.surfaceGalleryFailed} role="status">
      {t({ en: 'Image unavailable', zh: '图片不可用' })}
    </div> : <button type="button" className={styles.surfaceGalleryButton}
      aria-label={image.alt || t({ en: `Preview image ${index + 1}`, zh: `预览第 ${index + 1} 张图片` })}
      onClick={onOpen}>
      <img src={image.src} alt={image.alt} loading="lazy" decoding="async"
        referrerPolicy="no-referrer" draggable={false} onError={() => setFailed(true)} />
    </button>}
    {(image.caption || image.sourceUrl) && <figcaption>
      {image.caption && <span><RichText inline text={image.caption} /></span>}
      {image.sourceUrl && <a href={image.sourceUrl} target="_blank" rel="noopener noreferrer">
        {t({ en: 'Image source', zh: '图片来源' })}
      </a>}
    </figcaption>}
  </figure>;
}

function ImageGalleryNode({ node, context }: { node: IntelligentUiNode; context: RenderContext }) {
  const t = useLanguage();
  const [selected, setSelected] = useState<number | null>(null);
  const images = galleryImages(node, context);
  if (!images.length) return null;
  const label = asText(resolve(node.label ?? node.title, context));
  const columns = Math.min(4, Math.max(1, Math.round(asNumber(resolve(node.columns, context), images.length === 1 ? 1 : 2))));
  const current = selected == null ? null : images[selected];
  return <section className={styles.surfaceGallery} aria-label={label || t({ en: 'Image gallery', zh: '图片集' })}>
    {label && <Text className={styles.surfaceGalleryLabel}><RichText inline text={label} /></Text>}
    <div className={styles.surfaceGalleryGrid} style={{ '--surface-gallery-columns': columns } as CSSProperties}>
      <GalleryTile key={`${images[0].src}-0`} image={images[0]} index={0} onOpen={() => setSelected(0)} />
      {images.length > 1 && <div className={styles.surfaceGalleryStrip}>
        {images.slice(1).map((image, index) => <GalleryTile key={`${image.src}-${index + 1}`} image={image} index={index + 1}
          onOpen={() => setSelected(index + 1)} />)}
      </div>}
    </div>
    <Modal opened={selected !== null} onClose={() => setSelected(null)} size="xl"
      title={current?.caption || current?.alt || label || t({ en: 'Image preview', zh: '图片预览' })}>
      {current && <img className={styles.surfaceGalleryModalImage} src={current.src} alt={current.alt} referrerPolicy="no-referrer" draggable={false} />}
    </Modal>
  </section>;
}

function Node({ node, context }: { node: IntelligentUiNode; context: RenderContext }) {
  const t = useLanguage();
  if (!resolveVisible(node, context)) return null;
  if (!SUPPORTED.has(String(node.type))) return <Unsupported node={node} />;
  const kids = context.children.get(node.id) || [];
  switch (node.type) {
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
      /* A badge child is the panel's live readout chip: it belongs in the
         head row opposite the title (the "Q = 5.0" slot), not as a body row.
         A panel carrying a chart is a widget card — its title belongs inside
         the card even at the surface root, where a plain panel's title would
         only repeat the tool row's label. */
      const badges = kids.filter((child) => child.type === 'badge');
      const hasViz = kids.some((child) => child.type === 'visualization' || child.type === 'chart');
      const showHeadTitles = Boolean(title || description)
        && (node.id !== context.surfaceRootId || hasViz);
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
      return <SurfaceSlider label={label} readout={display} min={min} max={max} step={step} value={value}
        onChange={(next) => { if (bind) setBoundValue(context, bind, next); }} />;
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
      if (context.readOnly && action.type === 'prompt') return null;
      return <Button size="compact-sm" radius="xl"
        variant={node.primary === true ? 'filled' : 'default'}
        onClick={() => executeAction(action, context)}><RichText inline text={label} /></Button>;
    }
    case 'table': return <MarkdownSafeTable node={node} context={context} />;
    case 'steps': return <Steps node={node} context={context} />;
    case 'accordion': return <Accordion node={node} context={context} />;
    case 'image': return <ImageNode node={node} context={context} />;
    case 'tabs': return <TabsNode node={node} context={context} />;
    case 'entity': return <EntityNode node={node} context={context} />;
    case 'image-gallery': return <ImageGalleryNode node={node} context={context} />;
    case 'visualization':
    case 'chart': return <VisualizationNode node={node} context={context} />;
    case 'learning': return <Learning node={node} />;
    case 'openui':
      return typeof node.source === 'string'
        ? <Suspense fallback={<div className={styles.inlineSurfacePending} role="status">
          {t({ en: 'Preparing interactive result…', zh: '正在准备交互结果…' })}
        </div>}><OpenUiBlock source={node.source} /></Suspense>
        : <Unsupported node={node} />;
    case 'physics':
    case 'demonstration': {
      const title = asText(resolve(node.title, context));
      const source =
        node.type === 'physics'
          ? {
              kind: 'physics' as const,
              scene: asText(node.scene),
              parameters: isRecord(node.parameters)
                ? node.parameters
                : {
                    separation: node.separation,
                    wavelength: node.wavelength,
                    aperture: node.aperture,
                  },
            }
          : { kind: 'demonstration' as const, program: node.program };
      return <Suspense fallback={<div className={styles.inlineSurfacePending} role="status">
        {t({ en: 'Preparing simulation…', zh: '正在准备模拟…' })}
      </div>}><Simulation source={source} title={title || undefined} /></Suspense>;
    }
    default: return <Unsupported node={node} />;
  }
}

export default function Surface({ source, title, tools = [] }: {
  source: string;
  title?: string;
  tools?: ReadonlyArray<unknown>;
}) {
  const t = useLanguage();
  const readOnly = useContext(TranscriptReadOnlyContext);
  const nodes = useMemo(() => surfaceNodes(source), [source]);
  const defaults = useMemo(() => initialStateForNodes(nodes), [nodes]);
  const children = useMemo(() => childMap(nodes), [nodes]);
  const nodesById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const [state, setState] = useState<IntelligentUiState>(defaults);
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
    nodesById,
    tools,
    readOnly,
    surfaceRootId: roots.length === 1 && roots[0].type === 'panel' ? roots[0].id : undefined,
  };
  return <section className={styles.surface} data-surface
    aria-label={title || t({ en: 'Interactive result', zh: '交互结果' })}>
    <Stack gap={10}>
      {roots.map((node) => <Node key={node.id} node={node} context={context} />)}
    </Stack>
  </section>;
}
