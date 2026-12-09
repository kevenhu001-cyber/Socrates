import { Group, Modal, Text, useComputedColorScheme } from '@mantine/core';
import { Maximize2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckIcon, CopyIcon, ReloadIcon } from '../../ui/icons';
import { useLanguage } from '../../lib/language';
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
  function report(){
    var body=document.body;
    var height=Math.max(
      document.documentElement?document.documentElement.scrollHeight:0,
      body?body.scrollHeight:0
    );
    send('viz-size',height);
  }
  function ready(){send('viz-ready');report();}
  if(document.readyState==='complete'){setTimeout(ready,0)}
  else{window.addEventListener('load',function(){ready()})}
  if(window.ResizeObserver){
    try{new ResizeObserver(report).observe(document.documentElement)}catch(e){}
  }
  window.addEventListener('resize',report);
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

export const VIZ_LANGUAGES = ['plot', 'html', 'viz', 'svg'] as const;

const LABELS: Record<string, { en: string; zh: string }> = {
  plot: { en: 'Function plot', zh: '函数图像' },
  html: { en: 'Visualization', zh: '可视化' },
  viz: { en: 'Visualization', zh: '可视化' },
  svg: { en: 'Vector graphic', zh: '矢量图' },
};

export default function VizCard({ language, source }: { language: string; source: string }) {
  const t = useLanguage();
  const dark = useComputedColorScheme('light') === 'dark';
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [height, setHeight] = useState(language === 'plot' ? 380 : MIN_HEIGHT);
  const [tick, setTick] = useState(0);
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const doc = vizDocument(language, source, dark);

  useEffect(() => {
    setReady(false);
    setFailed(false);
    setHeight(language === 'plot' ? 380 : MIN_HEIGHT);
  }, [doc, language, tick]);

  /* The frame cannot be read from this origin, so readiness is a protocol:
     the child posts `viz-ready`, the height rides along, and a timer keeps a
     frame that never reports from hanging in the loading state. */
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const target = frame.current?.contentWindow;
      if (!target || event.source !== target) return;
      const data = event.data as { type?: string; height?: number } | null;
      if (!data || typeof data.type !== 'string') return;
      if (data.type === 'viz-ready') {
        setReady(true);
        setFailed(false);
      } else if (data.type === 'viz-size' && typeof data.height === 'number' && language !== 'plot') {
        const next = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(data.height) + 2));
        setHeight((current) => (Math.abs(current - next) > 2 ? next : current));
      }
    };
    window.addEventListener('message', onMessage);
    const timer = setTimeout(() => setReady(true), 2500);
    return () => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
    };
  }, [doc, language, tick]);

  const copy = useCallback(() => {
    void navigator.clipboard.writeText(source).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }).catch(() => {
      // Clipboard denial leaves the source selectable in the 源码 view.
    });
  }, [source]);

  const label = LABELS[language] ?? LABELS.viz;
  const reload = t({ en: 'Reload', zh: '重新加载' });
  return <div className={styles.vizCard} data-viz-language={language} data-state={failed ? 'error' : ready ? 'ready' : 'loading'}>
    <div className={styles.vizHead}>
      <Group gap={6} wrap="nowrap" className={styles.vizTitle}>
        <Text size="sm" fw={500}>{t(label)}</Text>
      </Group>
      <div className={styles.vizActions}>
        <span className={styles.vizTabs}>
          <button type="button" className={styles.vizTab} data-active={!showSource || undefined}
            aria-pressed={!showSource} onClick={() => setShowSource(false)}>
            {t({ en: 'Preview', zh: '预览' })}
          </button>
          <button type="button" className={styles.vizTab} data-active={showSource || undefined}
            aria-pressed={showSource} onClick={() => setShowSource(true)}>
            {t({ en: 'Source', zh: '源码' })}
          </button>
        </span>
        <button type="button" className={styles.vizIconButton} onClick={copy}
          aria-label={t({ en: 'Copy source', zh: '复制源码' })}
          title={t({ en: 'Copy source', zh: '复制源码' })}>
          {copied ? <CheckIcon size={14} aria-hidden /> : <CopyIcon size={14} aria-hidden />}
        </button>
        <button type="button" className={styles.vizIconButton} onClick={() => setTick((value) => value + 1)}
          aria-label={reload} title={reload}>
          <ReloadIcon size={14} aria-hidden />
        </button>
        <button type="button" className={styles.vizIconButton} onClick={() => setExpanded(true)}
          aria-label={t({ en: 'Expand', zh: '展开' })} title={t({ en: 'Expand', zh: '展开' })}>
          <Maximize2 size={14} aria-hidden />
        </button>
      </div>
    </div>
    <Modal opened={expanded} onClose={() => setExpanded(false)} size="xl" padding={0}
      title={t(label)} centered>
      <iframe title={t(label)} sandbox="allow-scripts" srcDoc={doc}
        style={{ width: '100%', height: '72vh', border: 0, display: 'block' }} />
    </Modal>
    {showSource ? <pre className={styles.vizSource}>{source}</pre> : <div className={styles.vizBody} style={{ height }}>
      {!ready && !failed && <div className={styles.vizPending} role="status">{t({ en: 'Rendering…', zh: '正在渲染…' })}</div>}
      {failed && <div className={styles.vizFail} role="alert">
        {t({ en: 'This visualization could not render.', zh: '这个可视化无法渲染。' })}
        <button type="button" className={styles.vizTab} onClick={() => setShowSource(true)}>
          {t({ en: 'View source', zh: '查看源码' })}
        </button>
      </div>}
      <iframe
        key={`${language}:${tick}:${dark ? 'd' : 'l'}`}
        ref={frame}
        className={styles.vizFrame}
        title={t(label)}
        sandbox="allow-scripts"
        srcDoc={doc}
        tabIndex={-1}
        onError={() => setFailed(true)}
        style={{ height }}
      />
    </div>}
  </div>;
}
