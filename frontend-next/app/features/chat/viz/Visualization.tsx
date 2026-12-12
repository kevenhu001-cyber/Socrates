import { Button, Group, Modal, Table, Text, useComputedColorScheme, VisuallyHidden } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { Fragment, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { EChartsType } from 'echarts';
import { normalizeVisualizationSpec } from '@socrates/core/visualizationNormalize';
import { useLanguage } from '../../../lib/language';
import { useAppearance, type ThemeStyle } from '../../../lib/display';
import { IconButton } from '../../../ui/IconButton';
import styles from '../chat.module.css';
import { truncateLabel } from './labels';
import { mermaidText } from './mermaidText';
import { optionForChart, type VizColors } from './options';
import { asVisualizationSpec, type VizSpec, type VizShape } from './spec';
import { chartPrefersCanvas, visualizationRendererKind } from './rendererKind';
import { installVisualizationMath, labelMathHtml } from './typesetMath';
import { FigureCard, FigureStatus } from './FigureCard';
import { figureData } from './figureData';
import { sandboxMathScript } from './sandboxMath';
import { useFrameParking } from './parking';
import { dispatchPrompt } from '../surface/runtime';
import { RichText } from '../Markdown';
import { DataIcon, DownloadIcon, ExpandIcon, ReloadIcon } from '../../../ui/icons';

const MermaidDiagram = lazy(() => import('../Mermaid'));
const PlotlyChart = lazy(() => import('./engines').then(({ PlotlyChart }) => ({ default: PlotlyChart })));
const ThreeScene = lazy(() => import('./engines').then(({ ThreeScene }) => ({ default: ThreeScene })));
const SemanticFigure = lazy(() => import('./semantic').then(({ SemanticFigure }) => ({ default: SemanticFigure })));
const GeoConstruction = lazy(() => import('./geo').then(({ GeoConstruction }) => ({ default: GeoConstruction })));
const Whiteboard = lazy(() => import('./Whiteboard'));

/**
 * Native renderer for `visualization` surface nodes.
 *
 * The node vocabulary, normalization and option building are shared with the
 * legacy client (`@socrates/core/visualizationNormalize`, `./options`), so a
 * stored surface draws the same figure in both apps.
 *
 * Every producer resolves into the same normalized contract before an engine
 * adapter draws it: ECharts for cartesian/share families, Mermaid for
 * structure families, Plotly or Three.js where their interaction model is
 * needed, native SVG for geometry, and a sandboxed frame for document-backed
 * illustration/simulation. Anything without an engine gets an explicit
 * "needs a renderer" note rather than vanishing.
 */

type Props = {
  template: string;
  title: string;
  payload: Record<string, unknown>;
  caption?: string;
  accessibilitySummary?: string;
  showTitle?: boolean;
  chartHeight?: number;
};

function readToken(name: string, fallback: string) {
  if (typeof document === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function chartPalette(dark: boolean, themeStyle: ThemeStyle): VizColors {
  return {
    text: readToken('--mantine-color-text', dark ? '#f5f5f5' : '#111111'),
    muted: readToken('--mantine-color-dimmed', dark ? '#b3b3b3' : '#5c5c5c'),
    line: dark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.12)',
    grid: dark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 0, 0, 0.05)',
    surface: readToken('--sc-panel', themeStyle === 'philosophy'
      ? (dark ? '#201e1b' : '#fcfbf9')
      : (dark ? '#212121' : '#ffffff')),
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

function Chart({ spec, height, onFailure }: { spec: VizSpec; height?: number; onFailure?: () => void }) {
  const t = useLanguage();
  if (!hasChartData(spec)) {
    return <Text size="sm" c="dimmed">{t({ en: 'This chart has no data to plot.', zh: '该图表没有可绘制的数据。' })}</Text>;
  }
  return <ChartStage key={spec.template} spec={spec} height={height} onFailure={onFailure} keyboard />;
}

/* The host div stays mounted for the life of a template: the ECharts
   instance is created once, published through state, and every later spec,
   scheme or motion change lands as a setOption on the same svg root, so a
   bound slider updates the curve in place instead of flashing a reload. */
export function ChartStage({ spec, height, onFailure, keyboard = false }: {
  spec: VizSpec; height?: number; onFailure?: () => void; keyboard?: boolean;
}) {
  const t = useLanguage();
  const host = useRef<HTMLDivElement>(null);
  const [chart, setChart] = useState<EChartsType | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const dark = useComputedColorScheme('light', { getInitialValueInEffect: true }) === 'dark';
  const { themeStyle } = useAppearance();
  const staticMotion = useMediaQuery('(prefers-reduced-motion: reduce), (forced-colors: active)');
  const painted = useRef(false);
  const [renderer] = useState<'canvas' | 'svg'>(() => chartPrefersCanvas(spec.template, spec.payload) ? 'canvas' : 'svg');
  const series = useRef<Array<{ name?: string; data?: unknown[] }>>([]);
  const selected = useRef<{ series: number; point: number } | null>(null);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let cancelled = false;
    let instance: EChartsType | undefined;
    let observer: ResizeObserver | undefined;
    let stopMath: (() => void) | undefined;
    import('./chartEngine').then((echarts) => {
      if (cancelled) return;
      instance = echarts.init(element, null, { renderer });
      observer = new ResizeObserver(() => instance?.resize());
      observer.observe(element);
      if (renderer === 'svg') stopMath = installVisualizationMath(element);
      setChart(instance);
    }).catch(() => { if (!cancelled) setPhase('error'); });
    return () => {
      cancelled = true;
      observer?.disconnect();
      stopMath?.();
      instance?.dispose();
    };
  }, [renderer]);

  useEffect(() => {
    if (!chart || chart.isDisposed()) return;
    try {
      /* Paint the first frame in full before revealing the stage.
         Live simulation frames re-derive their series on every tick; like the
         function figure they merge series+legend and skip animation so the
         svg root, camera and zoom survive each update. */
      const isSimulation = spec.template === 'demonstrationPlot';
      const option = optionForChart(spec, chartPalette(dark, themeStyle), painted.current && !staticMotion && !isSimulation);
      series.current = Array.isArray(option.series) ? option.series : [];
      const updateSeries = painted.current && (spec.template === 'function' || isSimulation);
      chart.setOption(option, updateSeries ? { replaceMerge: ['series', 'legend'] } : { notMerge: true });
      painted.current = true;
      setPhase('ready');
    } catch {
      chart.clear();
      painted.current = false;
      setPhase('error');
    }
  }, [chart, dark, spec, staticMotion, themeStyle]);

  useEffect(() => {
    if (phase === 'error') onFailure?.();
  }, [onFailure, phase]);

  const explore = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!chart || chart.isDisposed() || !series.current.some((entry) => entry.data?.length)) return;
    const prior = selected.current;
    const key = event.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Escape'].includes(key)) return;
    if (key === 'Escape' && !prior) return;
    event.preventDefault();
    event.stopPropagation();
    if (prior) chart.dispatchAction({ type: 'downplay', seriesIndex: prior.series, dataIndex: prior.point });
    if (key === 'Escape') {
      selected.current = null;
      setAnnouncement('');
      chart.dispatchAction({ type: 'hideTip' });
      return;
    }
    const index = Math.max(0, Math.min(series.current.length - 1,
      (prior?.series ?? 0) + (prior && key === 'ArrowDown' ? 1 : prior && key === 'ArrowUp' ? -1 : 0)));
    const entry = series.current[index];
    const length = entry.data?.length ?? 0;
    if (!length) return;
    const point = key === 'Home' ? 0 : key === 'End' ? length - 1 : Math.max(0, Math.min(length - 1,
      (prior?.point ?? 0) + (prior && key === 'ArrowRight' ? 1 : prior && key === 'ArrowLeft' ? -1 : 0)));
    selected.current = { series: index, point };
    chart.dispatchAction({ type: 'highlight', seriesIndex: index, dataIndex: point });
    chart.dispatchAction({ type: 'showTip', seriesIndex: index, dataIndex: point });
    const raw = entry.data?.[point];
    const item = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as { name?: unknown; value?: unknown } : undefined;
    const category = item?.name ?? spec.payload.categories?.[point] ?? spec.payload.indicators?.[point]?.name;
    const value = item?.value ?? raw;
    const read = (result: unknown) => typeof result === 'string' ? result
      : typeof result === 'number' && Number.isFinite(result) ? String(Number(result.toPrecision(6))) : '–';
    setAnnouncement([entry.name, category ?? `${point + 1} / ${length}`,
      Array.isArray(value) ? value.map(read).join(', ') : read(value)].filter(Boolean).join(' · '));
  };

  return <div className={styles.chartViewport}>
    <div ref={host} className={styles.surfaceChartStage} role="img"
      data-render-pending={phase !== 'ready' || undefined}
      style={height == null ? undefined : { height }}
      aria-label={spec.accessibilitySummary || spec.title || undefined}
      tabIndex={keyboard && phase === 'ready' ? 0 : undefined}
      aria-description={keyboard ? t({ en: 'Use the arrow keys to read data points. Escape clears selection.',
        zh: '用方向键读取数据点，按 Escape 取消选择。' }) : undefined}
      onKeyDown={keyboard ? explore : undefined}
      aria-hidden={phase !== 'ready' || undefined} />
    {keyboard && <VisuallyHidden aria-live="polite">{announcement}</VisuallyHidden>}
    {phase === 'loading' && <FigureStatus className={styles.chartStageStatus}>
      {t({ en: 'Drawing chart…', zh: '正在绘制图表…' })}
    </FigureStatus>}
    {phase === 'error' && <FigureStatus pending={false} className={styles.chartStageStatus}>
      {t({ en: 'This chart could not be drawn.', zh: '该图表无法绘制。' })}
    </FigureStatus>}
  </div>;
}

