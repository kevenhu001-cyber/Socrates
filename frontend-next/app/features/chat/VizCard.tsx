import { sampleFunction } from '@socrates/core/visualizationMath';
import { normalizeFunctionExpression } from '@socrates/core/visualizationNormalize';
import { Menu, Modal, useComputedColorScheme, VisuallyHidden } from '@mantine/core';
import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertIcon,
  CheckIcon,
  CodeIcon,
  CopyIcon,
  ExpandIcon,
  PreviewIcon,
  ReloadIcon,
} from '../../ui/icons';
import { useLanguage } from '../../lib/language';
import { useCopyFeedback } from '../../lib/clipboard';
import { useAppearance, type ThemeStyle } from '../../lib/display';
import { FigureCard, FigureStatus } from './viz/FigureCard';
import { installVisualizationMath, labelMathHtml } from './viz/typesetMath';
import { sandboxMathScript } from './viz/sandboxMath';
import { useFrameParking } from './viz/parking';
import { dispatchPrompt } from './surface/runtime';
import styles from './chat.module.css';

/**
 * Sandboxed visual cards for ```plot / ```html / ```viz fences.
 *
 * Ported from the legacy renderer (`frontend/src/render/vizStubs.ts`): the
 * fence body never runs in the app document. It is wrapped in its own
 * srcdoc frame with `sandbox="allow-scripts"` (no same-origin), so a broken
 * fence cannot touch the transcript, and the frame reports readiness and its
 * height back over postMessage — the parent cannot read into a foreign origin.
 */

const MIN_HEIGHT = 140;
const MAX_HEIGHT = 720;

type PlotSpec = {
  expr: string;
  xMin: number;
  xMax: number;
  color: string | null;
  width: number;
  error: string | null;
};

function plotRange(raw: string): number {
  const text = raw.trim().toLowerCase();
  if (text === 'pi') return Math.PI;
  if (text === '-pi') return -Math.PI;
  if (text === 'e') return Math.E;
  if (text === '-e') return -Math.E;
  const multiple = /^(-?[0-9.]+)\s*\*\s*pi$/.exec(text);
  if (multiple) return Number.parseFloat(multiple[1]) * Math.PI;
  const value = Number.parseFloat(text);
  return Number.isFinite(value) ? value : Number.NaN;
}

