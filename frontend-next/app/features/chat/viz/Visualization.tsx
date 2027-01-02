import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';
import { downloadFile as downloadFigure, downloadCsvRows } from '../../../lib/download';
import { Table } from '@heroui/react/table';
import { useResolvedAppearance } from '../../../lib/display';
import { Menu } from '../../../ui/Menu';
import { SurfaceSegments } from '../surface/SurfaceControls';

import { useMediaQuery } from '@mantine/hooks';
import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import type { EChartsType } from 'echarts';
import { normalizeVisualizationSpec } from '@socrates/core/visualizationNormalize';
import { useLanguage } from '../../../lib/language';
import styles from '../chat.module.css';
import figureStyles from '../figureContent.module.css';
import { truncateLabel } from './labels';
import { mermaidText } from './mermaidText';
import { normalizeFunction, optionForChart } from './options';
import { FunctionReadout } from './FunctionReadout';
import { navigableIndices, nextNavSelection, type NavSelection } from './chartSelection';
import { chartPalette, vizVars } from './themeColors';
import { asVisualizationSpec, type VizSpec, type VizShape } from './spec';
import {
  chartPrefersCanvas,
  visualizationRendererKind,
  type VisualizationRendererKind,
} from './rendererKind';
import { installVisualizationMath, labelMathHtml } from './typesetMath';
import {
  FigureCard,
  FigureErrorBoundary,
  FigureFailure as FigureFailureRow,
  FigureStatus,
} from './FigureCard';
import { figureData, type FigureData } from './figureData';
import { sandboxMathScript } from './sandboxMath';
import { useFrameParking } from './parking';
import { dispatchPrompt } from '../surface/runtime';
import { isStaticDrawing } from '../drawingPreview';
import { RichText } from '../RichText';
import { DataIcon, DownloadIcon, ReloadIcon } from '../../../ui/icons';

const LiveFigure = lazy(() => import('../LiveFigure'));
const MermaidDiagram = lazy(() => import('../Mermaid'));
const PlotlyChart = lazy(() =>
  import('./engines').then(({ PlotlyChart }) => ({ default: PlotlyChart })),
);
const ThreeScene = lazy(() =>
  import('./engines').then(({ ThreeScene }) => ({ default: ThreeScene })),
);
const SemanticFigure = lazy(() =>
  import('./semantic').then(({ SemanticFigure }) => ({ default: SemanticFigure })),
);
const GeoConstruction = lazy(() =>
  import('./geo').then(({ GeoConstruction }) => ({ default: GeoConstruction })),
);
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
  embedded?: boolean;
  chartHeight?: number;
  live?: boolean;
};

function serializedKey(value: unknown, prefix: string) {
  try {
    const serialized = JSON.stringify(value);
    if (serialized) return `${prefix}:${serialized}`;
  } catch {
    // empty-catch: intentional — fall through to the type-tagged representation below.
  }
  return `${prefix}:${typeof value}`;
}

function stableContentKeys(values: readonly unknown[], prefix: string) {
  const seen = new Map<string, number>();
  return values.map((value) => {
    const base = serializedKey(value, prefix);
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    return occurrence ? `${base}#${occurrence}` : base;
  });
}

function hasChartData(spec: VizSpec) {
  const payload = spec.payload;
  if (spec.template === 'function')
    return Array.isArray(payload.functions) && payload.functions.length > 0;
  if (spec.template === 'heatmap' || spec.template === 'radar') {
    return Array.isArray(payload.values) || Array.isArray(payload.series);
  }
  return Array.isArray(payload.series) && payload.series.length > 0;
}

function ChartAnnouncement({
  selectionReadout,
  announcement,
}: Readonly<{ selectionReadout: boolean; announcement: string }>) {
  if (!selectionReadout) {
    return (
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
    );
  }
  if (!announcement) return null;
  return (
    <div className={figureStyles.chartSelectionReadout} aria-live="polite">
      {announcement}
    </div>
  );
}

function Chart({
  spec,
  height,
  live,
  onFailure,
}: Readonly<{ spec: VizSpec; height?: number; live?: boolean; onFailure?: () => void }>) {
  const t = useLanguage();
  if (
    !hasChartData(spec) ||
    (['line', 'bar'].includes(spec.template) &&
      !spec.payload.series?.some((series) => Array.isArray(series?.data) && series.data.some(Number.isFinite)))
  ) {
    return (
      <Typography.Paragraph size="sm" color="muted">
        {t({ en: 'This chart has no data to plot.', zh: '该图表没有可绘制的数据。' })}
      </Typography.Paragraph>
    );
  }
  return (
    <ChartStage
      key={spec.template}
      spec={spec}
      height={height}
      live={live}
      onFailure={onFailure}
      keyboard
    />
  );
}

const EXPLORATION_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'Escape',
]);

function printableValue(result: unknown) {
  if (typeof result === 'string') return result;
  if (typeof result === 'number' && Number.isFinite(result))
    return String(Number(result.toPrecision(6)));
  if (typeof result === 'boolean' || typeof result === 'bigint') return String(result);
  return '';
}

