import { visualizationSandboxMath } from './visualizationSandboxMath.ts';
import { repairThroughAndroidBridge } from './androidRepairBridge.ts';
import { MATH_LABEL_TRIGGER } from './latex.ts';
import { NATIVE_ISLAND_SANDBOX } from '../ui/nativeIslandFrame.ts';
/* Sandboxed extension rendering and model-facing repair routing. */
/* Extension content is self-contained: tags and CSP block executable/network
   escape paths, and resource URLs are limited to fragments or inline data.
   External images and CSS imports would be blocked by the iframe CSP anyway,
   so reject them before rendering with a useful repair error. */

export interface ExtensionSpec {
  payload: { source?: string };
  template?: string;
  title?: string;
  accessibilitySummary?: string;
}

/* `interactive_simulation` would be a
   contradiction if it rejected <script>: an "interactive" template
   that can never run code fails validation on every genuinely
   interactive submission, then burns the retry budget. Inline
   scripts + event handlers are therefore allowed for that template
   — the iframe runs opaque-origin (sandbox="allow-scripts" only),
   CSP connect-src 'none', no popups, so a script cannot reach the
   parent, the network, or cookies. Same containment the fenced
   ```viz blocks already rely on. `svg_illustration` stays
   script-free: it is static art and gains nothing from executing. */
function containsUnsafeMarkup(src: string, allowScripts: boolean): boolean {
  /* Keep the same frame containment contract as frontend-next: meta refresh
     could navigate the sandbox, while foreignObject smuggles an HTML subtree
     into nominally static SVG art. `<metadata>` remains allowed. */
  const tagBan = allowScripts
    ? /<(?:iframe|object|embed|form|meta)\b/i
    : /<(?:script|iframe|object|embed|form|meta|foreignObject)\b/i;
  return (
    tagBan.test(src) ||
    (!allowScripts && /\son\w+\s*=/i.test(src)) ||
    /\b(?:fetch|xmlhttprequest|websocket|sendbeacon|eventsource)\b/i.test(src) ||
    /@import\b/i.test(src)
  );
}

function isAllowedInlineResource(value: string): boolean {
  if (/^(?:javascript|vbscript|livescript|mocha|data\s*:\s*text\/html)/i.test(value)) return false;
  return /^(?:#|data:(?:image\/|font\/)|blob:)/i.test(value);
}

function hasUnsafeResourceReference(src: string, referencePattern: RegExp): boolean {
  let match: RegExpExecArray | null;
  while ((match = referencePattern.exec(src)) !== null) {
    const value = String(match[1] || match[2] || match[3] || '').trim();
    if (!isAllowedInlineResource(value)) return true;
  }
  return false;
}

function extensionIsSafe(source: unknown, allowScripts: boolean): boolean {
  const src = String(source || '');
  if (containsUnsafeMarkup(src, allowScripts)) return false;
  const attrRe =
    /\b(?:src|href|action|formaction|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  const cssUrlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]+))\s*\)/gi;
  return !hasUnsafeResourceReference(src, attrRe) && !hasUnsafeResourceReference(src, cssUrlRe);
}

function standaloneSvgSource(source: unknown): string {
  const normalized = String(source || '')
    .replace(/^\uFEFF?\s*<\?xml[^?]*\?>\s*/i, '')
    .trim();
  if (!/^<svg\b/i.test(normalized)) return '';
  if (!/<\/svg>\s*$/i.test(normalized) && !/^<svg\b[^>]*\/>\s*$/i.test(normalized)) return '';
  return normalized;
}

