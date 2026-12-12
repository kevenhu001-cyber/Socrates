import LiveFigure from '../LiveFigure';
import { PendingFigure } from '../PendingFigure';
import { RichText } from '../Markdown';
import { Box, Modal, Text, useComputedColorScheme } from '@mantine/core';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { EChartsType } from 'echarts';
import { visualizationTableRows, normalizeVisualizationSpec } from '@socrates/core/visualizationNormalize';
import { useLanguage } from '../../../lib/language';
import styles from '../chat.module.css';
import { truncateLabel } from './labels';
import { mermaidText } from './mermaidText';
import { optionForChart, type VizColors } from './options';
import { asVisualizationSpec, type VizSpec, type VizShape } from './spec';
import { chartPrefersCanvas, visualizationRendererKind } from './rendererKind';
import { installVisualizationMath } from './typesetMath';

const MermaidDiagram = lazy(() => import('../Mermaid'));
const PlotlyChart = lazy(() => import('./engines').then(({ PlotlyChart }) => ({ default: PlotlyChart })));
const ThreeScene = lazy(() => import('./engines').then(({ ThreeScene }) => ({ default: ThreeScene })));
const SemanticFigure = lazy(() => import('./engines').then(({ SemanticFigure }) => ({ default: SemanticFigure })));
const GeoConstruction = lazy(() => import('./geo').then(({ GeoConstruction }) => ({ default: GeoConstruction })));
const WhiteboardNotes = lazy(() => import('./geo').then(({ WhiteboardNotes }) => ({ default: WhiteboardNotes })));

/**
 * Native renderer for `visualization` surface nodes.
 *
 * The node vocabulary, normalization and option building are shared with the
 * legacy client (`@socrates/core/visualizationNormalize`, `./options`), so a
 * stored surface draws the same figure in both apps. Three engines cover the
 * real templates:
 *
 *  - ECharts for the cartesian/share families (`function`, `line`, `bar`, …);
 *  - mermaid for the structure families (`flowchart`, `concept_map`, …);
 *  - a sandboxed frame for `svg_illustration` and `interactive_simulation`,
 *    which carry their own document.
 *
 * `geometry` gets a small native SVG pass because it is the one semantic
 * template that appears in stored sessions. Anything else falls back to the
 * surface's explicit "needs a renderer" note rather than vanishing.
 */

type Props = {
  template: string;
  title: string;
  payload: Record<string, unknown>;
  caption?: string;
  accessibilitySummary?: string;
};

function readToken(name: string, fallback: string) {
  if (typeof document === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function chartPalette(dark: boolean): VizColors {
  return {
    text: readToken('--mantine-color-text', dark ? '#f5f5f5' : '#111111'),
    muted: readToken('--mantine-color-dimmed', dark ? '#b3b3b3' : '#5c5c5c'),
    line: dark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.12)',
    grid: dark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 0, 0, 0.05)',
    surface: readToken('--sc-panel', dark ? '#212121' : '#ffffff'),
    primary: readToken('--sc-brand-fill', dark ? '#4baffb' : '#2c67c5'),
    secondary: dark ? '#2dd4bf' : '#0d9488',
    comparison: dark ? '#a78bfa' : '#7c3aed',
    highlight: dark ? '#fbbf24' : '#f59e0b',
    baseline: dark ? '#94a3b8' : '#64748b',
    success: readToken('--mantine-color-teal-6', dark ? '#2dd4bf' : '#0c996e'),
    danger: readToken('--mantine-color-red-6', dark ? '#f87171' : '#e5484d'),
  };
}

function hasChartData(spec: VizSpec) {
  const payload = spec.payload;
  if (spec.template === 'function') return Array.isArray(payload.functions) && payload.functions.length > 0;
  if (spec.template === 'heatmap' || spec.template === 'radar') {
    return Array.isArray(payload.values) || Array.isArray(payload.series);
  }
  return Array.isArray(payload.series) && payload.series.length > 0;
}

type ChartHandle = EChartsType;

