import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { createParser } from '@openuidev/react-lang';
import { library } from '../src/react/intelligent-ui/openui/library.ts';
import { coordinate, boundsOf, lngLat } from '../src/react/intelligent-ui/openui/map/geometry.ts';
import { localImageUrl } from '../src/react/intelligent-ui/openui/remoteData.ts';

const PROGRAM = `root = Col([map, image, Text("Selected: " + $place)])
$place = ""
map = Map([MapMarker("Eiffel Tower", null, null, "Landmarks", null, "Eiffel Tower Paris France"), MapMarker("Louvre", 48.8606, 2.3376, "Museums")], true, $place)
image = SearchImage("Eiffel Tower Paris", 1.5, "lg", "cover")`;

test('map, named markers and SearchImage use the real OpenUI dialect', () => {
  const result = createParser(library.toJSONSchema(), 'Col').parse(PROGRAM);
  assert.deepEqual(result.meta.errors, []);
  assert.equal(result.stateDeclarations.$place, '');
  assert.equal(library.toSpec().components.MapMarker.signature.includes('place?: string'), true);
});
test('coordinate math preserves latitude/longitude order and rejects invalid values', () => {
  assert.deepEqual(coordinate(48.8584, 2.2945), [48.8584, 2.2945]);
  assert.deepEqual(lngLat([48.8584, 2.2945]), [2.2945, 48.8584]);
  assert.deepEqual(
    boundsOf([
      [48.8584, 2.2945],
      [48.8606, 2.3376],
    ]),
    [
      [2.2945, 48.8584],
      [2.3376, 48.8606],
    ],
  );
  for (const pair of [
    [NaN, 0],
    [91, 0],
    [0, 181],
    ['48', 2],
    [Infinity, 0],
  ])
    assert.equal(coordinate(...pair), null);
});
test('search images can only load through the local media endpoint', () => {
  const local = '/api/v2/intelligent-ui/image?url=encoded-provider-image';
  assert.equal(localImageUrl(local), local);
  for (const value of [
    'https://outside.test/a.png',
    '//outside.test/a.png',
    '/api/v2/intelligent-ui/image/../../private?q=x',
    'javascript:alert(1)',
  ])
    assert.equal(localImageUrl(value), null);
});

test('image lightbox preserves selection identity, modal focus and copy feedback across list updates', async () => {
  const dom = new JSDOM(
    '<div id="appShell"><button id="opener">Open</button><div id="root"></div></div>',
    { url: 'https://local.test/' },
  );
  const globals = [
    'window',
    'document',
    'HTMLElement',
    'Node',
    'Element',
    'React',
    'IS_REACT_ACT_ENVIRONMENT',
  ];
  const previous = Object.fromEntries(globals.map((key) => [key, globalThis[key]]));
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    Element: dom.window.Element,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const originalClipboard = Object.getOwnPropertyDescriptor(globalThis.navigator, 'clipboard');
  let finishWrite;
  const writes = [];
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText(value) {
        writes.push(value);
        return new Promise((resolve) => {
          finishWrite = resolve;
        });
      },
    },
  });
  const { ImageLightbox } = await import('../src/react/intelligent-ui/ImageLightbox.tsx');
  const opener = document.getElementById('opener');
  const shell = document.getElementById('appShell');
  opener.focus();
  const root = createRoot(document.getElementById('root'));
  const images = ['A', 'B', 'C'].map((alt) => ({ src: '/' + alt + '.png', alt }));
  const render = (items, initialIndex) =>
    root.render(
      React.createElement(ImageLightbox, {
        images: items,
        initialIndex,
        open: true,
        onClose: () => {},
      }),
    );
  const dialog = () => document.querySelector('.intui-lightbox-backdrop');
  const photo = () => dialog().querySelector('.intui-lightbox-img-wrapper img').getAttribute('alt');
  const copy = () =>
    [...dialog().querySelectorAll('button')].find((button) =>
      button.querySelector('.sr-only[aria-live]'),
    );
  const key = (value) =>
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: value, cancelable: true }));
  try {
    await act(async () => render(images, 1));
    const idleLabel = copy().getAttribute('aria-label');
    const { i18n } = await import('../src/ui/legacyI18n.ts');
    assert.equal(photo(), 'B');
    assert.equal(shell.hasAttribute('inert'), true);
    assert.equal(document.activeElement.classList.contains('intui-lightbox-close'), true);
    act(() => key('ArrowRight'));
    assert.equal(photo(), 'C');
    await act(async () => render(images.slice(1), 0));
    assert.equal(photo(), 'C', 'removing an earlier image must not reset the selection');
    assert.equal(dialog().querySelector('.intui-lightbox-counter').textContent, '2 / 2');

    act(() => copy().click());
    assert.equal(writes.at(-1), 'https://local.test/C.png');
    act(() => key('ArrowLeft'));
    assert.equal(photo(), 'B');
    await act(async () => finishWrite());
    assert.equal(
      copy().getAttribute('aria-label'),
      idleLabel,
      'stale completion cannot mark another photo copied',
    );

    act(() => copy().click());
    await act(async () => finishWrite());
    assert.equal(copy().getAttribute('aria-label'), i18n('message.copied', 'Copied'));
    act(() => key('ArrowRight'));
    act(() => key('ArrowLeft'));
    assert.equal(
      copy().getAttribute('aria-label'),
      idleLabel,
      'revisiting a photo must not revive cleared feedback',
    );
  } finally {
    act(() => root.unmount());
    assert.equal(shell.hasAttribute('inert'), false);
    assert.equal(document.activeElement, opener);
    if (originalClipboard)
      Object.defineProperty(globalThis.navigator, 'clipboard', originalClipboard);
    else delete globalThis.navigator.clipboard;
    for (const name of globals) {
      if (previous[name] === undefined) delete globalThis[name];
      else globalThis[name] = previous[name];
    }
    dom.window.close();
  }
});

