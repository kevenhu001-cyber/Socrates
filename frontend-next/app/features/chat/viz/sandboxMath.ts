/**
 * In-frame math bridge for sandboxed figures.
 *
 * A sandboxed frame is an opaque origin, so it cannot load KaTeX itself.
 * Labels that look like TeX are posted to the parent, typeset there, and the
 * resulting HTML is painted back into the frame. This is the same handshake
 * the legacy client used (`visualizationSandboxMath.ts`); the script is
 * emitted as a string rather than serialising a function so a minifier cannot
 * rename the helpers it closes over.
 */
import { MATH_LABEL_TRIGGER } from '../../../lib/latex';

export function sandboxMathScript(): string {
  const pattern = JSON.stringify(MATH_LABEL_TRIGGER.source).replace(/</g, '\\u003c');
  return String.raw`<script>(function(mathPattern){
  var trigger = new RegExp(mathPattern);
  var skip = 'script,style,textarea,pre,code,option,title,desc,math,.katex,[data-viz-math]';
  var pending = new Map();
  var requested = new WeakMap();
  var sequence = 0;
  var queued = false;
  var dirty = new Set();
  function elementFor(node){ return node.nodeType === 1 ? node : node.parentElement; }
  function eligible(node){
    var element = elementFor(node);
    if (!element || element.closest(skip)) return false;
    var text = node.nodeType === 3 ? node.data : (node.textContent || '');
    return trigger.test(text);
  }
  function applySpan(node, html){
    var span = document.createElement('span');
    span.setAttribute('data-viz-math','');
    span.innerHTML = html;
    node.replaceWith(span);
  }
  function applySvgText(node, html, entry){
    var box;
    try { box = node.getBBox(); } catch (error) { return; }
    if (!box || !box.width || !box.height) return;
    var ns = 'http://www.w3.org/2000/svg';
    var overlay = document.createElementNS(ns, 'foreignObject');
    overlay.setAttribute('data-viz-math','');
    var style = getComputedStyle(node);
    var anchor = style.textAnchor === 'middle' ? 0.5 : style.textAnchor === 'end' ? 1 : 0;
    var size = parseFloat(style.fontSize) || 14;
    var width = Math.max(box.width, size * 4);
    var height = Math.max(box.height, size * 2);
    overlay.setAttribute('x', String(box.x + (box.width - width) * anchor));
    overlay.setAttribute('y', String(box.y + (box.height - height) / 2));
    overlay.setAttribute('width', String(width));
    overlay.setAttribute('height', String(height));
    if (node.hasAttribute('transform')) overlay.setAttribute('transform', node.getAttribute('transform'));
    overlay.style.cssText = 'overflow:visible;pointer-events:none';
    var content = document.createElement('div');
    content.style.cssText = 'display:flex;align-items:center;height:100%;white-space:nowrap';
    content.style.justifyContent = anchor === 1 ? 'flex-end' : anchor ? 'center' : 'flex-start';
    content.style.color = style.fill || style.color;
    content.style.fontSize = style.fontSize;
    var line = document.createElement('span');
    line.innerHTML = html;
    content.appendChild(line);
    overlay.appendChild(content);
    node.after(overlay);
    node.style.opacity = '0';
    var watch = new MutationObserver(function(){
      if (requested.get(node) === entry) requested.delete(node);
      overlay.remove();
      node.style.removeProperty('opacity');
      watch.disconnect();
    });
    watch.observe(node, { childList: true, characterData: true, subtree: true });
  }
  function request(node, source){
    if (pending.size >= 200) { dirty.add(node); return; }
    var id = ++sequence;
    var entry = { node: node, source: source };
    requested.set(node, entry);
    pending.set(id, entry);
    try {
      window.parent.postMessage({ type: 'socrates-viz-math', id: id, source: source.slice(0, 8000) }, '*');
    } catch (error) {
      pending.delete(id);
    }
  }
  function scanNode(node){
    if (node.nodeType === 3) {
      var svgText = node.parentElement && node.parentElement.closest ? node.parentElement.closest('text') : null;
      if (svgText) {
        var svgSource = svgText.textContent || '';
        if (eligible(svgText) && (!requested.get(svgText) || requested.get(svgText).source !== svgSource)) request(svgText, svgSource);
        return;
      }
      if (!eligible(node)) return;
      if (requested.get(node) && requested.get(node).source === node.data) return;
      request(node, node.data);
    }
  }
  function collect(node){
    if (!node) return;
    if (node.nodeType === 3) { scanNode(node); return; }
    if (node.nodeType !== 1) return;
    var walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    var child;
    while ((child = walker.nextNode())) scanNode(child);
  }
  function scan(){
    queued = false;
    var nodes = Array.from(dirty);
    dirty.clear();
    for (var i = 0; i < nodes.length; i++) collect(nodes[i]);
  }
  function schedule(){ if (!queued && dirty.size) { queued = true; requestAnimationFrame(scan); } }
  var observer = new MutationObserver(function(records){
    for (var i = 0; i < records.length; i++) {
      var record = records[i];
      if (record.type === 'characterData') dirty.add(record.target);
      else for (var j = 0; j < record.addedNodes.length; j++) dirty.add(record.addedNodes[j]);
    }
    schedule();
  });
  window.addEventListener('message', function(event){
    var data = event.data;
    if (event.source !== window.parent || !data || data.type !== 'socrates-viz-math-result') return;
    var entry = pending.get(data.id);
    if (!entry) return;
    pending.delete(data.id);
    schedule();
    if (requested.get(entry.node) !== entry || !entry.node.isConnected) return;
    if (typeof data.html !== 'string' || !data.html) return;
    var current = entry.node.nodeType === 3 ? entry.node.data : (entry.node.textContent || '');
    if (current !== entry.source) return;
    if (entry.node.nodeType === 1) applySvgText(entry.node, data.html, entry);
    else applySpan(entry.node, data.html);
  });
  function start(){
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    dirty.add(document.body);
    scan();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})(${pattern})</script>`;
}