function Chart({ spec, large }: { spec: VizSpec; large?: boolean }) {
  const t = useLanguage();
  const host = useRef<HTMLDivElement>(null);
  const dark = useComputedColorScheme('light', { getInitialValueInEffect: true }) === 'dark';
  const [chart, setChart] = useState<ChartHandle | null>(null);
  const [failed, setFailed] = useState(false);
  const [table, setTable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const empty = !hasChartData(spec);
  const renderer = chartPrefersCanvas(spec.template, spec.payload) ? 'canvas' : 'svg';

  useEffect(() => {
    const element = host.current;
    if (!element || empty) return;
    let cancelled = false;
    let instance: ChartHandle | undefined;
    let observer: ResizeObserver | undefined;
    let stopMath: (() => void) | undefined;
    import('echarts').then((echarts) => {
      if (cancelled) return;
      instance = echarts.init(element, null, { renderer });
      if (renderer === 'svg') stopMath = installVisualizationMath(element);
      observer = new ResizeObserver(() => instance?.resize());
      observer.observe(element);
      setChart(instance);
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      stopMath?.();
      observer?.disconnect();
      instance?.dispose();
    };
  }, [renderer, empty]);

  useEffect(() => {
    if (!chart || chart.isDisposed()) return;
    const frame = requestAnimationFrame(() => {
      try {
        chart.setOption(optionForChart(spec, chartPalette(dark)), {
          replaceMerge: ['series'], lazyUpdate: true,
        });
        setFailed(false);
      } catch {
        chart.clear();
        setFailed(true);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [chart, dark, spec]);

  if (empty) return <Text size="sm" c="dimmed">{t({ en: 'No data to plot.', zh: '暂无可绘制的数据。' })}</Text>;
  const rows = table ? visualizationTableRows(spec) : [];
  const download = () => {
    if (!chart || chart.isDisposed()) return;
    const link = document.createElement('a');
    const type = renderer === 'svg' ? 'svg' : 'png';
    link.download = (spec.title || 'chart') + '.' + type;
    link.href = chart.getDataURL({ type, pixelRatio: 2 });
    link.click();
  };
  return <div className={styles.inlineFigure}>
    <div hidden={table || failed}>
      {!chart && <PendingFigure />}
      <div ref={host} className={styles.surfaceChartStage} role="img"
        aria-label={spec.accessibilitySummary || spec.title || undefined} />
    </div>
    {failed && !table && <Text size="sm" c="dimmed">{t({ en: 'Check the expression and data range.', zh: '无法绘制，请检查表达式和数据范围。' })}</Text>}
    {table && <div className={styles.tableScroll} tabIndex={0}>
      {rows.length ? <table><tbody>{rows.map((row, index) => <tr key={index}>
        {row.map((cell, col) => <td key={col}><RichText inline text={String(cell ?? '—')} /></td>)}
      </tr>)}</tbody></table> : t({ en: 'No tabular data.', zh: '此图没有表格数据。' })}
    </div>}
    <div className={styles.figureActions}>
      <button onClick={() => setTable(!table)}>{table ? t({ en: 'Chart', zh: '图表' }) : t({ en: 'Data', zh: '数据' })}</button>
      {chart && !failed && !table && <>
        <button onClick={() => chart.dispatchAction({ type: 'restore' })}>{t({ en: 'Reset', zh: '重置' })}</button>
        <button onClick={download}>{t({ en: 'Download', zh: '下载' })}</button>
        {!large && <button onClick={() => setExpanded(true)}>{t({ en: 'Expand', zh: '展开' })}</button>}
      </>}
    </div>
    {expanded && <Modal opened onClose={() => setExpanded(false)} size="95vw" title={spec.title} centered>
      <div className={styles.expandedChart}><Chart spec={spec} large /></div>
    </Modal>}
  </div>;
}

function Diagram({ spec }: { spec: VizSpec }) {
  const code = useMemo(() => mermaidText(spec), [spec]);
  return <div className={styles.surfaceDiagram}>
    <Suspense fallback={<PendingFigure />}>
      <MermaidDiagram code={code} />
    </Suspense>
  </div>;
}

/* ── Sandboxed documents ─────────────────────────────────────────────── */

function containsUnsafeMarkup(source: string, allowScripts: boolean) {
  const tagBan = allowScripts
    ? /<(?:iframe|object|embed|form)\b/i
    : /<(?:script|iframe|object|embed|form)\b/i;
  return tagBan.test(source) ||
    (!allowScripts && /\son\w+\s*=/i.test(source)) ||
    /\b(?:fetch|xmlhttprequest|websocket|sendbeacon|eventsource)\b/i.test(source) ||
    /@import\b/i.test(source);
}

function isAllowedInlineResource(value: string) {
  if (/^(?:javascript|vbscript|livescript|mocha|data\s*:\s*text\/html)/i.test(value)) return false;
  return /^(?:#|data:(?:image\/|font\/)|blob:)/i.test(value);
}

function hasUnsafeResourceReference(source: string, pattern: RegExp) {
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    const value = String(match[1] || match[2] || match[3] || '').trim();
    if (!isAllowedInlineResource(value)) return true;
  }
  return false;
}

function extensionIsSafe(source: string, allowScripts: boolean) {
  if (containsUnsafeMarkup(source, allowScripts)) return false;
  const attrRe = /\b(?:src|href|action|formaction|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  const cssUrlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]+))\s*\)/gi;
  return !hasUnsafeResourceReference(source, attrRe) && !hasUnsafeResourceReference(source, cssUrlRe);
}

/* The frame is its own document, so host theme colours cannot reach it by
   inheritance. Bake the transcript's ink/muted/line/accent as --viz-* custom
   properties: a free-form widget that paints with them sits on the card in
   either scheme instead of bringing its own white page. */
function sandboxDocument(source: string, dark: boolean) {
  if (!extensionIsSafe(source, true)) return '';
  const body = source.replace(/^\uFEFF?\s*<\?xml[^?]*\?>\s*/i, '');
  const csp = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; font-src data:; form-action 'none'; base-uri 'none'";
  const vars = dark
    ? '--viz-ink:#f5f5f5;--viz-muted:#b8b8b8;--viz-line:rgb(255 255 255/.14);--viz-accent:#4baffb;--viz-accent-soft:rgb(75 175 251/.16)'
    : '--viz-ink:#111111;--viz-muted:#5c5c5c;--viz-line:rgb(0 0 0/.12);--viz-accent:#2c67c5;--viz-accent-soft:rgb(44 103 197/.12)';
  const base = `<style>:root{${vars};color-scheme:${dark ? 'dark' : 'light'}}` +
    'html,body{margin:0;padding:0;background:transparent;color:var(--viz-ink);font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif}' +
    'body{padding:12px;box-sizing:border-box}' +
    'body{overflow:auto}' +
    '</style>';
  /* A simulation whose script throws would otherwise stay silent and look
     permanently empty. Report the error to the parent so the card can say why. */
  const bridge = '<script>addEventListener("error",function(e){parent.postMessage({type:"socrates-viz-error",message:String(e.message||"runtime error").slice(0,300)},"*")});addEventListener("unhandledrejection",function(e){parent.postMessage({type:"socrates-viz-error",message:String((e.reason&&(e.reason.message||e.reason))||"unhandled rejection").slice(0,300)},"*")})</script>';
  const sizer = '<script>(function(){function report(){var h=Math.max(document.documentElement?document.documentElement.scrollHeight:0,document.body?document.body.scrollHeight:0);try{parent.postMessage({type:"socrates-viz-size",height:h},"*")}catch(e){}}window.addEventListener("load",function(){setTimeout(report,0)});if(window.ResizeObserver){try{new ResizeObserver(report).observe(document.documentElement)}catch(e){}}})()</script>';
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${csp}">${base}${bridge}${sizer}${body}`;
}

function SandboxedArt({ spec }: { spec: VizSpec }) {
  const t = useLanguage();
  const dark = useComputedColorScheme('light', { getInitialValueInEffect: true }) === 'dark';
  const frame = useRef<HTMLIFrameElement>(null);
  const [error, setError] = useState('');
  const [height, setHeight] = useState<number | null>(null);
  const source = String(spec.payload.source || '');
  const doc = useMemo(() => sandboxDocument(source, dark), [source, dark]);
  useEffect(() => {
    setError('');
    setHeight(null);
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data as { type?: unknown; message?: unknown; height?: unknown } | null;
      if (data?.type === 'socrates-viz-error') setError(String(data.message || '').slice(0, 300));
      else if (data?.type === 'socrates-viz-size' && typeof data.height === 'number' && Number.isFinite(data.height)) {
        const next = Math.min(900, Math.max(160, Math.ceil(data.height)));
        setHeight((current) => (current == null || Math.abs(current - next) > 2 ? next : current));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [doc]);
  if (!doc) {
    return <Text size="sm" c="dimmed">{t({ en: 'This embedded figure could not be displayed safely.', zh: '该嵌入图形无法安全显示。' })}</Text>;
  }
  return <>
    <iframe ref={frame} className={styles.surfaceFrameTall}
      sandbox="allow-scripts" title={spec.title || spec.template} srcDoc={doc}
      style={height ? { height } : undefined} />
    {error && <Text size="xs" c="dimmed">
      {t({ en: `This simulation reported an error: ${error}`, zh: `该交互模拟报告了一个错误：${error}` })}
    </Text>}
  </>;
}

/* ── Geometry ────────────────────────────────────────────────────────── */

function pointOf(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const x = Number(value[0]);
  const y = Number(value[1]);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

function Geometry({ spec }: { spec: VizSpec }) {
  const t = useLanguage();
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    return installVisualizationMath(element);
  }, [spec]);
  const shapes = (Array.isArray(spec.payload.shapes) ? spec.payload.shapes : []) as VizShape[];
  const points: Array<[number, number]> = [];
  for (const shape of shapes) {
    for (const candidate of [shape.at, shape.from, shape.to]) {
      const point = pointOf(candidate);
      if (point) points.push(point);
    }
    for (const candidate of Array.isArray(shape.points) ? shape.points : []) {
      const point = pointOf(candidate);
      if (point) points.push(point);
    }
    const center = pointOf(shape.center);
    const radius = Number(shape.radius);
    if (center && Number.isFinite(radius) && radius > 0) {
      points.push([center[0] - radius, center[1] - radius], [center[0] + radius, center[1] + radius]);
    }
  }
  if (!points.length) {
    return <Text size="sm" c="dimmed">{t({ en: 'This figure has no shapes to draw.', zh: '该图形没有可绘制的元素。' })}</Text>;
  }
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const pad = Math.max(0.4, Math.max(maxX - minX, maxY - minY) * 0.08);
  const width = Math.max(1, maxX - minX) + pad * 2;
  const height = Math.max(1, maxY - minY) + pad * 2;
  /* Data space has y up; SVG has y down. The viewBox flips it once. */
  const viewBox = `${minX - pad} ${-(maxY + pad)} ${width} ${height}`;
  /* SVG text sizes are user units, so scale them to the drawing instead of
     pinning a px value that would dwarf a small plot. */
  const fontSize = Math.min(width, height) * 0.05;
  const dotRadius = fontSize * 0.22;
  const labelOffset = fontSize * 0.5;
  const labels: Array<{ key: string; x: number; y: number; text: string; anchor: 'start' | 'middle' }> = [];
  const label = (x: number, y: number, text: unknown, anchor: 'start' | 'middle' = 'start') => {
    const clean = truncateLabel(text, 20);
    if (clean) labels.push({ key: `${x}-${y}-${clean}`, x, y, text: clean, anchor });
  };
  const shapesRendered = shapes.map((shape, index) => {
    if (shape.type === 'circle') {
      const center = pointOf(shape.center);
      const radius = Number(shape.radius);
      if (!center || !Number.isFinite(radius) || radius <= 0) return null;
      return <circle key={index} cx={center[0]} cy={center[1]} r={radius}
        className={styles.surfaceGeometryStroke} />;
    }
    if (shape.type === 'segment') {
      const from = pointOf(shape.from);
      const to = pointOf(shape.to);
      if (!from || !to) return null;
      label((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, shape.label, 'middle');
      return <line key={index} x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]}
        className={styles.surfaceGeometryStroke} />;
    }
    if (shape.type === 'polygon') {
      const list = (Array.isArray(shape.points) ? shape.points : [])
        .map(pointOf).filter((point): point is [number, number] => Boolean(point));
      if (list.length < 3) return null;
      return <polygon key={index} points={list.map((point) => point.join(',')).join(' ')}
        className={styles.surfaceGeometryShape} />;
    }
    if (shape.type === 'point') {
      const at = pointOf(shape.at);
      if (!at) return null;
      label(at[0] + labelOffset, at[1] + labelOffset * 0.4, shape.label);
      return <circle key={index} cx={at[0]} cy={at[1]} r={dotRadius}
        className={styles.surfaceGeometryDot} />;
    }
    return null;
  });
  return <div ref={host} className={styles.surfaceGeometry} role="img"
    aria-label={spec.accessibilitySummary || spec.title || undefined}>
    <svg viewBox={viewBox} preserveAspectRatio="xMidYMid meet">
      <g transform="scale(1,-1)">{shapesRendered}</g>
      {labels.map((item) => <text key={item.key} x={item.x} y={-item.y} textAnchor={item.anchor}
        fontSize={fontSize} className={styles.surfaceGeometryLabel}>{item.text}</text>)}
    </svg>
  </div>;
}

/* ── Entry ───────────────────────────────────────────────────────────── */

export default function Visualization({ template, title, payload, caption, accessibilitySummary }: Props) {
  const t = useLanguage();
  const spec = useMemo(() => {
    const normalized = normalizeVisualizationSpec({
      version: 1, template, title, payload, caption, accessibilitySummary,
    });
    return asVisualizationSpec(normalized.spec);
  }, [template, title, payload, caption, accessibilitySummary]);

  if (!spec) {
    return <Text size="sm" c="dimmed">{t({ en: 'This figure could not be read.', zh: '该图形无法解析。' })}</Text>;
  }
  const kind = visualizationRendererKind(spec.template);
  const engineFallback = <PendingFigure />;
  const body = spec.template === 'svg_illustration'
    ? <LiveFigure source={String(spec.payload.source || '')} title={accessibilitySummary || title} />
    : kind === 'echarts' ? <Chart spec={spec} />
    : kind === 'mermaid' ? <Diagram spec={spec} />
      : kind === 'extension' ? <SandboxedArt spec={spec} />
        : kind === 'plotly' ? <Suspense fallback={engineFallback}><PlotlyChart spec={spec} /></Suspense>
          : kind === 'three' ? <Suspense fallback={engineFallback}><ThreeScene spec={spec} /></Suspense>
            : kind === 'geogebra' ? <Suspense fallback={engineFallback}><GeoConstruction spec={spec} /></Suspense>
              : kind === 'tldraw' ? <Suspense fallback={engineFallback}><WhiteboardNotes spec={spec} /></Suspense>
                : spec.template === 'geometry' ? <Geometry spec={spec} />
                  : kind === 'semantic' ? <Suspense fallback={engineFallback}><SemanticFigure spec={spec} /></Suspense>
                    : null;
  if (!body) {
    return <Text size="sm" c="dimmed">
      {t({ en: `The "${spec.template}" figure needs a renderer this build does not ship yet.`, zh: `「${spec.template}」图形需要当前版本尚未包含的渲染器。` })}
    </Text>;
  }
  return <Box className={styles.surfaceViz}>
    {spec.title && <Text component="div" className={styles.surfaceVizTitle}><RichText inline text={spec.title} /></Text>}
    {body}
    {spec.caption && <Text size="xs" c="dimmed" component="div" className={styles.surfaceVizCaption}><RichText text={spec.caption} /></Text>}
  </Box>;
}