function chartPointAnnouncement(
  entry: { name?: string; data?: unknown[] },
  selection: NavSelection,
  spec: VizSpec,
) {
  const raw = entry.data?.[selection.point];
  const seriesName = printableValue(entry.name);
  const ordinal = `${selection.ordinal + 1} / ${selection.count}`;
  /* Cartesian [x, y] rows read with their authored axis names. */
  if (
    Array.isArray(raw) &&
    (spec.template === 'function' || spec.template === 'demonstrationPlot')
  ) {
    const xLabel = printableValue(spec.payload.xLabel) || 'x';
    const yLabel = printableValue(spec.payload.yLabel) || 'y';
    return [
      seriesName,
      ordinal,
      `${xLabel}: ${printableValue(raw[0])}`,
      `${yLabel}: ${printableValue(raw[1])}`,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  const item =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as { name?: unknown; value?: unknown })
      : undefined;
  const category =
    item?.name ??
    spec.payload.categories?.[selection.point] ??
    spec.payload.indicators?.[selection.point]?.name;
  const value = item?.value ?? raw;
  const categoryLabel = printableValue(category) || ordinal;
  const valueLabel = Array.isArray(value)
    ? value.map(printableValue).filter(Boolean).join(', ')
    : printableValue(value);
  return [seriesName, categoryLabel, valueLabel || '–'].filter(Boolean).join(' · ');
}

/* The host div stays mounted for the life of a template: the ECharts
   instance is created once, published through state, and every later spec,
   scheme or motion change lands as a setOption on the same svg root, so a
   bound slider updates the curve in place instead of flashing a reload. */
export function ChartStage({
  spec,
  height,
  onFailure,
  live = false,
  keyboard = false,
  selectionReadout = false,
}: Readonly<{
  spec: VizSpec;
  height?: number;
  onFailure?: () => void;
  live?: boolean;
  keyboard?: boolean;
  /** Show the selection announcement as a visible row under the chart. */
  selectionReadout?: boolean;
}>) {
  const t = useLanguage();
  const instructionsId = useId();
  const host = useRef<HTMLDivElement>(null);
  const [chart, setChart] = useState<EChartsType | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const dark = useResolvedAppearance() === 'dark';
  const staticMotion = useMediaQuery('(prefers-reduced-motion: reduce), (forced-colors: active)');
  const palette = useMemo(() => chartPalette(dark), [dark]);
  const painted = useRef(false);
  const [renderer] = useState<'canvas' | 'svg'>(() =>
    chartPrefersCanvas(spec.template, spec.payload) ? 'canvas' : 'svg',
  );
  const series = useRef<Array<{ name?: string; data?: unknown[] }>>([]);
  const selected = useRef<{ series: number; point: number } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  /* The function plot is normalized once per spec and shared by the option
     builder and the evaluate readout — a malformed spec surfaces as the
     stage error, not a second throw outside the paint guard. */
  const functionPlot = useMemo(() => {
    if (spec.template !== 'function') return undefined;
    try {
      return normalizeFunction(spec);
    } catch {
      return null;
    }
  }, [spec]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let cancelled = false;
    let instance: EChartsType | undefined;
    let observer: ResizeObserver | undefined;
    let stopMath: (() => void) | undefined;
    let frame = 0;
    let visibility: IntersectionObserver | undefined;
    const mount = async () => {
      try {
        const engine = await import('./chartEngine');
        if (cancelled) return;
        const plot = engine.init(element, null, { renderer });
        instance = plot;
        observer = new ResizeObserver(() => {
          if (frame) return;
          frame = requestAnimationFrame(() => {
            frame = 0;
            const { clientWidth: width, clientHeight: height } = element;
            if (!width || !height || plot.isDisposed()) return;
            if (width !== plot.getWidth() || height !== plot.getHeight()) plot.resize();
          });
        });
        observer.observe(element);
        if (renderer === 'svg') stopMath = installVisualizationMath(element);
        setChart(plot);
      } catch {
        if (!cancelled) setPhase('error');
      }
    };
    // Reserve layout immediately, but initialize each chart just once near
    // the viewport. Keep it mounted on scroll to preserve zoom and selection.
    if (typeof IntersectionObserver === 'undefined') void mount();
    else {
      visibility = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          visibility?.disconnect();
          void mount();
        },
        { rootMargin: '480px 0px' },
      );
      visibility.observe(element);
    }
    return () => {
      cancelled = true;
      visibility?.disconnect();
      observer?.disconnect();
      cancelAnimationFrame(frame);
      stopMath?.();
      instance?.dispose();
    };
  }, [renderer, attempt]);

  useEffect(() => {
    if (!chart || chart.isDisposed()) return;
    try {
      /* Paint the first frame in full before revealing the stage.
         Live simulation frames re-derive their series on every tick; like the
         function figure they merge series+legend and skip animation so the
         svg root, camera and zoom survive each update. */
      const continuous = live || spec.template === 'demonstrationPlot';
      if (spec.template === 'function' && functionPlot === null)
        throw new Error('Invalid function plot');
      const option = optionForChart(
        spec,
        palette,
        painted.current && !staticMotion && !continuous,
        undefined,
        spec.template === 'function' ? (functionPlot ?? undefined) : undefined,
        live,
      );
      series.current = Array.isArray(option.series) ? option.series : [];
      /* Any fresh option install invalidates the highlighted point — same
         index may now carry a different value. Clear it silently rather
         than announce a stale read; playback must not spam the region. */
      if (selected.current) {
        chart.dispatchAction({
          type: 'downplay',
          seriesIndex: selected.current.series,
          dataIndex: selected.current.point,
        });
        chart.dispatchAction({ type: 'hideTip' });
        chart.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' });
        selected.current = null;
        setAnnouncement('');
      }
      const updateSeries = painted.current && (spec.template === 'function' || continuous);
      chart.setOption(
        option,
        updateSeries ? { replaceMerge: ['series', 'legend'] } : { notMerge: true },
      );
      painted.current = true;
      setPhase('ready');
    } catch {
      chart.clear();
      painted.current = false;
      setPhase('error');
    }
  }, [chart, palette, functionPlot, spec, staticMotion, live]);

  useEffect(() => {
    if (phase === 'error') onFailure?.();
  }, [onFailure, phase]);

  /* Single path for selecting or clearing a highlighted point, used by both
     keyboard navigation and plot taps. */
  const applySelection = useCallback(
    (selection: NavSelection | null) => {
      if (!chart || chart.isDisposed()) return;
      const prior = selected.current;
      if (prior)
        chart.dispatchAction({
          type: 'downplay',
          seriesIndex: prior.series,
          dataIndex: prior.point,
        });
      if (!selection) {
        selected.current = null;
        setAnnouncement('');
        chart.dispatchAction({ type: 'hideTip' });
        chart.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' });
        return;
      }
      const entry = series.current[selection.series];
      if (!entry) return;
      selected.current = { series: selection.series, point: selection.point };
      chart.dispatchAction({
        type: 'highlight',
        seriesIndex: selection.series,
        dataIndex: selection.point,
      });
      chart.dispatchAction({
        type: 'showTip',
        seriesIndex: selection.series,
        dataIndex: selection.point,
      });
      setAnnouncement(chartPointAnnouncement(entry, selection, spec));
    },
    [chart, spec],
  );

  const explore = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!chart || chart.isDisposed() || !series.current.some((entry) => entry.data?.length)) return;
    const prior = selected.current;
    const key = event.key;
    if (!EXPLORATION_KEYS.has(key)) return;
    if (key === 'Escape' && !prior) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === 'Escape') {
      applySelection(null);
      return;
    }
    /* Navigation runs over real points only — gap separators and stem
       baseline vertices are drawing artefacts that never get selected. */
    applySelection(nextNavSelection(key, prior, series.current, spec));
  };

  /* Tap-to-inspect on simulation plots: pick the nearest real navigable
     sample in screen pixels; a second tap on the same point clears. */
  useEffect(() => {
    if (
      !chart ||
      chart.isDisposed() ||
      !selectionReadout ||
      spec.template !== 'demonstrationPlot' ||
      phase !== 'ready'
    )
      return;
    const tap = (event: { offsetX: number; offsetY: number }) => {
      if (!chart.containPixel({ gridIndex: 0 }, [event.offsetX, event.offsetY])) return;
      let best: NavSelection | null = null;
      let bestDistance = Infinity;
      series.current.forEach((entry, seriesIndex) => {
        const valids = navigableIndices(spec, seriesIndex, entry.data);
        valids.forEach((pointIndex, ordinal) => {
          const raw = entry.data?.[pointIndex];
          if (!Array.isArray(raw)) return;
          const x = Number(raw[0]);
          const y = Number(raw[1]);
          if (!Number.isFinite(x) || !Number.isFinite(y)) return;
          const pixel = chart.convertToPixel({ gridIndex: 0 }, [x, y]);
          if (!Array.isArray(pixel) || !chart.containPixel({ gridIndex: 0 }, pixel)) return;
          const distance = (pixel[0] - event.offsetX) ** 2 + (pixel[1] - event.offsetY) ** 2;
          if (distance < bestDistance) {
            bestDistance = distance;
            best = { series: seriesIndex, point: pointIndex, ordinal, count: valids.length };
          }
        });
      });
      if (!best) return;
      const hit: NavSelection = best;
      const prior = selected.current;
      applySelection(prior?.series === hit.series && prior?.point === hit.point ? null : hit);
    };
    const zr = chart.getZr();
    zr.on('click', tap);
    return () => {
      zr.off('click', tap);
    };
  }, [applySelection, chart, phase, selectionReadout, spec]);

  return (
    <div className={styles.chartViewport}>
      <div
        ref={host}
        className={styles.surfaceChartStage}
        role={keyboard ? 'application' : undefined}
        data-render-pending={phase === 'loading' || undefined}
        hidden={phase === 'error'}
        style={height == null ? undefined : { height }}
        aria-label={spec.accessibilitySummary || spec.title || undefined}
        tabIndex={keyboard && phase === 'ready' ? 0 : undefined}
        aria-describedby={keyboard ? instructionsId : undefined}
        onKeyDown={keyboard ? explore : undefined}
        aria-hidden={phase !== 'ready' || undefined}
      />
      {keyboard && (
        <span className="sr-only" id={instructionsId}>
          {t({
            en: 'Use the arrow keys to read data points. Escape clears selection.',
            zh: '用方向键读取数据点，按 Escape 取消选择。',
          })}
        </span>
      )}
      {keyboard && (
        <ChartAnnouncement selectionReadout={selectionReadout} announcement={announcement} />
      )}
      {phase === 'ready' && spec.template === 'function' && chart && functionPlot && (
        <FunctionReadout chart={chart} dark={dark} normalized={functionPlot} />
      )}
      {phase === 'loading' && (
        <FigureStatus className={styles.chartStageStatus}>
          {t({ en: 'Drawing chart…', zh: '正在绘制图表…' })}
        </FigureStatus>
      )}
      {phase === 'error' && (
        <div className={styles.vizFail}>
          <FigureFailureRow
            actions={
              <HeroButton
                variant="ghost"
                size="sm"
                onPress={() => {
                  painted.current = false;
                  setPhase('loading');
                  setAttempt((value) => value + 1);
                }}
              >
                {t({ en: 'Retry', zh: '重试' })}
              </HeroButton>
            }
          >
            {t({ en: 'This chart could not be drawn.', zh: '该图表无法绘制。' })}
          </FigureFailureRow>
        </div>
      )}
    </div>
  );
}

