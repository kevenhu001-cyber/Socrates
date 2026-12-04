import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act, createRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { DeferredMenu } from '../src/react/menu/DeferredMenu.tsx';
import { useMorePopoverStore } from '../src/sidebar/morePopover.store.ts';
import {
  openMorePopover,
  setMorePopoverOpen,
  toggleMorePopover,
} from '../src/sidebar/morePopover.ts';

test('More popover owner shares open state and notifies React subscribers', () => {
  useMorePopoverStore.getState().setOpen(false);
  let notifications = 0;
  const unsubscribe = useMorePopoverStore.subscribe(() => {
    notifications += 1;
  });
  try {
    useMorePopoverStore.getState().setOpen(true);
    assert.equal(useMorePopoverStore.getState().isOpen, true);
    assert.equal(notifications, 1);
    useMorePopoverStore.getState().toggle();
    assert.equal(useMorePopoverStore.getState().isOpen, false);
    assert.equal(notifications, 2);
  } finally {
    unsubscribe();
    useMorePopoverStore.getState().setOpen(false);
  }
});

test('programmatic navigation opens More idempotently while explicit toggle remains reversible', () => {
  setMorePopoverOpen(false);
  openMorePopover();
  assert.equal(useMorePopoverStore.getState().isOpen, true);
  openMorePopover();
  assert.equal(useMorePopoverStore.getState().isOpen, true);
  toggleMorePopover();
  assert.equal(useMorePopoverStore.getState().isOpen, false);
  setMorePopoverOpen(true);
  assert.equal(useMorePopoverStore.getState().isOpen, true);
  setMorePopoverOpen(false);
});

test('a deferred menu preserves its trigger ref and cannot open after Escape during loading', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  const globals = ['window', 'document', 'Node', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT'];
  const previous = Object.fromEntries(globals.map((key) => [key, globalThis[key]]));
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    Node: dom.window.Node,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const container = document.getElementById('root');
  const root = createRoot(container);
  const ref = createRef();
  let renderMenuCount = 0;
  function Fixture() {
    const [open, setOpen] = useState(false);
    return React.createElement(DeferredMenu, {
      open,
      onOpenChange: (next) => setOpen(next),
      className: 'fixture-menu',
      trigger: React.createElement('button', { ref }, 'Open'),
      children: () => {
        renderMenuCount++;
        return null;
      },
    });
  }
  try {
    act(() => root.render(React.createElement(Fixture)));
    const trigger = container.querySelector('button');
    assert.equal(ref.current, trigger);
    act(() => trigger.click());
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');
    assert.equal(trigger.getAttribute('aria-busy'), 'true');
    act(() =>
      document.dispatchEvent(
        new window.KeyboardEvent('keydown', { key: 'Escape', isComposing: true }),
      ),
    );
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');
    act(() => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })));
    assert.equal(trigger.getAttribute('aria-expanded'), 'false');
    await act(async () => {
      await import('../src/react/menu/FoundationMenu.tsx');
    });
    assert.equal(renderMenuCount, 0);
    assert.equal(ref.current, trigger);
    assert.equal(container.querySelector('button'), trigger);
  } finally {
    act(() => root.unmount());
    for (const key of globals) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
    dom.window.close();
  }
});
