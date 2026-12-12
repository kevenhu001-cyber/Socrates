import { Modal, useComputedColorScheme, VisuallyHidden } from '@mantine/core';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertIcon, CheckIcon, CodeIcon, CopyIcon, ExpandIcon, PreviewIcon, ReloadIcon } from '../../ui/icons';
import { useLanguage } from '../../lib/language';
import { useCopyFeedback } from '../../lib/clipboard';
import { IconButton } from '../../ui/IconButton';
import { FigureCard, FigureStatus } from './viz/FigureCard';
import { installVisualizationMath } from './viz/typesetMath';
import { useFrameParking } from './viz/parking';
import { dispatchPrompt } from './surface/runtime';
import styles from './chat.module.css';

/**
 * Sandboxed visual cards for ```plot / ```html / ```viz / ```svg fences.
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
  return Number.isFinite(value) ? value : 0;
}

/** `sin(x) from -2*pi to 2*pi color = #2563eb width = 2` */
export function parsePlotSpec(spec: string): PlotSpec {
  let source = String(spec || '').trim();
  let color: string | null = null;
  let width = 1.6;
  let xMin = -10;
  let xMax = 10;
  if (!source) return { expr: '', xMin, xMax, color, width, error: 'empty plot spec' };
  const colorMatch = /\scolor\s*=\s*([a-zA-Z#][a-zA-Z0-9#(),.%\- ]*)/i.exec(source);
  if (colorMatch) {
    color = colorMatch[1].trim();
    source = source.replace(colorMatch[0], '');
  }
  const widthMatch = /\swidth\s*=\s*(\d*\.?\d+)/i.exec(source);
  if (widthMatch) {
    width = Number.parseFloat(widthMatch[1]) || width;
    source = source.replace(widthMatch[0], '');
  }
  const rangeMatch = /\sfrom\s+(-?[0-9.]+(?:\s*\*\s*pi)?|pi|-pi|e|-e)\s+to\s+(-?[0-9.]+(?:\s*\*\s*pi)?|pi|-pi|e|-e)/i.exec(source);
  if (rangeMatch) {
    xMin = plotRange(rangeMatch[1]);
    xMax = plotRange(rangeMatch[2]);
    source = source.replace(rangeMatch[0], '');
  }
  return { expr: source.trim(), xMin, xMax, color, width, error: null };
}

function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/* The frame is its own document: `background: transparent` still paints the
   browser's white canvas, so the theme colours are baked into the document. */
function frameTheme(dark: boolean): string {
  /* Matches the card's panel token in each scheme so the frame fills its
     shell edge to edge instead of showing a darker inset rectangle. */
  const bg = dark ? '#212121' : '#ffffff';
  const fg = dark ? '#ececec' : '#0d0d0d';
  return `<meta name="color-scheme" content="${dark ? 'dark' : 'light'}">` + `<style>
*,*::before,*::after{box-sizing:border-box}
html{background:${bg};color:${fg};color-scheme:${dark ? 'dark' : 'light'}}
body{margin:0;padding:0;background:${bg};color:${fg};font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-size:14px;line-height:1.5}
img,svg,canvas{max-width:100%}
a{color:${dark ? '#7cb7ff' : '#2563eb'}}
</style>`;
}

/** Reports readiness and content height so the parent can size the frame. */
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
  function compile(src){
    var s=src.replace(/\\s+/g,'');var i=0;
    function peek(){return s[i]}
    function eat(c){if(s[i]===c){i++;return true}return false}
    function err(m){throw new Error(m)}
    function bin(a,b,op){
      if(op==='+')return function(x){return a(x)+b(x)};
      if(op==='-')return function(x){return a(x)-b(x)};
      if(op==='*')return function(x){return a(x)*b(x)};
      if(op==='/')return function(x){return a(x)/b(x)};
      return function(x){return Math.pow(a(x),b(x))};
    }
    function expr(){var v=term();while(peek()==='+'||peek()==='-'){var op=s[i++];v=bin(v,term(),op)}return v}
    function term(){var v=power();while(peek()==='*'||peek()==='/'){var op=s[i++];v=bin(v,power(),op)}return v}
    function power(){var v=atom();if(eat('^')){v=bin(v,power(),'^')}return v}
    function atom(){
      var c=peek();
      if(c==='('){i++;var v=expr();if(!eat(')'))err('missing )');return v}
      if(c==='-'){i++;var n=atom();return function(x){return -n(x)}}
      if(c==='+'){i++;return atom()}
      var n=s.slice(i).match(/^\\d*\\.?\\d+(?:[eE][-+]?\\d+)?/);
      if(n){i+=n[0].length;var q=Number.parseFloat(n[0]);return function(){return q}}
      var id=s.slice(i).match(/^[A-Za-z][A-Za-z0-9]*/);
      if(id){
        var nm=id[0];i+=nm.length;
        if(nm==='x')return function(x){return x};
        if(nm==='pi')return function(){return Math.PI};
        if(nm==='e')return function(){return Math.E};
        var F={sin:Math.sin,cos:Math.cos,tan:Math.tan,asin:Math.asin,acos:Math.acos,atan:Math.atan,exp:Math.exp,log:Math.log,ln:Math.log,sqrt:Math.sqrt,abs:Math.abs,floor:Math.floor,ceil:Math.ceil,round:Math.round,sinh:Math.sinh,cosh:Math.cosh,tanh:Math.tanh};
        if(F[nm]){if(!eat('('))err('expected (');var a=expr();if(!eat(')'))err('missing )');return function(x){return F[nm](a(x))}}
        err('unknown: '+nm);
      }
      err('unexpected '+c);
    }
    return expr();
  }
  var tree=null;
  function fail(message){
    var c0=cv.getContext('2d');
    c0.fillStyle='#a04040';c0.font=Math.floor(13*dpr)+'px sans-serif';
    c0.fillText(message,16*dpr,24*dpr);
  }
  try{tree=compile(p.expr||'')}catch(err2){fail('Parse error: '+err2.message);return}
  function draw(){
    var ctx=cv.getContext('2d');var w=cv.width,h=cv.height;ctx.clearRect(0,0,w,h);
    if(p.error){fail('Plot error: '+p.error);return}
    var N=400;var xs=new Array(N);var ys=new Array(N);
    for(var k=0;k<N;k++){var xv=p.xMin+(p.xMax-p.xMin)*k/(N-1);xs[k]=xv;var yv=tree(xv);ys[k]=Number.isFinite(yv)?yv:NaN}
    var yMin=Infinity,yMax=-Infinity;
    for(var k2=0;k2<N;k2++){if(Number.isFinite(ys[k2])){if(ys[k2]<yMin)yMin=ys[k2];if(ys[k2]>yMax)yMax=ys[k2]}}
    if(!Number.isFinite(yMin)){yMin=-1;yMax=1}
    var pad=(yMax-yMin)*0.1||1;yMin-=pad;yMax+=pad;
    var left=Math.floor(40*dpr),right=Math.floor(w-30*dpr),top=Math.floor(20*dpr),bottom=Math.floor(h-30*dpr);
    var W=right-left,H=bottom-top;
    function X(xv){return left+(xv-p.xMin)/(p.xMax-p.xMin)*W}
    function Y(yv){return bottom-(yv-yMin)/(yMax-yMin)*H}
    var isDark=document.documentElement.getAttribute('data-mode')==='dark';
    var axisColor=isDark?'#a1a1a1':'#68748a';
    var gridColor=isDark?'rgba(255,255,255,0.08)':'rgba(0,0,0,0.06)';
    var lineColor=p.color||(isDark?'#3b82f6':'#2563eb');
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
    ctx.strokeStyle=lineColor;ctx.lineWidth=(p.width||1.6)*dpr;ctx.beginPath();
    var started=false;
    for(var k3=0;k3<N;k3++){
      if(!Number.isFinite(ys[k3])){started=false;continue}
      var px=X(xs[k3]),py=Y(ys[k3]);
      if(!started){ctx.moveTo(px,py);started=true}else{ctx.lineTo(px,py)}
    }
    ctx.stroke();
    try{parent.postMessage({type:'viz-ready'},'*')}catch(e){}
  }
  draw();
})();</script>`;

function plotDocument(spec: string, dark: boolean): string {
  const parsed = parsePlotSpec(spec);
  const payload = jsonForScript({
    expr: parsed.expr,
    xMin: parsed.xMin,
    xMax: parsed.xMax,
    color: parsed.color,
    width: parsed.width,
    error: parsed.error,
  });
  return `<!DOCTYPE html><html data-mode="${dark ? 'dark' : 'light'}"><head><meta charset="utf-8">`
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + `${frameTheme(dark)}<script>window.__plot=${payload};</script></head><body>`
    + '<canvas id="cv" style="display:block;width:100%;height:340px;background:transparent"></canvas>'
    + `${PLOT_RUNTIME}</body></html>`;
}

/** `html`, `viz` and `svg` fences render their own document; `svg` gets a
 *  flex shell so a bare root element fills the frame. */
function markupDocument(source: string, language: string, dark: boolean): string {
  const shell = language === 'svg'
    ? '<div style="display:flex;align-items:center;justify-content:center;min-height:120px;padding:8px">' + source + '</div>'
    : source;
  return `<!DOCTYPE html><html data-mode="${dark ? 'dark' : 'light'}"><head><meta charset="utf-8">`
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + `${frameTheme(dark)}<style>body{padding:10px}.viz-host{min-height:120px}</style></head>`
    + `<body><div class="viz-host">${shell}</div>${FRAME_RUNTIME}</body></html>`;
}

export function vizDocument(language: string, source: string, dark: boolean): string {
  return language === 'plot' ? plotDocument(source, dark) : markupDocument(source, language, dark);
}

export const VIZ_LANGUAGES = ['plot', 'html', 'viz', 'svg', 'mermaid'] as const;

const LABELS: Record<string, { en: string; zh: string }> = {
  plot: { en: 'Function plot', zh: '函数图像' },
  html: { en: 'Visualization', zh: '可视化' },
  viz: { en: 'Visualization', zh: '可视化' },
  svg: { en: 'Vector graphic', zh: '矢量图' },
  mermaid: { en: 'Mermaid diagram', zh: 'Mermaid 图表' },
};

function VizPending({ inline = false }: { inline?: boolean }) {
  const t = useLanguage();
  return <FigureStatus className={inline ? undefined : styles.vizPending}>
    {t({ en: 'Rendering…', zh: '正在渲染…' })}
  </FigureStatus>;
}

const MermaidDiagram = lazy(() => import('./Mermaid'));

function SandboxedPreview({ doc, language, title, expanded = false, onShowSource, onRepair }: {
  doc: string; language: string; title: string; expanded?: boolean; onShowSource: () => void; onRepair: () => void;
}) {
  const t = useLanguage();
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [height, setHeight] = useState(language === 'plot' ? 380 : MIN_HEIGHT);
  const { frame, parked } = useFrameParking(!expanded && state === 'ready');
  useLayoutEffect(() => {
    setState('loading');
    if (parked) return;
    const onMessage = (event: MessageEvent) => {
      if (!frame.current?.contentWindow || event.source !== frame.current.contentWindow) return;
      const data = event.data as { type?: string; height?: number } | null;
      if (data?.type !== 'viz-ready' && data?.type !== 'viz-size') return;
      if (!expanded && language !== 'plot' && typeof data.height === 'number' && Number.isFinite(data.height)) {
        const next = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(data.height) + 2));
        setHeight((current) => Math.abs(current - next) > 2 ? next : current);
      }
      if (data.type === 'viz-ready') setState('ready');
    };
    window.addEventListener('message', onMessage);
    const timer = setTimeout(() => setState((current) => current === 'loading' ? 'error' : current), 10_000);
    return () => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
    };
  }, [expanded, frame, language, parked]);

  const frameState = parked ? 'loading' : state;
  return <div className={styles.vizBody} data-state={frameState} aria-busy={frameState === 'loading' || undefined}>
    <iframe ref={frame} className={expanded ? `${styles.vizFrame} ${styles.vizExpandedFrame}` : styles.vizFrame}
      title={title} sandbox="allow-scripts"
      srcDoc={parked ? undefined : doc}
      tabIndex={frameState !== 'ready' ? -1 : undefined} aria-hidden={frameState !== 'ready' || undefined}
      onError={() => setState('error')} style={expanded ? undefined : { height }} />
    {frameState === 'loading' && <VizPending />}
    {frameState === 'error' && <div className={styles.vizFail}>
      <span role="alert">{t({ en: 'This visualization could not render.', zh: '这个可视化无法渲染。' })}</span>
      <button type="button" className={styles.vizTab} onClick={onShowSource}>
        {t({ en: 'View source', zh: '查看源码' })}
      </button>
      <button type="button" className={styles.vizTab} onClick={onRepair}>
        {t({ en: 'Fix with AI', zh: '让 AI 修复' })}
      </button>
    </div>}
  </div>;
}

export default function VizCard({ language, source }: { language: string; source: string }) {
  const t = useLanguage();
  const dark = useComputedColorScheme('light') === 'dark';
  const [tick, setTick] = useState(0);
  const [showSource, setShowSource] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const diagramHost = useRef<HTMLDivElement | null>(null);
  const { status, copy } = useCopyFeedback();
  const diagram = language === 'mermaid';
  const doc = useMemo(() => diagram ? '' : vizDocument(language, source, dark), [dark, diagram, language, source]);
  useEffect(() => {
    const element = diagramHost.current;
    if (!element || !diagram || showSource) return;
    return installVisualizationMath(element);
  }, [diagram, showSource, source, tick]);
  const title = t(LABELS[language] ?? LABELS.viz);
  const previewLabel = t({ en: 'Preview', zh: '预览' });
  const sourceLabel = t({ en: 'Source', zh: '源码' });
  const reload = t({ en: 'Reload', zh: '重新加载' });
  const expand = t({ en: 'Expand', zh: '展开' });
  const copyLabel = status === 'copied' ? t({ en: 'Source copied', zh: '已复制源码' })
    : status === 'failed' ? t({ en: 'Copy failed', zh: '复制失败' })
      : t({ en: 'Copy source', zh: '复制源码' });
  const CopyGlyph = status === 'copied' ? CheckIcon : status === 'failed' ? AlertIcon : CopyIcon;
  const renderDiagram = () => <Suspense fallback={<VizPending inline />}><MermaidDiagram code={source} fill /></Suspense>;
  const repair = () => dispatchPrompt(t({
    en: `This ${language} visualization could not render. Repair it and return one complete, self-contained \`${language}\` code block:\n\n\`\`\`${language}\n${source.slice(0, 1500)}\n\`\`\``,
    zh: `这个 ${language} 可视化无法渲染。请修复它，并返回一个完整、自包含的 \`${language}\` 代码块：\n\n\`\`\`${language}\n${source.slice(0, 1500)}\n\`\`\``,
  }));
  const showPreviewSource = () => { setExpanded(false); setShowSource(true); };

  return <FigureCard title={title} language={language} actions={<div className={styles.vizActions}>
    <SegmentedControl pill size="sm" className={styles.vizTabs}
      value={showSource ? 'source' : 'preview'}
      onChange={(value) => setShowSource(value === 'source')}
      aria-label={t({ en: 'Figure view', zh: '图形视图' })}>
      <SegmentedControl.Option value="preview" aria-label={previewLabel}>
        <PreviewIcon size={15} aria-hidden /><span>{previewLabel}</span>
      </SegmentedControl.Option>
      <SegmentedControl.Option value="source" aria-label={sourceLabel}>
        <CodeIcon size={15} aria-hidden /><span>{sourceLabel}</span>
      </SegmentedControl.Option>
    </SegmentedControl>
    <div className={styles.vizUtilities}>
      <IconButton compact className={styles.vizIconButton} aria-label={copyLabel} title={copyLabel}
        onClick={() => void copy(source)}><CopyGlyph size={16} aria-hidden /></IconButton>
      <IconButton compact className={styles.vizIconButton} aria-label={reload} title={reload} disabled={showSource}
        onClick={() => setTick((value) => value + 1)}><ReloadIcon size={16} aria-hidden /></IconButton>
      <IconButton compact className={styles.vizIconButton} aria-label={expand} title={expand}
        onClick={() => setExpanded(true)}><ExpandIcon size={16} aria-hidden /></IconButton>
    </div>
  </div>}>
    <VisuallyHidden role="status">{status !== 'idle' ? copyLabel : ''}</VisuallyHidden>
    <Modal opened={expanded} onClose={() => setExpanded(false)} size="xl" padding={0} title={title}>
      {diagram ? <div className={`${styles.vizDiagram} ${styles.figureExpanded}`}>{renderDiagram()}</div>
        : <SandboxedPreview key={doc} expanded doc={doc} language={language} title={title}
          onShowSource={showPreviewSource} onRepair={repair} />}
    </Modal>
    {showSource ? <pre className={styles.vizSource} tabIndex={0}><code>{source}</code></pre>
      : diagram ? <div ref={diagramHost} className={styles.vizDiagram} key={tick}>{renderDiagram()}</div>
        : <SandboxedPreview key={JSON.stringify([language, source, dark, tick])} doc={doc} language={language}
          title={title} onShowSource={() => setShowSource(true)} onRepair={repair} />}
  </FigureCard>;
}
