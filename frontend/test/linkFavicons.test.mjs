import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createLinkFavicon, decorateExternalLinks } from '../src/ui/linkFavicons.ts';

test('external answer links use the same-origin favicon proxy and reserve a monogram', () => {
  const dom = new JSDOM(
    '<div class="msg-body"><p><a href="https://www.anthropic.com/research">Anthropic</a></p></div>',
    {
      url: 'https://socrates.test/',
    },
  );
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;

  decorateExternalLinks(dom.window.document);
  const link = dom.window.document.querySelector('a');
  const favicon = link.firstElementChild;
  assert.equal(favicon.classList.contains('site-link-favicon'), true);
  assert.equal(
    favicon.querySelector('img').getAttribute('src'),
    '/api/v2/favicons?url=https%3A%2F%2Fwww.anthropic.com',
  );
  assert.equal(favicon.dataset.glyph, 'A');
  assert.equal(link.classList.contains('has-site-favicon'), true);

  decorateExternalLinks(dom.window.document);
  assert.equal(link.querySelectorAll('.site-link-favicon').length, 1);
});

test('favicon creation rejects non-http links', () => {
  const dom = new JSDOM('', { url: 'https://socrates.test/' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  assert.equal(createLinkFavicon('javascript:alert(1)'), null);
});

test('favicon failure retains the local monogram without another network request', () => {
  const dom = new JSDOM('', { url: 'https://socrates.test/' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;

  const favicon = createLinkFavicon('https://www.anthropic.com/research');
  const image = favicon.querySelector('img');
  assert.equal(favicon.dataset.glyph, 'A');
  assert.equal(favicon.classList.contains('is-loaded'), false);
  image.dispatchEvent(new dom.window.Event('error'));
  assert.equal(favicon.querySelector('img'), null);
  assert.equal(favicon.dataset.glyph, 'A');

  const other = createLinkFavicon('https://example.org/a');
  assert.equal(other.dataset.glyph, 'E');
  other.querySelector('img').dispatchEvent(new dom.window.Event('load'));
  assert.equal(other.classList.contains('is-loaded'), true);
});