function Diagram({ spec }: Readonly<{ spec: VizSpec }>) {
  const t = useLanguage();
  const host = useRef<HTMLDivElement>(null);
  const code = useMemo(() => mermaidText(spec), [spec]);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    return installVisualizationMath(element);
  }, [code]);
  return (
    <div ref={host} className={styles.surfaceDiagram}>
      <Suspense
        fallback={<FigureStatus>{t({ en: 'Drawing diagram…', zh: '正在绘制图表…' })}</FigureStatus>}
      >
        <MermaidDiagram code={code} fill />
      </Suspense>
    </div>
  );
}

/* ── Sandboxed documents ─────────────────────────────────────────────── */

function containsUnsafeMarkup(source: string, allowScripts: boolean) {
  /* Mirrors the server's extension_safety tag ban in services/visualization.ts:
     meta refresh could self-navigate the frame; foreignObject would smuggle an
     HTML subtree into static SVG art. `<metadata>` stays allowed — the \b after
     the tag name keeps it from matching. */
  const tagBan = allowScripts
    ? /<(?:iframe|object|embed|form|meta)\b/i
    : /<(?:script|iframe|object|embed|form|meta|foreignObject)\b/i;
  return (
    tagBan.test(source) ||
    (!allowScripts && /\son\w+\s*=/i.test(source)) ||
    /\b(?:fetch|xmlhttprequest|websocket|sendbeacon|eventsource)\b/i.test(source) ||
    /@import\b/i.test(source)
  );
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
  const attrRe =
    /\b(?:src|href|action|formaction|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  const cssUrlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]+))\s*\)/gi;
  return (
    !hasUnsafeResourceReference(source, attrRe) && !hasUnsafeResourceReference(source, cssUrlRe)
  );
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
  const body =
    template === 'svg_illustration'
      ? svg.replace(/^<svg\b/i, `<svg role="img" aria-label="${escapeHtml(title)}"`)
      : source.replace(/^\uFEFF?\s*<\?xml[^?]*\?>\s*/i, '');
  const csp =
    "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; font-src data:; form-action 'none'; base-uri 'none'";
  const vars = vizVars(dark);
  const base =
    `<style>:root{${vars};color-scheme:${dark ? 'dark' : 'light'}}` +
    'html,body{margin:0;padding:0;background:transparent;color:var(--viz-ink);font-family:"PingFang SC","Microsoft YaHei","Noto Sans CJK SC","Source Han Sans SC","Noto Sans SC",SimHei,ui-sans-serif,system-ui,sans-serif}' +
    'body{padding:16px;box-sizing:border-box}' +
    (template === 'svg_illustration'
      ? 'html,body{width:100%;height:100%;padding:0;overflow:hidden}body{display:grid;grid-template:100%/100%;place-items:center}' +
        'body>svg{max-width:100%;max-height:100%}body>svg[viewBox]{width:100%;height:100%}'
      : 'body{overflow:auto}') +
    '</style>';
  /* A simulation whose script throws would otherwise stay silent and look
     permanently empty. Report the error to the parent so the card can say why. */
  const bridge = allowScripts
    ? '<script>addEventListener("error",function(e){parent.postMessage({type:"socrates-viz-error",message:String(e.message||"runtime error").slice(0,300)},"*")});addEventListener("unhandledrejection",function(e){parent.postMessage({type:"socrates-viz-error",message:String((e.reason&&(e.reason.message||e.reason))||"unhandled rejection").slice(0,300)},"*")})</script>'
    : '';
  /* Content-sized frame: report the document height so the parent can size
     the iframe to the widget instead of a fixed tall stage. The SVG case
     reports its own aspect ratio — the drawing then stands at its natural
     proportions rather than letterboxing inside a fixed-height stage. */
  const sizer =
    template === 'svg_illustration'
      ? `<script>(function(){
      function aspect() {
        var svg = document.querySelector("svg");
        if (!svg) return 0;
        var box = svg.viewBox && svg.viewBox.baseVal;
        function units(name) {
          var raw = svg.getAttribute(name) || "";
          return /%$/.test(raw) ? 0 : parseFloat(raw) || 0;
        }
        var w = (box && box.width) || units("width");
        var h = (box && box.height) || units("height");
        return w > 0 && h > 0 ? h / w : 0;
      }
      function report() {
        var ratio = aspect();
        if (ratio > 0)
          parent.postMessage({type:"socrates-viz-size",height:Math.max(1,Math.round(window.innerWidth*ratio))},"*");
      }
      addEventListener("load", report);
      if (window.ResizeObserver) new ResizeObserver(report).observe(document.documentElement);
    })()</script>`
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
  return printableValue(value).replace(
    /[&<>"']/g,
    (char) =>
      (
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }) as Record<
          string,
          string
        >
      )[char],
  );
}