function Diagram({ spec }: { spec: VizSpec }) {
  const t = useLanguage();
  const host = useRef<HTMLDivElement>(null);
  const code = useMemo(() => mermaidText(spec), [spec]);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    return installVisualizationMath(element);
  }, [code]);
  return <div ref={host} className={styles.surfaceDiagram}>
    <Suspense fallback={<FigureStatus>{t({ en: 'Drawing diagram…', zh: '正在绘制图表…' })}</FigureStatus>}>
      <MermaidDiagram code={code} fill />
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

function standaloneSvgSource(source: string) {
  const normalized = source.replace(/^\uFEFF?\s*<\?xml[^?]*\?>\s*/i, '').trim();
  if (!/^<svg\b/i.test(normalized)) return '';
  if (!/<\/svg>\s*$/i.test(normalized) && !/^<svg\b[^>]*\/>\s*$/i.test(normalized)) return '';
  return normalized;
}

/* The frame is its own document, so host theme colours cannot reach it by
   inheritance. Bake the transcript's ink/muted/line/accent as --viz-* custom
   properties: a free-form widget that paints with them sits on the card in
   either scheme instead of bringing its own white page. */
function sandboxDocument(source: string, template: string, title: string, dark: boolean) {
  const allowScripts = template === 'interactive_simulation';
  if (!extensionIsSafe(source, allowScripts)) return '';
  const svg = template === 'svg_illustration' ? standaloneSvgSource(source) : '';
  if (template === 'svg_illustration' && !svg) return '';
  const body = template === 'svg_illustration'
    ? svg.replace(/^<svg\b/i, `<svg role="img" aria-label="${escapeHtml(title)}"`)
    : source.replace(/^\uFEFF?\s*<\?xml[^?]*\?>\s*/i, '');
  const csp = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; font-src data:; form-action 'none'; base-uri 'none'";
  const vars = dark
    ? '--viz-ink:#f5f5f5;--viz-muted:#b8b8b8;--viz-line:rgb(255 255 255/.14);--viz-accent:#4baffb;--viz-accent-soft:rgb(75 175 251/.16)'
    : '--viz-ink:#111111;--viz-muted:#5c5c5c;--viz-line:rgb(0 0 0/.12);--viz-accent:#2c67c5;--viz-accent-soft:rgb(44 103 197/.12)';
  const base = `<style>:root{${vars};color-scheme:${dark ? 'dark' : 'light'}}` +
    'html,body{margin:0;padding:0;background:transparent;color:var(--viz-ink);font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif}' +
    'body{padding:12px;box-sizing:border-box}' +
    (template === 'svg_illustration'
      ? 'html,body{width:100%;height:100%;padding:0;overflow:hidden}body{display:grid;grid-template:100%/100%;place-items:center}'
        + 'body>svg{max-width:100%;max-height:100%}body>svg[viewBox]{width:100%;height:100%}'
      : 'body{overflow:auto}') +
    '</style>';
  /* A simulation whose script throws would otherwise stay silent and look
     permanently empty. Report the error to the parent so the card can say why. */
  const bridge = allowScripts
    ? '<script>addEventListener("error",function(e){parent.postMessage({type:"socrates-viz-error",message:String(e.message||"runtime error").slice(0,300)},"*")});addEventListener("unhandledrejection",function(e){parent.postMessage({type:"socrates-viz-error",message:String((e.reason&&(e.reason.message||e.reason))||"unhandled rejection").slice(0,300)},"*")})</script>'
    : '';
  /* Content-sized frame: report the document height so the parent can size
     the iframe to the widget instead of a fixed tall stage. The SVG case
     centers in a fixed stage and does not report. */
  const sizer = template === 'svg_illustration'
    ? ''
    : `<script>(function(){
      function report(type) {
        var height = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
        parent.postMessage({type:type,height:height},"*");
      }
      addEventListener("load", function(){report("socrates-viz-ready")});
      if (window.ResizeObserver) {
        new ResizeObserver(function(){report("socrates-viz-size")}).observe(document.documentElement);
      }
    })()</script>`;
  /* The frame cannot load KaTeX itself, so labels are typeset by the parent.
     Appended after the body so the initial labels are already parsed. */
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${csp}">${base}${bridge}${body}${sizer}${sandboxMathScript()}`;
}

