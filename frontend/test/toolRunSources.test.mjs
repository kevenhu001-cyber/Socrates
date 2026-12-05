/**
 * Unit tests for the tool row's source list.
 *
 * The standalone web-search results card is gone: the row renders its
 * sources from `toolCalls[].results` (react/tool-run). These tests pin the
 * contract the row owes the reader — duplicate entries collapse, unsafe
 * URLs never become links, and provider text is escaped.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSources } from '../src/react/tool-run/toolRunDetails.ts';
import { publicToolDetailOf } from '../src/react/tool-run/publicToolDetail.ts';

test('the source list drops duplicate entries and strips unsafe URLs', () => {
  const sources = normalizeSources([
    { title: 'Safe source', url: 'https://example.com/a', source: 'bing' },
    { title: 'Safe source', url: 'https://example.com/a' },
    { title: 'Unsafe source', url: 'javascript:alert(1)', source: '<img onerror=alert(1)>' },
  ]);

  assert.equal(sources.length, 2);
  assert.equal(sources[0].url, 'https://example.com/a');
  assert.equal(sources[0].host, 'example.com');
  /* A non-http(s) URL is dropped, so the row renders plain text, never a
     clickable `javascript:` link. */
  assert.equal(sources[1].url, '');
  assert.equal(sources[1].host, '');
});

test('source details retain readable long titles and snippets', () => {
  const title = 'A detailed research result '.repeat(6).trim();
  const snippet = 'A short description of the actual source.';
  const [source] = normalizeSources([{ title, url: 'https://example.com/research', snippet }]);
  assert.equal(source.title, title);
  assert.equal(source.snippet, snippet);
});

test('tool disclosures animate both ways without keeping closed content focusable', async () => {
  await withDom(async ({ root, document, React, act }) => {
    const { ToolRunDisclosureBody } = await import('../src/react/tool-run/ToolRunDisclosure.tsx');
    const render = (open) =>
      root.render(
        React.createElement(
          ToolRunDisclosureBody,
          { id: 'detail', open },
          React.createElement('button', { id: 'detail-action' }, 'Source'),
        ),
      );
    await act(() => render(false));
    const region = document.getElementById('detail');
    assert.equal(region.getAttribute('aria-hidden'), 'true');
    assert.ok(region.hasAttribute('inert'));
    assert.equal(region.textContent, '');
    await act(() => render(true));
    const button = document.getElementById('detail-action');
    assert.equal(region.getAttribute('aria-hidden'), 'false');
    assert.ok(!region.hasAttribute('inert'));
    await act(() => render(false));
    assert.equal(document.getElementById('detail-action'), button);
    assert.ok(region.hasAttribute('inert'));
    await act(() => render(true));
    assert.equal(document.getElementById('detail-action'), button, 'reopen retains content');
    await act(() => render(false));
    await act(() => {
      const end = new document.defaultView.Event('transitionend', { bubbles: true });
      Object.defineProperty(end, 'propertyName', { value: 'grid-template-rows' });
      region.dispatchEvent(end);
    });
    assert.equal(region.textContent, '');
    assert.equal(document.getElementById('detail'), region, 'aria-controls remains valid');
  });
});

test('source favicon load state belongs to the current origin, not a previous visit', async () => {
  await withDom(async ({ root, document, React, act }) => {
    const { SourceAvatar } = await import('../src/react/sources/SourceAvatar.tsx');
    const render = (host, path) =>
      root.render(
        React.createElement(SourceAvatar, {
          url: 'https://' + host + path,
          host,
          className: 'avatar',
        }),
      );
    await act(() => render('alpha.test', '/first'));
    const original = document.querySelector('img');
    await act(() => original.dispatchEvent(new document.defaultView.Event('load')));
    assert.equal(document.querySelector('.avatar').textContent, '');
    await act(() => render('alpha.test', '/second'));
    assert.equal(document.querySelector('img'), original, 'same-origin URL update preserves image');
    await act(() => render('beta.test', '/'));
    assert.equal(document.querySelector('.avatar').textContent, 'B');
    await act(() =>
      document.querySelector('img').dispatchEvent(new document.defaultView.Event('error')),
    );
    assert.equal(document.querySelector('img'), null);
    await act(() => render('alpha.test', '/'));
    assert.equal(
      document.querySelector('.avatar').textContent,
      'A',
      'show fallback until new image loads',
    );
    assert.notEqual(document.querySelector('img'), original);
  });
});