test('all image cards consume the wrapped media response, deduplicating and validating source links', async () => {
  const { remoteImagesOf } = await import('../src/react/intelligent-ui/openui/remoteImages.ts');
  const valid = {
    url: '/api/v2/intelligent-ui/image?url=photo',
    title: 'Archive photo',
    sourceUrl: 'https://example.test/photo',
    license: 'Public domain',
  };
  assert.equal(remoteImagesOf([valid]).length, 0);
  const parsed = remoteImagesOf({
    images: [
      valid,
      valid,
      null,
      { ...valid, url: 'https://outside.test/photo.png' },
      {
        ...valid,
        url: '/api/v2/intelligent-ui/image?url=unsafe',
        sourceUrl: 'javascript:alert(1)',
      },
    ],
  });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].sourceUrl, valid.sourceUrl);
  assert.equal(parsed[0].license, valid.license);
});

test('media frames distinguish pixel load from search completion and retain source attribution', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://local.test/' });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    Element: dom.window.Element,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async () => ({
      ok: true,
      json: async () => ({
        images: [
          {
            url: '/api/v2/intelligent-ui/image?url=queried',
            title: 'Queried photo',
            sourceUrl: 'https://example.test/queried',
          },
        ],
      }),
    }),
  };
  const previous = Object.fromEntries(Object.keys(globals).map((key) => [key, globalThis[key]]));
  Object.assign(globalThis, globals);
  const root = createRoot(document.getElementById('root'));
  try {
    const { InlineWebImages } = await import('../src/react/tool-run/InlineWebImages.tsx');
    const photo = (number) => ({
      url: 'https://example.test/image-' + number + '.png',
      sourceUrl: 'https://example.test/source-' + number,
      title: 'Photo ' + number,
    });
    const renderGallery = (results) =>
      root.render(React.createElement(InlineWebImages, { results, answerText: '' }));
    await act(() => renderGallery([photo(1), photo(2)]));
    const gallery = document.querySelector('.inline-web-images');
    const first = gallery.querySelector('.inline-web-image-open');
    const pixels = first.querySelector('img');
    assert.equal(first.disabled, true);
    assert.equal(pixels.dataset.imageLoad, 'pending');
    await act(() => pixels.dispatchEvent(new window.Event('load')));
    assert.equal(first.disabled, false);
    assert.equal(pixels.dataset.imageLoad, 'loaded');
    await act(() => renderGallery([photo(1), photo(2), photo(3)]));
    assert.equal(document.querySelector('.inline-web-images'), gallery);
    assert.equal(
      first.querySelector('img'),
      pixels,
      'appended results do not reload earlier pixels',
    );
    const second = gallery.querySelectorAll('.inline-web-image-open')[1];
    const tile = second.parentElement;
    const source = tile.querySelector('a');
    await act(() => second.querySelector('img').dispatchEvent(new window.Event('error')));
    assert.equal(tile.querySelector('.inline-web-image-missing') !== null, true);
    assert.equal(tile.querySelector('a'), source, 'failed tile keeps its source');
    assert.equal(gallery.children.length, 3);

    const { UiImage } = await import('../src/react/intelligent-ui/UiImage.tsx');
    const context = { state: {}, tools: [], children: new Map(), readOnly: false };
    const renderImage = (node) =>
      root.render(
        React.createElement(UiImage, { context, node: { id: 'image', type: 'image', ...node } }),
      );
    await act(() => renderImage({ query: 'unique image regression', aspectRatio: 2 }));
    const frame = document.querySelector('.intui-image-container');
    assert.equal(frame.style.aspectRatio, '2 / 1');
    assert.ok(frame.querySelector('.intui-image-loading'));
    await act(() => new Promise((resolve) => setTimeout(resolve, 420)));
    const queried = frame.querySelector('img');
    assert.equal(queried.getAttribute('src'), '/api/v2/intelligent-ui/image?url=queried');
    assert.equal(queried.dataset.imageLoad, 'pending');
    assert.equal(frame.querySelector('button').disabled, true);
    await act(() => queried.dispatchEvent(new window.Event('load')));
    assert.equal(frame.querySelector('button').disabled, false);
    assert.equal(
      document.querySelector('.intui-image-source-link').href,
      'https://example.test/queried',
    );
    await act(() =>
      renderImage({ src: '/api/v2/intelligent-ui/image?url=replacement', aspectRatio: 2 }),
    );
    const replacement = frame.querySelector('img');
    assert.notEqual(replacement, queried);
    assert.equal(replacement.dataset.imageLoad, 'pending');
    assert.equal(frame.querySelector('button').disabled, true);
    await act(() => queried.dispatchEvent(new window.Event('load')));
    assert.equal(
      replacement.dataset.imageLoad,
      'pending',
      'an old load cannot unlock a new source',
    );
    await act(() => replacement.dispatchEvent(new window.Event('error')));
    assert.ok(frame.querySelector('.intui-image-error'));
    await act(() => frame.querySelector('.intui-image-error button').click());
    assert.equal(frame.querySelector('img').dataset.imageLoad, 'pending');
    assert.equal(document.querySelector('.intui-image-container'), frame);
  } finally {
    await act(() => root.unmount());
    dom.window.close();
    Object.assign(globalThis, previous);
  }
});