/** `sin(x) from -2*pi to 2*pi color = #2563eb width = 2` */
export function parsePlotSpec(spec: string): PlotSpec {
  let source = String(spec || '').trim();
  let color: string | null = null;
  let width = 1.6;
  let xMin = -10;
  let xMax = 10;
  if (!source) return { expr: '', xMin, xMax, color, width, error: 'empty plot spec' };
  const colorMatch = /\scolor\s*=\s*([a-z#][a-z0-9#(),.%]*)/i.exec(source);
  if (colorMatch) {
    color = colorMatch[1].trim();
    source = source.replace(colorMatch[0], '');
  }
  const widthMatch = /\swidth\s*=\s*(\d*\.?\d+)/i.exec(source);
  if (widthMatch) {
    width = Number.parseFloat(widthMatch[1]) || width;
    source = source.replace(widthMatch[0], '');
  }
  const rangeMatch = /\sfrom\s+(.+?)\s+to\s+(.+)$/i.exec(source);
  if (rangeMatch) {
    const minimum = plotRange(rangeMatch[1]);
    const maximum = plotRange(rangeMatch[2]);
    if (Number.isFinite(minimum) && Number.isFinite(maximum)) {
      xMin = minimum;
      xMax = maximum;
      source = source.replace(rangeMatch[0], '');
    }
  }
  return { expr: source.trim(), xMin, xMax, color, width, error: null };
}

function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replaceAll('<', String.raw`\u003c`);
}

type VizFrameColors = {
  bg: string;
  fg: string;
  muted: string;
  line: string;
  grid: string;
  accent: string;
  link: string;
  danger: string;
};

function frameColor(name: string, fallback: string) {
  if (typeof document === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function frameColors(dark: boolean, themeStyle: ThemeStyle): VizFrameColors {
  const philosophy = themeStyle === 'philosophy';
  return {
    bg: frameColor(
      '--sc-panel',
      philosophy ? (dark ? '#201e1b' : '#fcfbf9') : dark ? '#212121' : '#ffffff',
    ),
    fg: frameColor('--sc-text', dark ? '#ececec' : '#0d0d0d'),
    muted: frameColor('--sc-dimmed', dark ? '#b3b3b3' : '#5c5c5c'),
    line: frameColor('--sc-chart-line', dark ? 'rgba(255,255,255,.16)' : 'rgba(0,0,0,.12)'),
    grid: frameColor('--sc-chart-grid', dark ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.05)'),
    accent: frameColor('--sc-chart-primary', dark ? '#60b5ff' : '#1874cc'),
    link: frameColor('--sc-link', dark ? '#7cb7ff' : '#2563eb'),
    danger: frameColor('--sc-data-5', dark ? '#fa423e' : '#e02e2a'),
  };
}

/* The frame is its own document: `background: transparent` still paints the
   browser's white canvas, so the theme colours are baked into the document. */
function frameTheme(dark: boolean, colors: VizFrameColors): string {
  return (
    `<meta name="color-scheme" content="${dark ? 'dark' : 'light'}">` +
    `<style>
*,*::before,*::after{box-sizing:border-box}
:root{--viz-bg:${colors.bg};--viz-fg:${colors.fg};--viz-muted:${colors.muted};--viz-line:${colors.line};--viz-grid:${colors.grid};--viz-accent:${colors.accent};--viz-link:${colors.link};--viz-danger:${colors.danger}}
html{background:${colors.bg};color:${colors.fg};color-scheme:${dark ? 'dark' : 'light'}}
body{margin:0;padding:0;background:${colors.bg};color:${colors.fg};font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-size:14px;line-height:1.5}
img,svg,canvas{max-width:100%}
a{color:${colors.link}}
</style>`
  );
}

/** Reports readiness and content height so the parent can size the frame. */
// Opaque document events do not bubble to the figure's context menu.
const FRAME_MENU = `<script>addEventListener('contextmenu',function(e){
  var selection=window.getSelection&&window.getSelection();
  if(e.defaultPrevented || (selection&&selection.toString()))return;
  e.preventDefault();
  parent.postMessage({type:'viz-context',x:e.clientX,y:e.clientY},'*');
});</script>`;

const FRAME_RUNTIME = `<script>(function(){
  function send(type,height){try{parent.postMessage({type:type,height:height},'*')}catch(e){}}
  function report(type){
    var body=document.body;
    var height=Math.max(
      document.documentElement?document.documentElement.scrollHeight:0,
      body?body.scrollHeight:0
    );
    send(type,height);
  }
  function resized(){report('viz-size');}
  function ready(){report('viz-ready');}
  if(document.readyState==='complete'){setTimeout(ready,0)}
  else{window.addEventListener('load',function(){ready()})}
  if(window.ResizeObserver){
    try{new ResizeObserver(resized).observe(document.documentElement)}catch(e){}
  }
  window.addEventListener('resize',resized);
})();</script>`;

const PLOT_RUNTIME = `<script>(function(){
  var p=window.__plot;
  var cv=document.getElementById('cv');
  if(!cv){return}
  if(!p){return}
  var dpr=window.devicePixelRatio||1;
  function fit(){var w=cv.clientWidth||600;var h=cv.clientHeight||340;cv.width=Math.max(1,Math.floor(w*dpr));cv.height=Math.max(1,Math.floor(h*dpr));}
  fit();
  window.addEventListener('resize',function(){fit();draw();});
  var rootStyle=getComputedStyle(document.documentElement);
  var isDark=document.documentElement.getAttribute('data-mode')==='dark';
  function token(name,fallback){var value=rootStyle.getPropertyValue(name).trim();return value||fallback}
  function fail(message){
    var c0=cv.getContext('2d');
    c0.fillStyle=token('--viz-danger',isDark?'#fa423e':'#e02e2a');c0.font=Math.floor(13*dpr)+'px sans-serif';
    c0.fillText(message,16*dpr,24*dpr);
  }
  function draw(){
    var ctx=cv.getContext('2d');var w=cv.width,h=cv.height;ctx.clearRect(0,0,w,h);
    if(p.error){fail('Plot error: '+p.error);parent.postMessage({type:'viz-ready'},'*');return}
    var N=p.points.length,xs=p.points.map(function(pt){return pt[0]}),ys=p.points.map(function(pt){return pt[1]});
    var yMin=p.extent[0],yMax=p.extent[1];
    var left=Math.floor(40*dpr),right=Math.floor(w-30*dpr),top=Math.floor(20*dpr),bottom=Math.floor(h-30*dpr);
    var W=right-left,H=bottom-top;
    function X(xv){return left+(xv-p.xMin)/(p.xMax-p.xMin)*W}
    function Y(yv){return bottom-(yv-yMin)/(yMax-yMin)*H}
    var axisColor=token('--viz-muted',isDark?'#a1a1a1':'#68748a');
    var gridColor=token('--viz-grid',isDark?'rgba(255,255,255,0.08)':'rgba(0,0,0,0.06)');
    var lineColor=p.color||token('--viz-accent',isDark?'#3b82f6':'#2563eb');
    ctx.strokeStyle=gridColor;ctx.lineWidth=1;ctx.beginPath();
    if(yMin<0&&yMax>0){ctx.moveTo(left,Y(0));ctx.lineTo(right,Y(0))}
    if(p.xMin<0&&p.xMax>0){ctx.moveTo(X(0),top);ctx.lineTo(X(0),bottom)}
    ctx.stroke();
    ctx.strokeStyle=axisColor;ctx.lineWidth=1;ctx.beginPath();
    ctx.moveTo(left,top);ctx.lineTo(left,bottom);ctx.lineTo(right,bottom);ctx.stroke();
    if(yMin<0&&yMax>0){ctx.beginPath();ctx.moveTo(left,Y(0));ctx.lineTo(right,Y(0));ctx.stroke()}
    if(p.xMin<0&&p.xMax>0){ctx.beginPath();ctx.moveTo(X(0),top);ctx.lineTo(X(0),bottom);ctx.stroke()}
    ctx.fillStyle=axisColor;ctx.font=Math.floor(10*dpr)+'px sans-serif';
    ctx.textAlign='center';
    for(var t=0;t<=4;t++){
      var xv2=p.xMin+(p.xMax-p.xMin)*t/4;
      ctx.fillText(String(Math.round(xv2*100)/100),X(xv2),bottom+14*dpr);
    }
    ctx.textAlign='right';
    for(var t2=0;t2<=4;t2++){
      var yv2=yMin+(yMax-yMin)*t2/4;
      ctx.fillText(String(Math.round(yv2*100)/100),left-6*dpr,Y(yv2)+3*dpr);
    }
    ctx.save();ctx.beginPath();ctx.rect(left,top,W,H);ctx.clip();
    ctx.strokeStyle=lineColor;ctx.lineWidth=(p.width||1.6)*dpr;ctx.beginPath();
    var started=false;
    for(var k3=0;k3<N;k3++){
      if(!Number.isFinite(ys[k3])){started=false;continue}
      var px=X(xs[k3]),py=Y(ys[k3]);
      if(!started){ctx.moveTo(px,py);started=true}else{ctx.lineTo(px,py)}
    }
    ctx.stroke();ctx.restore();
    try{parent.postMessage({type:'viz-ready'},'*')}catch(e){}
  }
  draw();
})();</script>`;

function plotDocument(spec: string, dark: boolean, colors: VizFrameColors): string {
  const parsed = parsePlotSpec(spec);
  let samples;
  try {
    samples = sampleFunction(
      normalizeFunctionExpression(parsed.expr),
      [parsed.xMin, parsed.xMax],
      760,
    );
    if (!samples.points.some(([, y]) => y != null)) parsed.error = 'No finite values';
  } catch {
    parsed.error = 'Invalid expression or domain';
  }
  const payload = jsonForScript({
    points: samples?.points,
    extent: samples?.extent,
    xMin: parsed.xMin,
    xMax: parsed.xMax,
    color: parsed.color,
    width: parsed.width,
    error: parsed.error,
  });
  return (
    `<!DOCTYPE html><html data-mode="${dark ? 'dark' : 'light'}"><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'">` +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    `${frameTheme(dark, colors)}<script>window.__plot=${payload};</script></head><body>` +
    '<canvas id="cv" style="display:block;width:100%;height:340px;background:transparent"></canvas>' +
    `${PLOT_RUNTIME}${FRAME_MENU}</body></html>`
  );
}

/** All document labels share the math bridge, including embedded SVG. */
function markupDocument(source: string, dark: boolean, colors: VizFrameColors): string {
  return (
    `<!DOCTYPE html><html data-mode="${dark ? 'dark' : 'light'}"><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'">` +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    `${frameTheme(dark, colors)}<style>body{padding:10px}.viz-host{min-height:120px}</style></head>` +
    `<body><div class="viz-host">${source}</div>${FRAME_RUNTIME}${FRAME_MENU}${sandboxMathScript()}</body></html>`
  );
}

export function vizDocument(
  language: string,
  source: string,
  dark: boolean,
  themeStyle: ThemeStyle = 'socrates',
): string {
  const colors = frameColors(dark, themeStyle);
  return language === 'plot'
    ? plotDocument(source, dark, colors)
    : markupDocument(source, dark, colors);
}

export const VIZ_LANGUAGES = ['plot', 'html', 'viz', 'mermaid'] as const;

const LABELS: Record<string, { en: string; zh: string }> = {
  plot: { en: 'Function plot', zh: '函数图像' },
  html: { en: 'Visualization', zh: '可视化' },
  viz: { en: 'Visualization', zh: '可视化' },
  mermaid: { en: 'Mermaid diagram', zh: 'Mermaid 图表' },
};

function VizPending({ inline = false }: Readonly<{ inline?: boolean }>) {
  const t = useLanguage();
  return (
    <FigureStatus className={inline ? undefined : styles.vizPending}>
      {t({ en: 'Rendering…', zh: '正在渲染…' })}
    </FigureStatus>
  );
}

const MermaidDiagram = lazy(() => import('./Mermaid'));

function SandboxedPreview({
  doc,
  language,
  title,
  expanded = false,
  onShowSource,
  onRepair,
}: Readonly<{
  doc: string;
  language: string;
  title: string;
  expanded?: boolean;
  onShowSource: () => void;
  onRepair: () => void;
}>) {
  const t = useLanguage();
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [height, setHeight] = useState(language === 'plot' ? 380 : MIN_HEIGHT);
  const { frame, parked } = useFrameParking(!expanded && state === 'ready');
  useLayoutEffect(() => {
    setState('loading');
    if (parked) return;
    const onMessage = (event: MessageEvent) => {
      if (
        event.origin !== 'null' ||
        !frame.current?.contentWindow ||
        event.source !== frame.current.contentWindow
      )
        return;
      const data = event.data as {
        type?: string;
        height?: number;
        x?: number;
        y?: number;
        id?: unknown;
        source?: unknown;
      } | null;
      if (data?.type === 'viz-context' && !expanded && frame.current) {
        const rect = frame.current.getBoundingClientRect();
        if (
          typeof data.x !== 'number' ||
          typeof data.y !== 'number' ||
          !(data.x >= 0 && data.x <= rect.width && data.y >= 0 && data.y <= rect.height)
        )
          return;
        frame.current.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: rect.left + data.x,
            clientY: rect.top + data.y,
          }),
        );
        return;
      }
      /* The svg math bridge: the frame posts a label, the parent typesets it
         and posts the HTML back. Same contract as the visualization surface. */
      if (data?.type === 'socrates-viz-math') {
        if (
          !Number.isSafeInteger(data.id) ||
          typeof data.source !== 'string' ||
          data.source.length > 8_000
        )
          return;
        const html = labelMathHtml(data.source, 'mathml');
        frame.current?.contentWindow?.postMessage(
          { type: 'socrates-viz-math-result', id: data.id, html: html ?? '' },
          '*', // NOSONAR: an opaque sandbox origin has no serialized target origin; this exact contentWindow is the only recipient.
        );
        return;
      }
      if (data?.type !== 'viz-ready' && data?.type !== 'viz-size') return;
      if (
        !expanded &&
        language !== 'plot' &&
        typeof data.height === 'number' &&
        Number.isFinite(data.height)
      ) {
        const next = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(data.height) + 2));
        setHeight((current) => (Math.abs(current - next) > 2 ? next : current));
      }
      if (data.type === 'viz-ready') setState('ready');
    };
    window.addEventListener('message', onMessage);
    const timer = setTimeout(
      () => setState((current) => (current === 'loading' ? 'error' : current)),
      10_000,
    );
    return () => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
    };
  }, [expanded, frame, language, parked]);

  const frameState = parked ? 'loading' : state;
  return (
    <div
      className={styles.vizBody}
      data-state={frameState}
      aria-busy={frameState === 'loading' || undefined}
    >
      <iframe
        ref={frame}
        className={expanded ? `${styles.vizFrame} ${styles.vizExpandedFrame}` : styles.vizFrame}
        title={title}
        sandbox="allow-scripts"
        srcDoc={parked ? undefined : doc}
        tabIndex={frameState !== 'ready' ? -1 : undefined}
        aria-hidden={frameState !== 'ready' || undefined}
        onError={() => setState('error')}
        style={expanded ? undefined : { height }}
      />
      {frameState === 'loading' && <VizPending />}
      {frameState === 'error' && (
        <div className={styles.vizFail}>
          <span role="alert">
            {t({ en: 'This visualization could not render.', zh: '这个可视化无法渲染。' })}
          </span>
          <button type="button" className={styles.vizTab} onClick={onShowSource}>
            {t({ en: 'View source', zh: '查看源码' })}
          </button>
          <button type="button" className={styles.vizTab} onClick={onRepair}>
            {t({ en: 'Fix with AI', zh: '让 AI 修复' })}
          </button>
        </div>
      )}
    </div>
  );
}