type SandboxFrameMessage = {
  type?: unknown;
  message?: unknown;
  height?: unknown;
  id?: unknown;
  source?: unknown;
} | null;

function sandboxMessageText(value: unknown) {
  return printableValue(value) || 'runtime error';
}

function updateMeasuredHeight(
  data: SandboxFrameMessage,
  setHeight: (updater: (current: number | null) => number | null) => void,
  setLoaded: (loaded: boolean) => void,
) {
  if (data?.type !== 'socrates-viz-size' && data?.type !== 'socrates-viz-ready') return;
  if (typeof data.height !== 'number' || !Number.isFinite(data.height)) return;
  const next = Math.min(900, Math.max(160, Math.ceil(data.height)));
  setHeight((current) => (current == null || Math.abs(current - next) > 2 ? next : current));
  if (data.type === 'socrates-viz-ready') setLoaded(true);
}

function handleSandboxMessage(
  event: MessageEvent,
  frame: RefObject<HTMLIFrameElement | null>,
  setError: (error: string) => void,
  setHeight: (updater: (current: number | null) => number | null) => void,
  setLoaded: (loaded: boolean) => void,
) {
  /* Sandboxed frames run on an opaque origin, which postMessage serializes
     as the string "null". The exact-window source check is still required:
     origin alone cannot distinguish two sandboxed figures. */
  if (event.origin !== 'null' || event.source !== frame.current?.contentWindow) return;
  const data = event.data as SandboxFrameMessage;
  if (data?.type === 'socrates-viz-math') {
    if (
      !Number.isSafeInteger(data.id) ||
      typeof data.source !== 'string' ||
      data.source.length > 8_000
    )
      return;
    const html = labelMathHtml(data.source, 'mathml');
    frame.current?.contentWindow?.postMessage(
      // NOSONAR: an opaque sandbox origin has no serialized target origin; this exact contentWindow is the only recipient.
      { type: 'socrates-viz-math-result', id: data.id, html: html ?? '' },
      '*',
    );
    return;
  }
  if (data?.type === 'socrates-viz-error') {
    setError(sandboxMessageText(data.message).slice(0, 300));
    return;
  }
  updateMeasuredHeight(data, setHeight, setLoaded);
}