function escapeHtml(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, (char) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[char]);
}

function SandboxedArt({ spec }: { spec: VizSpec }) {
  const t = useLanguage();
  const dark = useComputedColorScheme('light', { getInitialValueInEffect: true }) === 'dark';
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [height, setHeight] = useState<number | null>(null);
  const { frame, parked } = useFrameParking(loaded && !error);
  const source = String(spec.payload.source || '');
  const isSvg = spec.template === 'svg_illustration';
  const doc = useMemo(
    () => sandboxDocument(source, spec.template, spec.title || '', dark),
    [source, spec.template, spec.title, dark],
  );
  useLayoutEffect(() => { setHeight(null); }, [doc]);
  useLayoutEffect(() => {
    setLoaded(false);
    setError('');
    if (parked) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data as {
        type?: unknown; message?: unknown; height?: unknown; id?: unknown; source?: unknown;
      } | null;
      if (data?.type === 'socrates-viz-math') {
        if (!Number.isSafeInteger(data.id) || typeof data.source !== 'string' || data.source.length > 8_000) return;
        const html = labelMathHtml(data.source);
        frame.current?.contentWindow?.postMessage(
          { type: 'socrates-viz-math-result', id: data.id, html: html ?? '' },
          '*',
        );
        return;
      }
      if (data?.type === 'socrates-viz-error') setError(String(data.message || '').slice(0, 300));
      else if ((data?.type === 'socrates-viz-size' || data?.type === 'socrates-viz-ready') &&
        typeof data.height === 'number' && Number.isFinite(data.height)) {
        const next = Math.min(900, Math.max(160, Math.ceil(data.height)));
        setHeight((current) => (current == null || Math.abs(current - next) > 2 ? next : current));
        if (data.type === 'socrates-viz-ready') setLoaded(true);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [doc, frame, parked]);
  const repair = () => dispatchPrompt(t({
    en: `The visualization "${spec.title || spec.template}" (${spec.template}) could not be displayed. Regenerate it with a complete, self-contained payload.`,
    zh: `可视化「${spec.title || spec.template}」（${spec.template}）无法显示。请用完整、自包含的数据重新生成它。`,
  }));
  if (!doc) {
    return <>
      <Text size="sm" c="dimmed">{t({ en: 'This embedded figure could not be displayed safely.', zh: '该嵌入图形无法安全显示。' })}</Text>
      <Button size="compact-xs" variant="subtle" onClick={repair}>
        {t({ en: 'Fix with AI', zh: '让 AI 修复' })}
      </Button>
    </>;
  }
  const pending = parked || !loaded;
  return <>
    <div className={styles.chartViewport} aria-busy={pending && !error || undefined}>
      <iframe ref={frame} className={isSvg ? styles.surfaceFrame : styles.surfaceFrameTall}
        sandbox="allow-scripts" title={spec.title || spec.template}
        srcDoc={parked ? undefined : doc} onLoad={isSvg && !parked ? () => setLoaded(true) : undefined}
        data-render-pending={pending || undefined} aria-hidden={pending || undefined}
        tabIndex={pending ? -1 : undefined}
        style={height && !isSvg ? { height } : undefined} />
      {pending && !error && <FigureStatus className={styles.chartStageStatus}>
        {t({ en: 'Rendering figure…', zh: '正在渲染图形…' })}
      </FigureStatus>}
    </div>
    {error && <Group gap={6}>
      <Text size="xs" c="dimmed">
        {t({ en: `This simulation reported an error: ${error}`, zh: `该交互模拟报告了一个错误：${error}` })}
      </Text>
      <Button size="compact-xs" variant="subtle" onClick={repair}>
        {t({ en: 'Fix with AI', zh: '让 AI 修复' })}
      </Button>
    </Group>}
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
  /* The legacy renderer drew the coordinate axes through the origin when it
     fell inside the plot; the frame keeps the shape labels readable as
     coordinates instead of an abstract scatter. */
  const left = minX - pad;
  const right = maxX + pad;
  const bottom = minY - pad;
  const top = maxY + pad;
  const axes = <>
    {bottom <= 0 && top >= 0 && <line x1={left} y1={0} x2={right} y2={0} className={styles.surfaceGeometryAxis} />}
    {left <= 0 && right >= 0 && <line x1={0} y1={bottom} x2={0} y2={top} className={styles.surfaceGeometryAxis} />}
  </>;
  return <div ref={host} className={styles.surfaceGeometry} role="img"
    aria-label={spec.accessibilitySummary || spec.title || undefined}>
    <svg viewBox={viewBox} preserveAspectRatio="xMidYMid meet">
      <g transform="scale(1,-1)">{axes}{shapesRendered}</g>
      {labels.map((item) => <text key={item.key} x={item.x} y={-item.y} textAnchor={item.anchor}
        fontSize={fontSize} className={styles.surfaceGeometryLabel}>{item.text}</text>)}
    </svg>
  </div>;
}

/* ── Entry ───────────────────────────────────────────────────────────── */

function downloadFigure(blob: Blob, title: string, extension: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = (title.replace(/[\\/:*?"<>|]/g, '-').trim().slice(0, 96) || 'figure') + '.' + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function csvCell(value: string) {
  // Spreadsheet importers otherwise interpret model-supplied labels as formulas.
  const numeric = /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value);
  const safe = !numeric && /^\s*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export default function Visualization({ template, title, payload, caption, accessibilitySummary, showTitle, chartHeight }: Props) {
  const t = useLanguage();
  const stage = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [showData, setShowData] = useState(false);
  const [revision, setRevision] = useState(0);
  const [exportFailed, setExportFailed] = useState(false);
  const [chartFailed, setChartFailed] = useState(false);
  const handleFailure = useCallback(() => {
    setChartFailed(true);
    setShowData(true);
  }, []);
  const spec = useMemo(() => {
    const normalized = normalizeVisualizationSpec({
      version: 1, template, title, payload, caption, accessibilitySummary,
    });
    return asVisualizationSpec(normalized.spec);
  }, [template, title, payload, caption, accessibilitySummary]);
  const data = useMemo(() => showData && spec ? figureData(spec, {
    category: t({ en: 'Category', zh: '类别' }),
    value: t({ en: 'Value', zh: '数值' }),
    series: t({ en: 'Series', zh: '数据系列' }),
  }) : null, [showData, spec, t]);

  if (!spec) {
    return <Text size="sm" c="dimmed">{t({ en: 'This figure could not be read.', zh: '该图形无法解析。' })}</Text>;
  }
  const kind = visualizationRendererKind(spec.template);
  const engineFallback = <FigureStatus>{t({ en: 'Rendering figure…', zh: '正在渲染图形…' })}</FigureStatus>;
  const canShowData = hasChartData(spec) || Boolean(spec.payload.items?.length);
  const canExport = kind === 'echarts' || kind === 'mermaid' || kind === 'three' || kind === 'geogebra' || spec.template === 'geometry';
  const useActions = kind !== 'extension' && kind !== 'tldraw';
  const body = (inDialog = false) => kind === 'echarts' ? <Chart spec={spec} height={inDialog ? undefined : chartHeight} onFailure={inDialog ? undefined : handleFailure} />
    : kind === 'mermaid' ? <Diagram spec={spec} />
      : kind === 'extension' ? <SandboxedArt spec={spec} />
        : kind === 'plotly' ? <Suspense fallback={engineFallback}><PlotlyChart spec={spec} /></Suspense>
          : kind === 'three' ? <Suspense fallback={engineFallback}><ThreeScene spec={spec} /></Suspense>
            : kind === 'geogebra' ? <Suspense fallback={engineFallback}><GeoConstruction spec={spec} /></Suspense>
              : kind === 'tldraw' ? <Suspense fallback={engineFallback}><Whiteboard spec={spec} /></Suspense>
                : spec.template === 'geometry' ? <Geometry spec={spec} />
                  : kind === 'semantic' ? <Suspense fallback={engineFallback}><SemanticFigure spec={spec} /></Suspense>
                    : null;
  const name = spec.title || t({ en: 'Figure', zh: '图形' });
  const exportImage = () => {
    const content = stage.current;
    if (!content) return;
    setExportFailed(false);
    const svg = content.querySelector('svg');
    if (svg) {
      const copy = svg.cloneNode(true) as SVGSVGElement;
      copy.setAttribute('color', getComputedStyle(svg).color);
      if (kind !== 'echarts' && kind !== 'mermaid') {
        const rendered = svg.querySelectorAll('path, line, circle, polygon, polyline, text, rect');
        copy.querySelectorAll('path, line, circle, polygon, polyline, text, rect').forEach((element, index) => {
          const style = getComputedStyle(rendered[index]);
          for (const key of ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'fill-opacity', 'font-size', 'font-weight']) {
            const value = style.getPropertyValue(key);
            if (value && !value.includes('url(')) element.setAttribute(key, value);
          }
        });
      }
      downloadFigure(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }), name, 'svg');
      return;
    }
    const canvas = content.querySelector('canvas');
    if (!canvas) { setExportFailed(true); return; }
    try {
      canvas.dispatchEvent(new Event('socrates-capture-figure'));
      canvas.toBlob((blob) => {
        if (blob) downloadFigure(blob, name, 'png');
        else setExportFailed(true);
      });
    } catch { setExportFailed(true); }
  };
  const reset = () => { setRevision((value) => value + 1); setExportFailed(false); setChartFailed(false); };
  const repair = () => dispatchPrompt(t({
    en: `The Visualization card "${spec.title || spec.template}" (${spec.template}) failed to render. Regenerate it with valid, complete data for that template.`,
    zh: `可视化卡片「${spec.title || spec.template}」（${spec.template}）渲染失败。请用该模板所需的完整有效数据重新生成。`,
  }));
  return <FigureCard title={showTitle || spec.title !== title ? spec.title : undefined}
    label={spec.title} caption={spec.caption ? <RichText text={spec.caption} /> : undefined}
    actions={(useActions || spec.template === 'svg_illustration') && <div className={styles.figureUtilities}>
      {canShowData && <Button size="compact-xs" variant="subtle" aria-pressed={showData}
        className={styles.figureDataButton} leftSection={<DataIcon size={15} aria-hidden />}
        onClick={() => setShowData((value) => !value)}>
        {t({ en: 'Data', zh: '数据' })}
      </Button>}
      {useActions && <IconButton compact className={styles.vizIconButton} aria-label={t({ en: 'Reset figure', zh: '重置图形' })}
        title={t({ en: 'Reset figure', zh: '重置图形' })} onClick={reset}><ReloadIcon size={16} aria-hidden /></IconButton>}
      {canExport && <IconButton compact className={styles.vizIconButton} aria-label={t({ en: 'Download figure', zh: '下载图形' })}
        title={t({ en: 'Download figure', zh: '下载图形' })} onClick={exportImage}><DownloadIcon size={16} aria-hidden /></IconButton>}
      <IconButton compact className={styles.vizIconButton} aria-label={t({ en: 'Expand figure', zh: '放大图形' })}
        title={t({ en: 'Expand figure', zh: '放大图形' })} onClick={() => setExpanded(true)}><ExpandIcon size={16} aria-hidden /></IconButton>
    </div>}>
    <div ref={stage}><Fragment key={revision}>{body()}</Fragment></div>
    {expanded && <Modal opened onClose={() => setExpanded(false)} size="min(88rem, 96vw)" title={name}>
      <div className={styles.figureExpanded}>{body(true)}</div>
    </Modal>}
    {exportFailed && <Text role="status" size="xs" c="dimmed">{t({ en: 'The figure is not ready to download.', zh: '图形尚未就绪，暂时无法下载。' })}</Text>}
    {chartFailed && <Group gap={6} role="status">
      <Text size="xs" c="dimmed">{t({ en: 'The chart could not be drawn.', zh: '图表无法绘制。' })}</Text>
      <Button size="compact-xs" variant="subtle" onClick={reset}>
        {t({ en: 'Retry', zh: '重试' })}
      </Button>
      <Button size="compact-xs" variant="subtle" onClick={repair}>
        {t({ en: 'Fix with AI', zh: '让 AI 修复' })}
      </Button>
    </Group>}
    {showData && data && <div className={styles.figureData}>
      <div className={styles.surfaceTableWrap}><Table className={styles.surfaceTable}
        aria-label={t({ en: 'Figure data', zh: '图形数据' })}>
        <Table.Thead><Table.Tr>{data.headings.map((label, index) => <Table.Th key={index} scope="col">{label}</Table.Th>)}</Table.Tr></Table.Thead>
        <Table.Tbody>{data.rows.slice(0, 100).map((row, index) => <Table.Tr key={index}>
          {row.map((cell, column) => <Table.Td key={column}>{cell || '–'}</Table.Td>)}
        </Table.Tr>)}</Table.Tbody>
      </Table></div>
      <Group justify="space-between" gap={6}>
        {data.rows.length > 100 && <Text size="xs" c="dimmed">{t({ en: 'Showing the first 100 rows.', zh: '显示前 100 行。' })}</Text>}
        <Button size="compact-xs" variant="subtle" onClick={() => {
          const content = [data.headings, ...data.rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
          downloadFigure(new Blob(['\ufeff', content], { type: 'text/csv;charset=utf-8' }), name, 'csv');
        }}>{t({ en: 'Download CSV', zh: '下载 CSV' })}</Button>
      </Group>
    </div>}
  </FigureCard>;
}