test('source chips keep focused links when the representative page changes', async () => {
  await withDom(async ({ root, document, React, act }) => {
    const { ToolRunDetail } = await import('../src/react/tool-run/ToolRunDetail.tsx');
    const render = (url) =>
      root.render(
        React.createElement(ToolRunDetail, {
          detail: publicToolDetailOf({
            id: 'search',
            name: 'web_search',
            results: [
              { title: 'Result', url },
              { title: 'Unsafe', url: 'javascript:alert(1)' },
            ],
          }),
        }),
      );
    await act(() => render('https://example.test/first'));
    const link = document.querySelector('a.tool-source-chip');
    assert.equal(link.target, '_blank');
    assert.equal(link.rel, 'noopener noreferrer');
    assert.equal(document.querySelectorAll('a.tool-source-chip').length, 1);
    assert.equal(
      document.querySelectorAll('.tool-source-chip').length,
      1,
      'invalid sources are not actionable chips',
    );
    link.focus();
    await act(() => render('https://example.test/second'));
    assert.equal(document.activeElement, link);
    assert.equal(link.href, 'https://example.test/second');
  });
});

test('shared trigger is static without details and accessible when expandable', async () => {
  await withDom(async ({ root, document, React, act }) => {
    const { ToolRunTrigger } = await import('../src/react/tool-run/ToolRunTrigger.tsx');
    let clicks = 0;
    const render = (expandable) =>
      root.render(
        React.createElement(
          ToolRunTrigger,
          {
            testId: 'row',
            label: 'Search',
            bodyId: 'detail',
            open: false,
            onToggle: expandable ? () => clicks++ : undefined,
          },
          'Search',
        ),
      );
    await act(() => render(false));
    assert.equal(document.querySelector('[data-testid="row"]').tagName, 'DIV');
    await act(() => render(true));
    const trigger = document.querySelector('[data-testid="row"]');
    assert.equal(trigger.tagName, 'BUTTON');
    assert.equal(trigger.getAttribute('aria-controls'), 'detail');
    assert.equal(trigger.getAttribute('aria-expanded'), 'false');
    await act(() => trigger.click());
    assert.equal(clicks, 1);
  });
});

async function withDom(run) {
  const { JSDOM } = await import('jsdom');
  const React = (await import('react')).default;
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://local.test/' });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    Element: dom.window.Element,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = Object.fromEntries(Object.keys(globals).map((key) => [key, globalThis[key]]));
  Object.assign(globalThis, globals);
  const root = createRoot(dom.window.document.getElementById('root'));
  try {
    await run({ root, document: dom.window.document, React, act });
  } finally {
    await act(() => root.unmount());
    dom.window.close();
    Object.assign(globalThis, previous);
  }
}

test('source detail keeps distinct subdomains and deduplicates pages on the same site', async () => {
  await withDom(async ({ root, document, React, act }) => {
    const { ToolRunRow } = await import('../src/react/tool-run/ToolRunRow.tsx');
    const { ToolRunDisclosureProvider } =
      await import('../src/react/tool-run/ToolRunDisclosure.tsx');
    await act(() =>
      root.render(
        React.createElement(
          ToolRunDisclosureProvider,
          null,
          React.createElement(ToolRunRow, {
            live: false,
            call: {
              id: 'search',
              name: 'web_search',
              status: 'completed',
              results: [
                { url: 'https://help.example.test/one', title: 'One' },
                { url: 'https://help.example.test/two', title: 'Two' },
                { url: 'https://docs.example.test/three', title: 'Three' },
              ],
            },
          }),
        ),
      ),
    );
    const row = document.querySelector('[data-testid="tool-row-search"]');
    assert.equal(row.querySelectorAll('[data-testid="tool-site-mark"]').length, 2);
    assert.equal(row.getAttribute('aria-expanded'), 'false');
    await act(() => row.click());
    assert.deepEqual(
      [...document.querySelectorAll('[data-testid="tool-source-host"]')].map(
        (node) => node.textContent,
      ),
      ['help.example.test', 'docs.example.test'],
    );
  });
});