function SandboxedArt({ spec }: Readonly<{ spec: VizSpec }>) {
  const t = useLanguage();
  const dark = useResolvedAppearance() === 'dark';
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
  useLayoutEffect(() => {
    setHeight(null);
  }, [doc]);
  useLayoutEffect(() => {
    setLoaded(false);
    setError('');
    if (parked) return;
    const onMessage = (event: MessageEvent) =>
      handleSandboxMessage(event, frame, setError, setHeight, setLoaded);
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [doc, frame, parked]);
  const repair = () =>
    dispatchPrompt(
      t({
        en: `The visualization "${spec.title || spec.template}" (${spec.template}) could not be displayed. Regenerate it with a complete, self-contained payload.`,
        zh: `可视化「${spec.title || spec.template}」（${spec.template}）无法显示。请用完整、自包含的数据重新生成它。`,
      }),
    );
  if (!doc) {
    return (
      <>
        <Typography.Paragraph size="sm" color="muted">
          {t({
            en: 'This embedded figure could not be displayed safely.',
            zh: '该嵌入图形无法安全显示。',
          })}
        </Typography.Paragraph>
        <HeroButton variant="ghost" size="sm" onPress={repair}>
          {t({ en: 'Fix with AI', zh: '让 AI 修复' })}
        </HeroButton>
      </>
    );
  }
  const pending = parked || !loaded;
  return (
    <>
      <div className={styles.chartViewport} aria-busy={(pending && !error) || undefined}>
        <iframe
          ref={frame}
          className={isSvg ? styles.surfaceFrame : styles.surfaceFrameTall}
          sandbox="allow-scripts"
          title={spec.title || spec.template}
          srcDoc={parked ? undefined : doc}
          onLoad={isSvg && !parked ? () => setLoaded(true) : undefined}
          data-render-pending={pending || undefined}
          aria-hidden={pending || undefined}
          tabIndex={pending ? -1 : undefined}
          style={height ? { height } : undefined}
        />
        {pending && !error && (
          <FigureStatus className={styles.chartStageStatus}>
            {t({ en: 'Rendering figure…', zh: '正在渲染图形…' })}
          </FigureStatus>
        )}
      </div>
      {error && (
        <div className="flex items-center flex-wrap" style={{ gap: 6 }}>
          <Typography.Paragraph size="xs" color="muted">
            {t({
              en: `This simulation reported an error: ${error}`,
              zh: `该交互模拟报告了一个错误：${error}`,
            })}
          </Typography.Paragraph>
          <HeroButton variant="ghost" size="sm" onPress={repair}>
            {t({ en: 'Fix with AI', zh: '让 AI 修复' })}
          </HeroButton>
        </div>
      )}
    </>
  );
}

/* ── Geometry ────────────────────────────────────────────────────────── */

function pointOf(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const x = Number(value[0]);
  const y = Number(value[1]);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

type GeometryPoint = [number, number];
type GeometryLabel = {
  key: string;
  x: number;
  y: number;
  text: string;
  anchor: 'start' | 'middle';
};

function shapeExtentPoints(shape: VizShape): GeometryPoint[] {
  const points: GeometryPoint[] = [];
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
  return points;
}

function geometryPoints(shapes: readonly VizShape[]) {
  return shapes.flatMap(shapeExtentPoints);
}

function geometryBounds(points: readonly GeometryPoint[]) {
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const pad = Math.max(0.4, Math.max(maxX - minX, maxY - minY) * 0.08);
  const width = Math.max(1, maxX - minX) + pad * 2;
  const height = Math.max(1, maxY - minY) + pad * 2;
  return { minX, maxX, minY, maxY, pad, width, height };
}

type GeometryLabeler = (x: number, y: number, text: unknown, anchor?: 'start' | 'middle') => void;

function renderGeometryShape(
  shape: VizShape,
  key: string,
  label: GeometryLabeler,
  dotRadius: number,
  labelOffset: number,
) {
  if (shape.type === 'circle') {
    const center = pointOf(shape.center);
    const radius = Number(shape.radius);
    if (!center || !Number.isFinite(radius) || radius <= 0) return null;
    label(center[0], center[1] + radius + labelOffset * 1.1, shape.label, 'middle');
    return (
      <circle
        key={key}
        cx={center[0]}
        cy={center[1]}
        r={radius}
        className={styles.surfaceGeometryStroke}
      />
    );
  }
  if (shape.type === 'segment') {
    const from = pointOf(shape.from);
    const to = pointOf(shape.to);
    if (!from || !to) return null;
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const length = Math.hypot(dx, dy) || 1;
    let nx = -dy / length;
    let ny = dx / length;
    /* Prefer the side above the segment so its label never sits on the line. */
    if (ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    label(
      (from[0] + to[0]) / 2 + nx * labelOffset * 1.3,
      (from[1] + to[1]) / 2 + ny * labelOffset * 1.3,
      shape.label,
      'middle',
    );
    return (
      <line
        key={key}
        x1={from[0]}
        y1={from[1]}
        x2={to[0]}
        y2={to[1]}
        className={styles.surfaceGeometryStroke}
      />
    );
  }
  if (shape.type === 'polygon') {
    const list = (Array.isArray(shape.points) ? shape.points : [])
      .map(pointOf)
      .filter((point): point is GeometryPoint => Boolean(point));
    if (list.length < 3) return null;
    if (shape.label) {
      const cx = list.reduce((sum, point) => sum + point[0], 0) / list.length;
      const cy = list.reduce((sum, point) => sum + point[1], 0) / list.length;
      label(cx, cy, shape.label, 'middle');
    }
    return (
      <polygon
        key={key}
        points={list.map((point) => point.join(',')).join(' ')}
        className={styles.surfaceGeometryShape}
      />
    );
  }
  if (shape.type === 'point') {
    const at = pointOf(shape.at);
    if (!at) return null;
    label(at[0] + labelOffset, at[1] + labelOffset * 0.4, shape.label);
    return (
      <circle key={key} cx={at[0]} cy={at[1]} r={dotRadius} className={styles.surfaceGeometryDot} />
    );
  }
  return null;
}

function geometryAxes(left: number, right: number, bottom: number, top: number) {
  return (
    <>
      {bottom <= 0 && top >= 0 && (
        <line x1={left} y1={0} x2={right} y2={0} className={styles.surfaceGeometryAxis} />
      )}
      {left <= 0 && right >= 0 && (
        <line x1={0} y1={bottom} x2={0} y2={top} className={styles.surfaceGeometryAxis} />
      )}
    </>
  );
}

function Geometry({ spec }: Readonly<{ spec: VizSpec }>) {
  const t = useLanguage();
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    return installVisualizationMath(element);
  }, [spec]);
  const shapes = (Array.isArray(spec.payload.shapes) ? spec.payload.shapes : []) as VizShape[];
  const points = geometryPoints(shapes);
  if (!points.length) {
    return (
      <Typography.Paragraph size="sm" color="muted">
        {t({ en: 'This figure has no shapes to draw.', zh: '该图形没有可绘制的元素。' })}
      </Typography.Paragraph>
    );
  }
  const { minX, maxX, minY, maxY, pad, width, height } = geometryBounds(points);
  /* Data space has y up; SVG has y down. The viewBox flips it once. */
  const viewBox = `${minX - pad} ${-(maxY + pad)} ${width} ${height}`;
  /* SVG text sizes are user units, so scale them to the drawing instead of
    pinning a px value that would dwarf a small plot. */
  const fontSize = Math.min(width, height) * 0.045;
  const dotRadius = fontSize * 0.22;
  const labelOffset = fontSize * 0.5;
  const labels: GeometryLabel[] = [];
  const label: GeometryLabeler = (x, y, text, anchor = 'start') => {
    const clean = truncateLabel(text, 20);
    if (clean) labels.push({ key: `${x}-${y}-${clean}`, x, y, text: clean, anchor });
  };
  const shapeKeys = stableContentKeys(shapes, 'geometry-shape');
  const shapesRendered = shapes.map((shape, index) =>
    renderGeometryShape(shape, shapeKeys[index], label, dotRadius, labelOffset),
  );
  /* The legacy renderer drew the coordinate axes through the origin when it
    fell inside the plot; the frame keeps the shape labels readable as
    coordinates instead of an abstract scatter. */
  const axes = geometryAxes(minX - pad, maxX + pad, minY - pad, maxY + pad);
  const accessibleName =
    spec.accessibilitySummary || spec.title || t({ en: 'Geometry figure', zh: '几何图形' });
  const labelKeys = stableContentKeys(labels, 'geometry-label');
  return (
    <div ref={host} className={styles.surfaceGeometry}>
      <svg
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={accessibleName}
      >
        <title>{accessibleName}</title>
        <g transform="scale(1,-1)">
          {axes}
          {shapesRendered}
        </g>
        {labels.map((item, index) => (
          <text
            key={labelKeys[index]}
            x={item.x}
            y={-item.y}
            textAnchor={item.anchor}
            fontSize={fontSize}
            className={styles.surfaceGeometryLabel}
          >
            {item.text}
          </text>
        ))}
      </svg>
    </div>
  );
}

/* ── Entry ───────────────────────────────────────────────────────────── */

const INLINE_EXPORT_PROPS = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'fill-opacity',
  'font-size',
  'font-weight',
] as const;