export function renderExtension(
  spec: ExtensionSpec,
  cardId: string,
  escapeHtml: (value: unknown) => string,
): string {
  const source = String(spec.payload.source || '');
  const allowScripts = spec.template === 'interactive_simulation';
  if (!extensionIsSafe(source, allowScripts)) throw new Error('extension_security_check_failed');
  const nonce = 'viz-' + cardId + '-' + Math.random().toString(36).slice(2);
  const csp =
    "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; font-src data:; form-action 'none'; base-uri 'none'";
  /* sandboxed extension iframes use the platform font
     stack instead of blocking on fonts.googleapis.com. */
  const svgSource = spec.template === 'svg_illustration' ? standaloneSvgSource(source) : '';
  if (spec.template === 'svg_illustration' && !svgSource)
    throw new Error('svg_document_root_invalid');
  const renderSource = svgSource
    ? svgSource.replace(
        /^<svg\b/i,
        '<svg role="img" aria-label="' + escapeHtml(spec.accessibilitySummary) + '"',
      )
    : source.replace(/^\uFEFF?\s*<\?xml[^?]*\?>\s*/i, '');
  const fontPreload =
    '<style>body{font-family:"Noto Sans SC","Inter","PingFang SC","Microsoft YaHei",sans-serif;margin:0;padding:0}' +
    (spec.template === 'svg_illustration'
      ? 'html,body{width:100%;height:100%;margin:0;padding:0;overflow:hidden;background:transparent}body{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr);place-items:center;background:transparent}svg{max-width:100%;max-height:100%}'
      : '') +
    '</style>';
  /* an interactive_simulation script throwing inside
     the sandbox used to be invisible: the iframe stayed silent and the
     card looked permanently empty. Report error/unhandledrejection to
     the parent (nonce-tagged, same handshake as socrates-viz-ready) so
     the card can surface a diagnostic and a repair affordance. */
  const headScript =
    '<script>(function(){' +
    'function post(m){try{window.parent.postMessage(m,"*")}catch(e){}}' +
    'window.addEventListener("error",function(e){post({type:"socrates-viz-error",cardId:' +
    JSON.stringify(cardId) +
    ',nonce:' +
    JSON.stringify(nonce) +
    ',message:String((e&&e.message)||"runtime error").slice(0,300)})});' +
    'window.addEventListener("unhandledrejection",function(e){post({type:"socrates-viz-error",cardId:' +
    JSON.stringify(cardId) +
    ',nonce:' +
    JSON.stringify(nonce) +
    ',message:String((e&&e.reason&&(e.reason.message||e.reason))||"unhandled rejection").slice(0,300)})});' +
    'post({type:"socrates-viz-ready",cardId:' +
    JSON.stringify(cardId) +
    ',nonce:' +
    JSON.stringify(nonce) +
    '})' +
    '})()</script>';
  const mathScript =
    '<script>(' +
    visualizationSandboxMath.toString() +
    ')(' +
    JSON.stringify(cardId).replace(/</g, String.raw`\u003c`) +
    ',' +
    JSON.stringify(nonce) +
    ',' +
    JSON.stringify(MATH_LABEL_TRIGGER.source).replace(/</g, String.raw`\u003c`) +
    ')</script>';
  // Report the content's natural height, not the iframe viewport height. This
  // lets long simulations grow and shrink as controls reveal or hide content.
  const resizeScript = allowScripts
    ? '<script>(function(){' +
      'var pending=0,last=0;function measure(){pending=0;if(!document.body)return;' +
      'var h=Math.ceil(Math.max(document.body.getBoundingClientRect().height,document.body.scrollHeight));' +
      'if(h>0&&h!==last){last=h;window.parent.postMessage({type:"socrates-viz-size",cardId:' +
      JSON.stringify(cardId).replace(/</g, String.raw`\u003c`) +
      ',nonce:' +
      JSON.stringify(nonce) +
      ',height:h},"*")}}' +
      'function schedule(){if(!pending)pending=requestAnimationFrame(measure)}' +
      'function start(){if(!document.body)return;new ResizeObserver(schedule).observe(document.body);' +
      'new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true,attributes:true,characterData:true});schedule()}' +
      'if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();' +
      'window.addEventListener("load",schedule)})()</script>'
    : '';
  const documentSource =
    '<!doctype html><meta http-equiv="Content-Security-Policy" content="' +
    csp +
    '">' +
    fontPreload +
    headScript +
    mathScript +
    renderSource +
    resizeScript;
  return (
    `<iframe class="visualization-extension" sandbox="${NATIVE_ISLAND_SANDBOX.visualization}"${allowScripts ? '' : ' tabindex="-1"'} title="` +
    escapeHtml(spec.title) +
    '" data-card-id="' +
    escapeHtml(cardId) +
    '" data-nonce="' +
    escapeHtml(nonce) +
    '" srcdoc="' +
    escapeHtml(documentSource) +
    '"></iframe>'
  );
}

/* model-facing repair request for a client-side
   render failure. Rides the existing `tool-retry` CustomEvent
   (detail.prompt → verbatim next-turn message). The model already has
   the full spec in context from its own tool call, so the prompt only
   carries template/title + the error. */
function extensionRepairPrompt(spec: ExtensionSpec | null | undefined, errMsg: unknown): string {
  let msg =
    'The Visualization card "' +
    String(spec?.title || '').slice(0, 80) +
    '" (template: ' +
    spec?.template +
    ') failed to render in the client: ' +
    String(errMsg || 'render error').slice(0, 300) +
    '. Rebuild it with render_intelligent_ui using one native node {id, type: "visualization", template, title, payload, accessibilitySummary} inside {version:1,nodes:[...]} — fix the payload, or switch to a simpler built-in template (chart/graph templates are more reliable than extension templates).';
  /* GeoGebra is the only renderer loaded from a third-party CDN. When
     the CDN itself is unreachable, retrying the same template cannot
     help — tell the model to express the construction with a
     self-hosted template instead. */
  const renderError = String(errMsg || '');
  if (
    /deployggb/i.test(renderError) ||
    /geogebra[^.]{0,80}cdn[^.]{0,80}(?:unreachable|unavailable|failed|timed out)/i.test(renderError)
  ) {
    msg +=
      " GeoGebra's CDN is unreachable from this client, so math_construction cannot work right now — rebuild the figure with the `geometry` or `function` template instead.";
  } else if (/geogebra/i.test(renderError)) {
    msg +=
      ' The GeoGebra applet failed locally. If the command syntax is valid, retry the applet once; for a simple planar construction, switch to the built-in `geometry` template.';
  }
  return msg;
}

export function dispatchExtensionRepair(
  card: Element | null | undefined,
  spec: ExtensionSpec,
  errMsg: unknown,
): void {
  if (!card || typeof card.dispatchEvent !== 'function') return;
  const prompt = extensionRepairPrompt(spec, errMsg);
  /* The Android embedding is a single restricted WebView rather than the web
     transcript's DOM tree, so a bubbling tool-retry event has no native
     listener there. The narrow bridge hands the same editable repair prompt
     to the composer and is capability-gated because Android exposes bridge
     objects to sandboxed frames as well. */
  repairThroughAndroidBridge(prompt);
  card.dispatchEvent(
    new CustomEvent('tool-retry', {
      bubbles: true,
      detail: { tool: 'render_intelligent_ui', prompt },
    }),
  );
}