// Each preview, including a newly opened dialog, owns its label observer.
function typesetDiagram(element: HTMLDivElement | null) {
  if (element) return installVisualizationMath(element);
}

export default function VizCard({
  language,
  source,
}: Readonly<{ language: string; source: string }>) {
  const t = useLanguage();
  const dark = useComputedColorScheme('light') === 'dark';
  const { themeStyle } = useAppearance();
  const [tick, setTick] = useState(0);
  const [showSource, setShowSource] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const { status, copy } = useCopyFeedback();
  const diagram = language === 'mermaid';
  const doc = useMemo(
    () => (diagram ? '' : vizDocument(language, source, dark, themeStyle)),
    [dark, diagram, language, source, themeStyle],
  );
  const title = t(LABELS[language] ?? LABELS.viz);
  const previewLabel = t({ en: 'Preview', zh: '预览' });
  const sourceLabel = t({ en: 'Source', zh: '源码' });
  const reload = t({ en: 'Reload', zh: '重新加载' });
  const expand = t({ en: 'Expand', zh: '展开' });
  let copyLabel = t({ en: 'Copy source', zh: '复制源码' });
  if (status === 'copied') copyLabel = t({ en: 'Source copied', zh: '已复制源码' });
  if (status === 'failed') copyLabel = t({ en: 'Copy failed', zh: '复制失败' });
  let CopyGlyph = CopyIcon;
  if (status === 'copied') CopyGlyph = CheckIcon;
  if (status === 'failed') CopyGlyph = AlertIcon;
  const renderDiagram = () => (
    <Suspense fallback={<VizPending inline />}>
      <MermaidDiagram code={source} fill />
    </Suspense>
  );
  const repair = () =>
    dispatchPrompt(
      t({
        en: `This ${language} visualization could not render. Repair it and return one complete, self-contained \`${language}\` code block:\n\n\`\`\`${language}\n${source.slice(0, 1500)}\n\`\`\``,
        zh: `这个 ${language} 可视化无法渲染。请修复它，并返回一个完整、自包含的 \`${language}\` 代码块：\n\n\`\`\`${language}\n${source.slice(0, 1500)}\n\`\`\``,
      }),
    );
  const showPreviewSource = () => {
    setExpanded(false);
    setShowSource(true);
  };

  let cardContent;
  if (showSource) {
    cardContent = (
      <pre
        className={styles.vizSource}
        tabIndex={0}
        role="textbox"
        aria-readonly="true"
        aria-label={sourceLabel}
      >
        <code>{source}</code>
      </pre>
    );
  } else if (diagram) {
    cardContent = (
      <div ref={typesetDiagram} className={styles.vizDiagram} key={tick}>
        {renderDiagram()}
      </div>
    );
  } else {
    cardContent = (
      <SandboxedPreview
        key={JSON.stringify([language, source, dark, tick])}
        doc={doc}
        language={language}
        title={title}
        onShowSource={() => setShowSource(true)}
        onRepair={repair}
      />
    );
  }

  return (
    <FigureCard
      stageRef={stageRef}
      label={title}
      language={language}
      actions={
        <>
          <Menu.Item
            leftSection={showSource ? <PreviewIcon size={16} /> : <CodeIcon size={16} />}
            onClick={() => setShowSource(!showSource)}
          >
            {showSource ? previewLabel : sourceLabel}
          </Menu.Item>
          <Menu.Item leftSection={<CopyGlyph size={16} />} onClick={() => void copy(source)}>
            {copyLabel}
          </Menu.Item>
          <Menu.Item
            leftSection={<ReloadIcon size={16} />}
            disabled={showSource}
            onClick={() => setTick((value) => value + 1)}
          >
            {reload}
          </Menu.Item>
          <Menu.Item leftSection={<ExpandIcon size={16} />} onClick={() => setExpanded(true)}>
            {expand}
          </Menu.Item>
        </>
      }
    >
      <VisuallyHidden>
        <output>{status !== 'idle' ? copyLabel : ''}</output>
      </VisuallyHidden>
      <Modal
        opened={expanded}
        onClose={() => setExpanded(false)}
        returnFocus={false}
        onExitTransitionEnd={() => stageRef.current?.focus({ preventScroll: true })}
        size="xl"
        padding={0}
        title={title}
      >
        {diagram ? (
          <div ref={typesetDiagram} className={`${styles.vizDiagram} ${styles.figureExpanded}`}>
            {renderDiagram()}
          </div>
        ) : (
          <SandboxedPreview
            key={doc}
            expanded
            doc={doc}
            language={language}
            title={title}
            onShowSource={showPreviewSource}
            onRepair={repair}
          />
        )}
      </Modal>
      {cardContent}
    </FigureCard>
  );
}