function inlineSvgExportStyles(svg: SVGSVGElement, copy: SVGSVGElement) {
  const selector = 'path, line, circle, polygon, polyline, text, rect';
  const rendered = svg.querySelectorAll(selector);
  copy.querySelectorAll(selector).forEach((element, index) => {
    const style = getComputedStyle(rendered[index]);
    for (const key of INLINE_EXPORT_PROPS) {
      const value = style.getPropertyValue(key);
      if (value && !value.includes('url(')) element.setAttribute(key, value);
    }
  });
}

function exportSvgFigure(content: HTMLElement, kind: VisualizationRendererKind, name: string) {
  const svg = content.querySelector('svg');
  if (!svg) return false;
  const copy = svg.cloneNode(true) as SVGSVGElement;
  /* Formula overlays are a screen rendering aid. Restore the vector text they
     hid so the downloaded SVG stays portable instead of embedding HTML. */
  for (const overlay of copy.querySelectorAll('foreignObject[data-viz-math]')) {
    const source = overlay.previousElementSibling;
    if (source?.localName === 'text') {
      (source as SVGTextElement).style.opacity =
        (overlay as SVGElement).dataset.vizSourceOpacity ?? '';
    }
    overlay.remove();
  }
  copy.setAttribute('color', getComputedStyle(svg).color);
  if (kind !== 'echarts' && kind !== 'mermaid') inlineSvgExportStyles(svg, copy);
  downloadFigure(
    new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }),
    name,
    'svg',
  );
  return true;
}

