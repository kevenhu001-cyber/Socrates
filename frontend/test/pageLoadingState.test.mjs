import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { PageLoadingState } from '../src/react/ui/page/PageLoadingState.tsx';
import { LOADING_FEEDBACK_DELAY_MS } from '../src/ui/motion/index.ts';

test('loading feedback delays short requests, retains a reversible exit, and resets after disposal', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://local.test/' });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = Object.fromEntries(Object.keys(globals).map((key) => [key, globalThis[key]]));
  Object.assign(globalThis, globals);
  // JSDOM's own timers forward through the host scheduler; make cancellation
  // use the same mocked clock as scheduling.
  dom.window.setTimeout = globalThis.setTimeout;
  dom.window.clearTimeout = globalThis.clearTimeout;
  const root = createRoot(dom.window.document.getElementById('root'));
  const render = (active) =>
    act(() =>
      root.render(
        React.createElement(
          PageLoadingState,
          { active, label: 'Loading' },
          React.createElement('span', null, 'Skeleton'),
        ),
      ),
    );
  const node = () => document.querySelector('[data-page-loading]');
  const tick = (ms) => act(() => t.mock.timers.tick(ms));
  try {
    await render(true);
    await tick(LOADING_FEEDBACK_DELAY_MS - 1);
    assert.equal(node(), null);
    await render(false);
    await tick(500);
    assert.equal(node(), null);
    await render(true);
    await tick(LOADING_FEEDBACK_DELAY_MS);
    const original = node();
    assert.equal(original.getAttribute('role'), 'status');
    await render(false);
    assert.equal(original.dataset.pageLoading, 'leaving');
    assert.ok(original.hasAttribute('inert'));
    await tick(100);
    await render(true);
    assert.equal(node(), original);
    assert.equal(original.dataset.pageLoading, 'active');
    await tick(500);
    assert.equal(node(), original);
    await render(false);
    await tick(500);
    assert.equal(node(), null);
    await render(true);
    assert.equal(node(), null);
    await tick(LOADING_FEEDBACK_DELAY_MS);
    assert.equal(node().dataset.pageLoading, 'active');
    dom.window.matchMedia = () => ({ matches: true });
    await render(false);
    assert.equal(node(), null);
  } finally {
    await act(() => root.unmount());
    dom.window.close();
    Object.assign(globalThis, previous);
  }
});
