import { mountVisualization } from './web/src/render/visualization.ts';
import { asVisualizationSpec } from './web/src/render/visualizationSpec.ts';
import { ensureKatex, ensureMermaid } from './web/src/vendor/lazy.ts';
import { MATH_LABEL_TRIGGER } from './web/src/render/latex.ts';
import { renderMathLabelHtml } from './web/src/render/inlineMath.ts';
import { visualizationSandboxMath } from './web/src/render/visualizationSandboxMath.ts';
import { installVisualizationMath } from './web/src/render/visualizationMath.ts';
import { sampleFunction } from '../../../packages/core/src/visualizationMath.js';
import { mountSimulation } from './web/src/simulation/SimulationHost.tsx';
import './web/src/simulation/simulation.css';
import { normalizeFunctionExpression } from '../../../packages/core/src/visualizationNormalize.js';


declare global {
  interface Window {
    SocratesAndroidRender?: {
      ready: (height: number, error: string, token: string) => void;
      repair?: (nonce: string, prompt: string) => void;
    };
    SocratesAndroidUpdatePayload?: (encoded: string) => boolean;
  }
}

function reportReady(error = ''): void {
  let reported = false;
  const report = () => {
    if (reported) return;
    reported = true;
    const output = document.querySelector<HTMLElement>('[data-socrates-output]');
    const outputHeight = output ? Math.ceil(output.getBoundingClientRect().bottom) : 0;
    const bodyHeight = document.body ? Math.ceil(document.body.getBoundingClientRect().height) : 0;
    const height = Math.max(outputHeight, bodyHeight);
    const token = output?.dataset.payload || '';
    window.SocratesAndroidRender?.ready(height, error, token);
  };
  requestAnimationFrame(() => requestAnimationFrame(report));
  window.setTimeout(report, 120);
}

type RenderPayload =
  | { kind: 'visualization'; spec: unknown; dark?: boolean }
  | { kind: 'artifact'; mimeType: string; content: string; name?: string; dark?: boolean }
  | { kind: 'figure'; language: string; source: string; dark?: boolean }
  | { kind: 'simulation'; source: unknown; title?: string; dark?: boolean };