function exportCanvasFigure(content: HTMLElement, name: string, onFailure: () => void) {
  const canvas = content.querySelector('canvas');
  if (!canvas) {
    onFailure();
    return;
  }
  try {
    canvas.dispatchEvent(new Event('socrates-capture-figure'));
    canvas.toBlob((blob) => {
      if (blob) downloadFigure(blob, name, 'png');
      else onFailure();
    });
  } catch {
    onFailure();
  }
}

type VisualizationBodyOptions = Readonly<{
  kind: VisualizationRendererKind;
  spec: VizSpec;
  chartHeight?: number;
  live?: boolean;
  onFailure?: () => void;
  engineFallback: ReactNode;
}>;

function visualizationBody({
  kind,
  spec,
  chartHeight,
  live,
  onFailure,
  engineFallback,
}: VisualizationBodyOptions): ReactNode {
  if (kind === 'echarts') {
    return <Chart spec={spec} height={chartHeight} live={live} onFailure={onFailure} />;
  }
  if (kind === 'mermaid') return <Diagram spec={spec} />;
  if (kind === 'extension') return <SandboxedArt spec={spec} />;
  if (spec.template === 'geometry') return <Geometry spec={spec} />;
  if (kind === 'plotly')
    return (
      <Suspense fallback={engineFallback}>
        <PlotlyChart spec={spec} />
      </Suspense>
    );
  if (kind === 'three')
    return (
      <Suspense fallback={engineFallback}>
        <ThreeScene spec={spec} />
      </Suspense>
    );
  if (kind === 'geogebra')
    return (
      <Suspense fallback={engineFallback}>
        <GeoConstruction spec={spec} />
      </Suspense>
    );
  if (kind === 'tldraw')
    return (
      <Suspense fallback={engineFallback}>
        <Whiteboard spec={spec} />
      </Suspense>
    );
  if (kind === 'semantic')
    return (
      <Suspense fallback={engineFallback}>
        <SemanticFigure spec={spec} />
      </Suspense>
    );
  return null;
}

function FigureOutcome({
  exportFailed,
  chartFailed,
  onReset,
  onRepair,
}: Readonly<{
  exportFailed: boolean;
  chartFailed: boolean;
  onReset: () => void;
  onRepair: () => void;
}>) {
  const t = useLanguage();
  if (chartFailed) {
    return (
      <FigureFailureRow
        actions={
          <>
            <HeroButton variant="ghost" size="sm" onPress={onReset}>
              {t({ en: 'Retry', zh: '重试' })}
            </HeroButton>
            <HeroButton variant="ghost" size="sm" onPress={onRepair}>
              {t({ en: 'Fix with AI', zh: '让 AI 修复' })}
            </HeroButton>
          </>
        }
      >
        {t({ en: 'The chart could not be drawn.', zh: '图表无法绘制。' })}
      </FigureFailureRow>
    );
  }
  if (exportFailed) {
    return (
      <output className={styles.figureStatus}>
        <span className="text-xs text-muted">
          {t({ en: 'The figure is not ready to download.', zh: '图形尚未就绪，暂时无法下载。' })}
        </span>
      </output>
    );
  }
  return null;
}

function FigureDataSection({ data }: Readonly<{ data: FigureData }>) {
  const t = useLanguage();
  const headingKeys = stableContentKeys(data.headings, 'heading');
  const rows = data.rows.slice(0, 100);
  const rowKeys = stableContentKeys(rows, 'row');
  const label = t({ en: 'Figure data', zh: '图形数据' });
  return (
    <div className={styles.figureData}>
      <Table>
        <Table.ScrollContainer
          className={styles.surfaceTableWrap}
          role="region"
          tabIndex={0}
          aria-label={label}
        >
          <Table.Content className={styles.surfaceTable} aria-label={label}>
            <Table.Header>
              {data.headings.map((label, index) => (
                <Table.Column key={headingKeys[index]} isRowHeader={index === 0}>
                  <RichText inline text={label} />
                </Table.Column>
              ))}
            </Table.Header>
            <Table.Body>
              {rows.map((row, index) => {
                const cellKeys = stableContentKeys(row, 'cell');
                return (
                  <Table.Row key={rowKeys[index]}>
                    {row.map((cell, column) => (
                      <Table.Cell key={cellKeys[column]}>
                        <RichText inline text={cell || '–'} />
                      </Table.Cell>
                    ))}
                  </Table.Row>
                );
              })}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
      <Typography.Paragraph size="sm" color="muted">
        {data.rows.length > rows.length
          ? t({
              en: `First ${rows.length} of ${data.rows.length} rows`,
              zh: `前 ${rows.length} 行，共 ${data.rows.length} 行`,
            })
          : t({
              en: `${rows.length} row${rows.length === 1 ? '' : 's'}`,
              zh: `共 ${rows.length} 行`,
            })}
      </Typography.Paragraph>
    </div>
  );
}

// Incomplete tool arguments may only paint through the inert SVG renderer.
// Committed nodes and historical documents share the validated card path.
export default function Visualization({
  streaming,
  ...props
}: Readonly<Props & { streaming?: boolean }>) {
  const t = useLanguage();
  /* Renderer crashes degrade to this card's fallback — a malformed payload must
     never unmount the transcript (the surface path has its own boundary). */
  const fallback = (
    <FigureStatus pending={false}>
      {t({ en: 'This figure could not be displayed.', zh: '该图形无法显示。' })}
    </FigureStatus>
  );
  if (streaming) {
    const source = props.payload.source;
    if (props.template !== 'svg_illustration' || typeof source !== 'string') return null;
    return (
      <FigureErrorBoundary fallback={fallback}>
        <LiveFigure source={source} streaming />
      </FigureErrorBoundary>
    );
  }
  return (
    <FigureErrorBoundary fallback={fallback}>
      <VisualizationCard {...props} />
    </FigureErrorBoundary>
  );
}

