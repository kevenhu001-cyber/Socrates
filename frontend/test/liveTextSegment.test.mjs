import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { marked } from 'marked';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { LiveTextSegment } from '../src/react/tool-run/LiveTextSegment.tsx';

test('tail promotion retains paragraph, selection and code DOM through completion', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalAct = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // This test checks reconciliation, independent of animation timing.
  dom.window.__socratesSmoothStream = false;
  dom.window.__socratesLegacy = { postRender: {} };
  const host = document.getElementById('root');
  const root = createRoot(host);
  const paint = (text) => ({ __html: marked.parse(text) });
  const render = (text, live = true) =>
    act(() =>
      root.render(createElement(LiveTextSegment, { text, live, settled: paint, tail: paint })),
    );
  try {
    await render('First paragraph.');
    const paragraph = host.querySelector('p');
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    window.getSelection().addRange(range);
    await render('First paragraph.\n\nSecond paragraph.');
    assert.equal(host.querySelector('p'), paragraph);
    assert.equal(window.getSelection().toString(), 'First paragraph.');
    const source = 'First paragraph.\n\nSecond paragraph.\n\n```js\nconst value = 1;\n```';
    await render(source);
    const code = host.querySelector('pre');
    code.dataset.localState = 'preserved';
    await render(source + '\n\nLast paragraph.');
    assert.equal(host.querySelector('pre'), code);
    assert.equal(code.dataset.localState, 'preserved');
    await render(source + '\n\nLast paragraph.\n\n', false);
    assert.equal(host.querySelector('p'), paragraph);
    assert.equal(host.querySelector('pre'), code);
    assert.equal(host.querySelectorAll('.is-live').length, 0);
    assert.equal(host.querySelector('[data-prose-last] p').textContent, 'Last paragraph.');
    // Replaced/truncated input must still rebuild the correct content.
    await render('Replacement.');
    assert.equal(host.textContent, 'Replacement.\n');
  } finally {
    await act(() => root.unmount());
    dom.window.close();
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
    globalThis.IS_REACT_ACT_ENVIRONMENT = originalAct;
  }
});

test('raw-only assistant prose wires visualization placeholders after the lazy child mounts', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalAct = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { setLegacyActions, resetBridgeCache } = await import('../src/react/legacy/gateway.ts');
  const calls = [];
  setLegacyActions({
    postRender: {
      reclaimVizCards: () => calls.push('reclaim'),
      schedulePendingMermaid: () => calls.push('mermaid'),
      processPendingViz: () => calls.push('viz'),
      processPendingVizActions: () => calls.push('actions'),
      wireCodeBlockHeaders: () => calls.push('headers'),
    },
  });
  const host = document.getElementById('root');
  const root = createRoot(host);
  const paint = (text) => ({
    __html: text
      ? '<div class="viz" data-viz-state="loading"><div class="viz-body">Rendering</div></div>'
      : '',
  });
  try {
    await act(() =>
      root.render(
        createElement(LiveTextSegment, {
          text: 'A diagram',
          live: false,
          settled: paint,
          tail: paint,
        }),
      ),
    );
    assert.deepEqual(calls.slice(0, 5), ['reclaim', 'mermaid', 'viz', 'actions', 'headers']);
    calls.length = 0;
    const { IntelligentTextSegment } =
      await import('../src/react/intelligent-ui/IntelligentTextSegment.tsx');
    await act(() =>
      root.render(
        createElement(IntelligentTextSegment, {
          text: 'A restored diagram',
          live: false,
          tools: [],
          prose: { settled: paint, tail: paint },
        }),
      ),
    );
    assert.deepEqual(
      calls.slice(0, 5),
      ['reclaim', 'mermaid', 'viz', 'actions', 'headers'],
      'settled raw-only prose owns the same widget initialization',
    );
  } finally {
    await act(() => root.unmount());
    resetBridgeCache();
    dom.window.close();
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
    globalThis.IS_REACT_ACT_ENVIRONMENT = originalAct;
  }
});

test('stream cursor retains the same node only for a visible normal finish', async () => {
  const { StreamCursor } = await import('../src/react/tool-run/StreamCursor.tsx');
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
  const previous = [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT];
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.getElementById('root');
  const root = createRoot(host);
  const render = (mode, state) =>
    act(() => root.render(createElement(StreamCursor, { mode, state })));
  const cursor = () => host.querySelector('.stream-cursor');
  try {
    await render('exit');
    assert.equal(cursor(), null, 'history never mounts an exit cursor');
    await render('visible', 'starved');
    const node = cursor();
    assert.ok(node.classList.contains('is-starved'));
    await render('exit');
    assert.equal(cursor(), node);
    assert.ok(node.classList.contains('is-settling'));
    // A retry during the exit keeps the original node, cancels disposal.
    await render('visible');
    assert.equal(cursor(), node);
    assert.equal(node.classList.contains('is-settling'), false);
    await render('exit');
    const finish = new window.Event('transitionend', { bubbles: true });
    Object.defineProperty(finish, 'propertyName', { value: 'opacity' });
    await act(() => node.dispatchEvent(finish));
    assert.equal(cursor(), null);
    await render('visible');
    await render('hidden');
    assert.equal(cursor(), null, 'a tool/error/stop replaces the cursor immediately');
    await render('exit');
    assert.equal(cursor(), null, 'a hidden cursor cannot appear on completion');
    await render('visible');
    await render('exit');
    await act(() => new Promise((resolve) => setTimeout(resolve, 250)));
    assert.equal(cursor(), null, 'fallback cleans up absent transition events');
    window.matchMedia = (query) => ({ matches: query.includes('prefers-reduced-motion') });
    await render('visible');
    await render('exit');
    assert.equal(cursor(), null, 'reduced motion skips the fade');
  } finally {
    await act(() => root.unmount());
    dom.window.close();
    [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT] = previous;
  }
});