function decodePayload(encoded: string): RenderPayload {
  const binary = atob(encoded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as RenderPayload;
}

function loadSandboxedHtml(frame: HTMLIFrameElement, html: string, cardId = '', nonce = ''): void {
  let sent = false;
  frame.onload = () => {
    if (sent) return;
    sent = true;
    frame.contentWindow?.postMessage({ type: 'android-sandbox-document', cardId, nonce, html }, '*');
  };
  frame.src = 'sandbox-frame.html';
}

function renderArtifact(root: HTMLElement, payload: Extract<RenderPayload, { kind: 'artifact' }>): void {
  const mime = payload.mimeType.toLowerCase();
  if (mime.startsWith('image/')) {
    const image = document.createElement('img');
    image.alt = payload.name || 'Generated image';
    image.src = `data:${payload.mimeType};base64,${payload.content}`;
    root.append(image);
    return;
  }
  if (mime === 'text/html' || mime === 'application/xhtml+xml') {
    const frame = document.createElement('iframe');
    frame.title = payload.name || 'Generated artifact';
    frame.setAttribute('sandbox', 'allow-scripts');
    const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline' data:; script-src 'unsafe-inline' data: blob:; connect-src 'none'; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'">`;
    loadSandboxedHtml(frame, `<!doctype html><html><head>${csp}<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font:16px/1.55 system-ui,sans-serif;color:#202124;margin:0;padding:16px;overflow-wrap:anywhere}img,svg,video,canvas{max-width:100%;height:auto}</style></head><body>${payload.content}</body></html>`);
    root.append(frame);
    return;
  }
  const pre = document.createElement('pre');
  pre.className = 'artifact-text';
  pre.textContent = payload.content;
  root.append(pre);
}

function figureTitle(language: string): string {
  if (language === 'plot') return '函数图像';
  if (language === 'mermaid') return 'Mermaid 图表';
  if (language === 'svg') return '矢量图';
  return '可视化';
}

function frameTheme(dark: boolean): string {
  const bg = dark ? '#212121' : '#ffffff';
  const fg = dark ? '#f2f2f2' : '#0d0d0d';
  return `<meta name="color-scheme" content="${dark ? 'dark' : 'light'}"><style>
*,*::before,*::after{box-sizing:border-box}html,body{background:${bg};color:${fg};color-scheme:${dark ? 'dark' : 'light'}}
body{margin:0;padding:10px;font-family:system-ui,"Noto Sans SC",sans-serif;font-size:14px;line-height:1.5}img,svg,canvas,video{max-width:100%}a{color:${dark ? '#7cb7ff' : '#0169cc'}}
</style>`;
}

let figureFrameCounter = 0;

function frameSizeRuntime(cardId: string, nonce: string): string {
  const id = JSON.stringify(cardId).replace(/</g, String.raw`\u003c`);
  const secret = JSON.stringify(nonce).replace(/</g, String.raw`\u003c`);
  return `<script>(function(){
  var CARD=${id},NONCE=${secret};
  var lastHeight=0;
  function measure(){
    var body=document.body;
    if(!body)return 0;
    var height=Math.ceil(body.getBoundingClientRect().height);
    for(var index=0;index<body.children.length;index+=1){
      var rect=body.children[index].getBoundingClientRect();
      if(Number.isFinite(rect.bottom))height=Math.max(height,Math.ceil(rect.bottom));
    }
    return height;
  }
  function report(type){
    var height=measure();
    if(type==='android-frame-size'&&Math.abs(height-lastHeight)<2)return;
    lastHeight=height;
    try{parent.postMessage({type:type,height:height,cardId:CARD,nonce:NONCE},'*')}catch(e){}
  }
  function ready(){report('android-frame-ready')}
  function resized(){report('android-frame-size')}
  setTimeout(ready,0);window.addEventListener('load',function(){ready()})
  if(window.ResizeObserver){try{new ResizeObserver(resized).observe(document.documentElement)}catch(e){}}
  window.addEventListener('resize',resized);
  window.addEventListener('message',function(event){
    var data=event.data;
    if(!data||data.type!=='android-figure-update'||data.cardId!==CARD||data.nonce!==NONCE||typeof data.source!=='string')return;
    var host=document.querySelector('[data-android-figure-shell]');
    if(host){host.innerHTML=data.source;resized()}
  });
})();<\/script>`;
}

function progressiveSvg(source: string): string {
  const start = source.search(/<svg\b/i);
  if (start < 0) return source;
  const end = source.lastIndexOf('>');
  if (end <= start) return '';
  const partial = source.slice(0, end + 1);
  return /<\/svg\s*>\s*$/i.test(partial) ? partial : `${partial}</svg>`;
}

function frameDocument(source: string, language: string, dark: boolean, cardId: string, nonce: string): string {
  const shell = language === 'svg'
    ? `<div data-android-figure-shell style="display:flex;align-items:center;justify-content:center;min-height:120px;padding:8px">${progressiveSvg(source)}</div>`
    : source;
  const mathRuntime = `<script>(${visualizationSandboxMath.toString()})(${
    JSON.stringify(cardId).replace(/</g, String.raw`\u003c`)
  },${JSON.stringify(nonce)},${JSON.stringify(MATH_LABEL_TRIGGER.source).replace(/</g, String.raw`\u003c`)})</script>`;
  return `<!doctype html><html data-mode="${dark ? 'dark' : 'light'}"><head><meta charset="utf-8">`
    + `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">`
    + `<meta name="viewport" content="width=device-width,initial-scale=1">${frameTheme(dark)}</head>`
    + `<body>${shell}${frameSizeRuntime(cardId, nonce)}${mathRuntime}</body></html>`;
}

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

function parsePlotSpec(spec: string) {
  let source = String(spec || '').trim();
  let color: string | null = null;
  let width = 1.8;
  let xMin = -10;
  let xMax = 10;
  const widthMatch = /\swidth\s*=\s*(\d*\.?\d+)/i.exec(source);
  if (widthMatch) {
    width = Number.parseFloat(widthMatch[1]) || width;
    source = source.replace(widthMatch[0], '');
  }
  const colorMatch = /\scolor\s*=\s*([a-zA-Z#][a-zA-Z0-9#(),.%\- ]*)/i.exec(source);
  if (colorMatch) {
    color = colorMatch[1].trim();
    source = source.replace(colorMatch[0], '');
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
  return { expr: source.trim(), xMin, xMax, color, width, error: source.trim() ? null : 'empty plot spec' };
}

function renderPlot(root: HTMLElement, source: string, dark: boolean): void {
  const spec = parsePlotSpec(source);
  const card = document.createElement('section');
  card.className = 'visualization-card android-figure-card';
  const canvas = document.createElement('canvas');
  canvas.className = 'android-plot-canvas';
  card.append(canvas);
  root.append(card);
  const fit = () => {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(280, card.clientWidth || root.clientWidth || 600);
    const height = 292;
    canvas.width = Math.floor(width * ratio);
    canvas.height = Math.floor(height * ratio);
    canvas.style.width = '100%';
    canvas.style.height = `${height}px`;
    return ratio;
  };
  const ratio = fit();
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('此设备无法创建函数图像画布。');
  let samples: ReturnType<typeof sampleFunction> | null = null;
  let error = spec.error;
  if (!error) {
    try {
      samples = sampleFunction(normalizeFunctionExpression(spec.expr), [spec.xMin, spec.xMax], 760);
      if (!samples.points.some(([, y]) => typeof y === 'number' && Number.isFinite(y))) error = 'No finite values';
    } catch {
      error = 'Invalid expression or domain';
    }
  }
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  const axis = dark ? '#afafaf' : '#5d5d5d';
  const grid = dark ? 'rgba(255,255,255,.1)' : 'rgba(0,0,0,.08)';
  const line = spec.color || '#3a83f7';
  if (error || !samples) {
    ctx.fillStyle = dark ? '#ff9c95' : '#911e1b';
    ctx.font = `${13 * ratio}px system-ui`;
    ctx.fillText(`Plot error: ${error}`, 16 * ratio, 26 * ratio);
    return;
  }
  const [yMin0, yMax0] = samples.extent;
  const pad = (yMax0 - yMin0) * .08 || 1;
  const yMin = yMin0 - pad;
  const yMax = yMax0 + pad;
  const left = 42 * ratio;
  const right = width - 18 * ratio;
  const top = 16 * ratio;
  const bottom = height - 30 * ratio;
  const plotWidth = right - left;
  const plotHeight = bottom - top;
  const x = (value: number) => left + (value - spec.xMin) / (spec.xMax - spec.xMin) * plotWidth;
  const y = (value: number) => bottom - (value - yMin) / (yMax - yMin) * plotHeight;
  ctx.strokeStyle = grid;
  ctx.lineWidth = ratio;
  ctx.beginPath();
  for (let index = 0; index <= 4; index += 1) {
    const xx = left + plotWidth * index / 4;
    const yy = top + plotHeight * index / 4;
    ctx.moveTo(xx, top); ctx.lineTo(xx, bottom);
    ctx.moveTo(left, yy); ctx.lineTo(right, yy);
  }
  ctx.stroke();
  ctx.strokeStyle = axis;
  ctx.beginPath();
  if (yMin < 0 && yMax > 0) { ctx.moveTo(left, y(0)); ctx.lineTo(right, y(0)); }
  if (spec.xMin < 0 && spec.xMax > 0) { ctx.moveTo(x(0), top); ctx.lineTo(x(0), bottom); }
  ctx.stroke();
  ctx.fillStyle = axis;
  ctx.font = `${10 * ratio}px system-ui`;
  ctx.textAlign = 'center';
  for (let index = 0; index <= 4; index += 1) {
    const value = spec.xMin + (spec.xMax - spec.xMin) * index / 4;
    ctx.fillText(String(Math.round(value * 100) / 100), x(value), bottom + 17 * ratio);
  }
  ctx.textAlign = 'right';
  for (let index = 0; index <= 4; index += 1) {
    const value = yMin + (yMax - yMin) * index / 4;
    ctx.fillText(String(Math.round(value * 100) / 100), left - 6 * ratio, y(value) + 3 * ratio);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, plotWidth, plotHeight);
  ctx.clip();
  ctx.strokeStyle = line;
  ctx.lineWidth = spec.width * ratio;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  let started = false;
  for (const [xv, yv] of samples.points) {
    if (typeof yv !== 'number' || !Number.isFinite(yv)) { started = false; continue; }
    const px = x(xv);
    const py = y(yv);
    if (!started) { ctx.moveTo(px, py); started = true; }
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}

function fitDiagramBounds(diagram: SVGSVGElement): void {
  const box = diagram.viewBox.baseVal;
  if (!box.width || !box.height) return;
  const bounds = diagram.getBBox();
  if (!bounds.width || !bounds.height || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) return;
  const slack = 1;
  if (bounds.x >= box.x - slack && bounds.y >= box.y - slack &&
    bounds.x + bounds.width <= box.x + box.width + slack && bounds.y + bounds.height <= box.y + box.height + slack) return;
  const padding = 8;
  const width = Math.ceil(bounds.width + 2 * padding);
  const height = Math.ceil(bounds.height + 2 * padding);
  diagram.setAttribute('viewBox', `${bounds.x - padding} ${bounds.y - padding} ${width} ${height}`);
  diagram.style.maxWidth = `min(100%, ${width}px)`;
}

async function renderMermaidFigure(root: HTMLElement, source: string, dark: boolean): Promise<void> {
  const mermaid = await ensureMermaid() as any;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: dark ? 'dark' : 'neutral',
    htmlLabels: false,
    fontFamily: 'system-ui, "Noto Sans SC", sans-serif',
  });
  const measurementHost = document.createElement('div');
  measurementHost.style.cssText = 'position:fixed;top:0;left:-10000px;width:1024px;pointer-events:none;visibility:hidden';
  document.body.appendChild(measurementHost);
  try {
    const id = `android-mermaid-${Math.random().toString(36).slice(2)}`;
    const rendered = await mermaid.render(id, source, measurementHost);
    const card = document.createElement('section');
    card.className = 'visualization-card android-figure-card android-mermaid-card';
    card.innerHTML = rendered.svg;
    root.append(card);
    const diagram = card.querySelector('svg');
    if (diagram) {
      fitDiagramBounds(diagram);
      diagram.style.display = 'block';
      diagram.style.width = '100%';
      diagram.style.height = 'auto';
    }
    installVisualizationMath(card);
  } finally {
    measurementHost.remove();
  }
}

async function renderFigure(root: HTMLElement, payload: Extract<RenderPayload, { kind: 'figure' }>): Promise<void> {
  const language = payload.language.toLowerCase();
  const dark = Boolean(payload.dark);
  if (language === 'mermaid') {
    await renderMermaidFigure(root, payload.source, dark);
    return;
  }
  if (language === 'plot') {
    renderPlot(root, payload.source, dark);
    return;
  }
  if (!['html', 'viz', 'svg'].includes(language)) throw new Error(`不支持渲染 ${language} 代码块。`);
  const frame = document.createElement('iframe');
  frame.title = figureTitle(language);
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.style.minHeight = '0px';
  frame.style.height = '140px';
  const cardId = `android-figure-${++figureFrameCounter}`;
  const nonce = Math.random().toString(36).slice(2);
  loadSandboxedHtml(frame, frameDocument(payload.source, language, dark, cardId, nonce), cardId, nonce);
  window.SocratesAndroidUpdatePayload = (encoded: string) => {
    try {
      const next = decodePayload(encoded);
      if (next.kind !== 'figure' || next.language.toLowerCase() !== language || Boolean(next.dark) !== dark) return false;
      const output = document.querySelector<HTMLElement>('[data-socrates-output]');
      if (output) output.dataset.payload = encoded;
      frame.contentWindow?.postMessage({ type: 'android-figure-update', cardId, nonce, source: progressiveSvg(next.source) }, '*');
      return true;
    } catch {
      return false;
    }
  };
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('此可视化无法渲染。'));
      }
    }, 10_000);
    window.addEventListener('message', (event) => {
      const data = event.data as { type?: string; height?: unknown; id?: unknown; source?: unknown; cardId?: string; nonce?: string } | null;
      if (data?.type === 'socrates-viz-math') {
        if (data.cardId !== cardId || data.nonce !== nonce || !Number.isSafeInteger(data.id) || typeof data.source !== 'string' || data.source.length > 8000) return;
        void ensureKatex().then(() => {
          if (!frame.isConnected) return;
          frame.contentWindow?.postMessage({
            type: 'socrates-viz-math-result', cardId, nonce, id: data.id,
            html: renderMathLabelHtml(data.source as string, 'mathml'),
          }, '*');
        });
        return;
      }
      if (data?.cardId !== cardId || data.nonce !== nonce) return;
      if ((data?.type !== 'android-frame-size' && data?.type !== 'android-frame-ready') || typeof data.height !== 'number' || !Number.isFinite(data.height)) return;
      frame.style.height = `${Math.min(720, Math.max(140, Math.ceil(data.height) + 2))}px`;
      if ((data.type === 'android-frame-ready' || data.type === 'android-frame-size') && !settled) {
        settled = true;
        window.clearTimeout(timer);
        resolve();
      } else if (settled) reportReady();
    });
    root.append(frame);
  });
}