function VisualizationCard({
  template,
  title,
  payload,
  caption,
  accessibilitySummary,
  showTitle,
  embedded,
  chartHeight,
  live,
}: Readonly<Props>) {
  const t = useLanguage();
  const stage = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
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
      version: 1,
      template,
      title,
      payload,
      caption,
      accessibilitySummary,
    });
    return asVisualizationSpec(normalized.spec);
  }, [template, title, payload, caption, accessibilitySummary]);
  const data = useMemo(
    () =>
      showData && spec
        ? figureData(spec, {
            category: t({ en: 'Category', zh: '类别' }),
            value: t({ en: 'Value', zh: '数值' }),
            series: t({ en: 'Series', zh: '数据系列' }),
          })
        : null,
    [showData, spec, t],
  );

  if (!spec) {
    return (
      <Typography.Paragraph size="sm" color="muted">
        {t({ en: 'This figure could not be read.', zh: '该图形无法解析。' })}
      </Typography.Paragraph>
    );
  }
  const kind = visualizationRendererKind(spec.template);
  const engineFallback = (
    <FigureStatus>{t({ en: 'Rendering figure…', zh: '正在渲染图形…' })}</FigureStatus>
  );
  const canShowData = hasChartData(spec) || Boolean(spec.payload.items?.length);
  const canExport =
    kind === 'echarts' ||
    kind === 'mermaid' ||
    kind === 'three' ||
    kind === 'geogebra' ||
    spec.template === 'geometry';
  const useActions = kind !== 'extension' && kind !== 'tldraw';
  const body = () =>
    visualizationBody({
      kind,
      spec,
      chartHeight,
      live,
      onFailure: handleFailure,
      engineFallback,
    });
  const name = spec.title || t({ en: 'Figure', zh: '图形' });
  const exportImage = () => {
    const content = stage.current;
    if (!content) return;
    setExportFailed(false);
    if (exportSvgFigure(content, kind, name)) return;
    exportCanvasFigure(content, name, () => setExportFailed(true));
  };
  const reset = () => {
    setShowData(false);
    setRevision((value) => value + 1);
    setExportFailed(false);
    setChartFailed(false);
  };
  const repair = () =>
    dispatchPrompt(
      t({
        en: `The Visualization card "${spec.title || spec.template}" (${spec.template}) failed to render. Regenerate it with valid, complete data for that template.`,
        zh: `可视化卡片「${spec.title || spec.template}」（${spec.template}）渲染失败。请用该模板所需的完整有效数据重新生成。`,
      }),
    );
  const cardTitle = showTitle || spec.title !== title ? spec.title : undefined;
  const captionContent =
    spec.caption && spec.caption !== name ? <RichText text={spec.caption} /> : undefined;
  const source = spec.payload.source;
  if (
    spec.template === 'svg_illustration' &&
    isStaticDrawing(source) &&
    standaloneSvgSource(source) &&
    extensionIsSafe(source, false)
  ) {
    return (
      <Suspense fallback={engineFallback}>
        <LiveFigure
          source={source}
          title={name}
          description={accessibilitySummary?.trim() || name}
          caption={captionContent}
          showTitle={showTitle && !embedded && Boolean(spec.title)}
        />
      </Suspense>
    );
  }
  const table = showData && data ? <FigureDataSection data={data} /> : null;
  const showActions = useActions || canShowData || canExport;
  const downloadCsv = () => {
    if (!data) return;
    downloadCsvRows(name, [data.headings, ...data.rows]);
  };
  return (
    <FigureCard
      stageRef={stageRef}
      title={cardTitle}
      label={name}
      caption={captionContent}
      viewControl={
        live &&
        canShowData && (
          <SurfaceSegments
            aria-label={t({ en: 'Chart view', zh: '图表视图' })}
            value={showData ? 'data' : 'chart'}
            onChange={(view) => setShowData(view === 'data')}
            options={[
              { value: 'chart', label: t({ en: 'Chart', zh: '图表' }) },
              { value: 'data', label: t({ en: 'Data', zh: '数据' }) },
            ]}
          />
        )
      }
      actions={
        showActions && (
          <>
            {canShowData && (
              <Menu.Item
                leftSection={<DataIcon size={16} aria-hidden />}
                onClick={() => setShowData(!showData)}
              >
                {table
                  ? t({ en: 'Show chart', zh: '查看图表' })
                  : t({ en: 'Data', zh: '查看数据' })}
              </Menu.Item>
            )}
            {table && (
              <Menu.Item leftSection={<DownloadIcon size={16} aria-hidden />} onClick={downloadCsv}>
                {t({ en: 'Download CSV', zh: '下载 CSV' })}
              </Menu.Item>
            )}
            {useActions && (
              <Menu.Item leftSection={<ReloadIcon size={16} aria-hidden />} onClick={reset}>
                {t({ en: 'Reset figure', zh: '重置图形' })}
              </Menu.Item>
            )}
            {canExport && (
              <Menu.Item leftSection={<DownloadIcon size={16} aria-hidden />} onClick={exportImage}>
                {t({ en: 'Download figure', zh: '下载图形' })}
              </Menu.Item>
            )}
          </>
        )
      }
    >
      {/* Keep the plot mounted at its measured size so data inspection preserves zoom and selection. */}
      <div className={styles.figureViews}>
        <div ref={stage} inert={Boolean(table)}>
          <Fragment key={revision}>{body()}</Fragment>
        </div>
        {table}
      </div>
      <FigureOutcome
        exportFailed={exportFailed}
        chartFailed={chartFailed}
        onReset={reset}
        onRepair={repair}
      />
    </FigureCard>
  );
}
