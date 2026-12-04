import test from 'node:test';
import assert from 'node:assert/strict';

import { JSDOM } from 'jsdom';
import { act } from 'react';

/* The copy-control observer must wire a `.code-block-header` that is
   inserted on its own (wireCodeBlockHeaders inserts the header node
   directly), while scanning only the added subtree. */
const dom = new JSDOM(
  '<!doctype html><html><body><div id="msgList"><div class="msg-body">' +
    '<pre><code class="language-js">const x = 1;</code></pre>' +
    '</div></div></body></html>',
  { url: 'http://localhost/' },
);
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Node = dom.window.Node;
globalThis.MutationObserver = dom.window.MutationObserver;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { installCodeBlockCopy } = await import('../src/render/markdown.ts');

function nextMutation() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/* The actions are mounted from a dynamically imported React module and then
   committed by createRoot().render(), so one macrotask is not enough: poll
   until the control appears instead of guessing at a delay. */
async function waitFor(check, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = check();
    if (value || Date.now() >= deadline) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test('an inserted code-block header gets the copy control', async () => {
  installCodeBlockCopy();
  const pre = document.querySelector('.msg-body pre');
  assert.ok(pre, 'fixture pre missing');

  const header = document.createElement('div');
  header.className = 'code-block-header';
  pre.parentNode.insertBefore(header, pre);

  assert.ok(
    await waitFor(() => header.querySelector('.code-block-copy')),
    'shadcn copy button was not mounted',
  );
  assert.ok(header.querySelector('.code-block-expand'), 'shadcn expand button was not mounted');
});

test('a header inside a tool card is left alone', async () => {
  const card = document.createElement('div');
  card.className = 'agent-tool-card';
  const body = document.createElement('div');
  body.className = 'msg-body';
  const pre = document.createElement('pre');
  body.appendChild(pre);
  card.appendChild(body);
  document.body.appendChild(card);

  const header = document.createElement('div');
  header.className = 'code-block-header';
  pre.parentNode.insertBefore(header, pre);
  await nextMutation();

  assert.equal(header.querySelector('.code-block-copy'), null);
});

test('copy feedback waits for a confirmed clipboard write, ignores repeated pending clicks and supports failure', async () => {
  const copy = document.querySelector('.msg-body .code-block-copy');
  assert.ok(copy);
  const original = Object.getOwnPropertyDescriptor(globalThis.navigator, 'clipboard');
  const originalExec = document.execCommand;
  let settle;
  let calls = 0;
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText(text) {
        assert.equal(text, 'const x = 1;');
        calls++;
        return new Promise((resolve) => {
          settle = resolve;
        });
      },
    },
  });
  try {
    await act(async () => {
      copy.click();
      copy.click();
    });
    assert.equal(calls, 1, 'only one clipboard write while pending');
    assert.equal(copy.classList.contains('copied'), false);
    await act(async () => {
      settle();
    });
    assert.equal(copy.classList.contains('copied'), true);
    assert.equal(copy.getAttribute('data-ui-variant'), 'ghost');

    // Denial must fall back to the browser selection path, not claim success.
    globalThis.navigator.clipboard.writeText = async () => {
      throw new Error('denied');
    };
    document.execCommand = () => false;
    await act(async () => {
      copy.click();
    });
    assert.ok(await waitFor(() => copy.classList.contains('copy-failed')));
    assert.equal(copy.classList.contains('copied'), false);
    assert.equal(copy.getAttribute('data-ui-variant'), 'ghost');

    document.execCommand = () => true;
    await act(async () => {
      copy.click();
    });
    assert.ok(await waitFor(() => copy.classList.contains('copied')));
    assert.equal(copy.classList.contains('copy-failed'), false);
  } finally {
    if (original) Object.defineProperty(globalThis.navigator, 'clipboard', original);
    else delete globalThis.navigator.clipboard;
    document.execCommand = originalExec;
  }
});