let renderError = '';

async function render(): Promise<void> {
  const root = document.querySelector<HTMLElement>('[data-socrates-output]');
  if (!root) return;
  try {
    const payload = decodePayload(root.dataset.payload || '');
    document.documentElement.dataset.mode = payload.dark ? 'dark' : 'light';
    if (payload.kind === 'visualization') {
      const spec = asVisualizationSpec(payload.spec);
      if (!spec) throw new Error('此可视化结果格式无法识别。');
      // GeoGebra is the one frontend renderer that downloads executable code
      // from a third-party CDN. Keep Android's artifact WebView fully local.
      // The tldraw whiteboard needs Vite `?url` font and icon assets that the
      // esbuild renderer bundle cannot load, so its module stays external
      // (see app/build.gradle) and Android shows the seed notes as text.
      if (spec.template === 'math_construction' || spec.template === 'whiteboard') {
        const fallback = document.createElement('pre');
        fallback.className = 'artifact-text';
        fallback.textContent = JSON.stringify(spec, null, 2);
        root.append(fallback);
        return;
      }
      const card = await mountVisualization(spec, root, { toolCallId: 'android-visualization' });
      if (!card) throw new Error('此结果暂时无法渲染。');
      window.SocratesAndroidUpdatePayload = (encoded: string) => {
        try {
          const next = decodePayload(encoded);
          if (next.kind !== 'visualization' || Boolean(next.dark) !== Boolean(payload.dark)) return false;
          const nextSpec = asVisualizationSpec(next.spec);
          const update = (card as unknown as { _visualizationUpdate?: (value: unknown) => boolean })._visualizationUpdate;
          if (!nextSpec || typeof update !== 'function' || !update(nextSpec)) return false;
          const output = document.querySelector<HTMLElement>('[data-socrates-output]');
          if (output) output.dataset.payload = encoded;
          reportReady();
          return true;
        } catch {
          return false;
        }
      };
      return;
    }
    if (payload.kind === 'figure') {
      await renderFigure(root, payload);
      return;
    }
    if (payload.kind === 'simulation') {
      const source = payload.source as import('./web/src/simulation/protocol.ts').RawSource;
      if (!source || typeof source !== 'object' || (source.kind !== 'physics' && source.kind !== 'demonstration'))
        throw new Error('此动态演示格式无法识别。');
      mountSimulation(root, source, payload.title);
      return;
    }
    renderArtifact(root, payload);
  } catch (error) {
    const fallback = document.createElement('pre');
    fallback.className = 'artifact-text';
    fallback.textContent = error instanceof Error ? error.message : '此结果暂时无法渲染。';
    root.replaceChildren(fallback);
    renderError = error instanceof Error ? error.message : '此结果暂时无法渲染。';
  }
}

void render().then(() => reportReady(renderError), (error) => {
  reportReady(error instanceof Error ? error.message : '此结果暂时无法渲染。');
});
