import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { updateProseDom } from '../src/render/proseDom.ts';

test('appending and completing a table preserves its DOM, focus, scroll and unchanged cells', () => {
  const dom = new JSDOM('<div id="host"></div>');
  const host = dom.window.document.getElementById('host');
  const markup = (rows) =>
    `<p>Data</p><div class="ds-table-wrap" tabindex="0"><table class="ds-table"><thead><tr><th>A</th><th>B</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  updateProseDom(host, markup('<tr><td>1</td><td>first</td></tr>'));
  const wrap = host.querySelector('.ds-table-wrap');
  const table = wrap.firstChild;
  const cell = table.querySelector('td');
  wrap.focus();
  wrap.scrollLeft = 70;
  updateProseDom(host, markup('<tr><td>1</td><td>first</td></tr><tr><td>2</td><td>par</td></tr>'));
  updateProseDom(
    host,
    markup('<tr><td>1</td><td>first</td></tr><tr><td>2</td><td>partial completed</td></tr>') +
      '<p>Done</p>',
  );
  assert.equal(host.querySelector('table'), table);
  assert.equal(table.querySelector('td'), cell);
  assert.equal(dom.window.document.activeElement, wrap);
  assert.equal(wrap.scrollLeft, 70);
  assert.equal(table.querySelector('tr:last-child td:last-child').textContent, 'partial completed');
  updateProseDom(host, '<p>Replaced answer</p>');
  assert.equal(host.textContent, 'Replaced answer');
  dom.window.close();
});

test('a growing paragraph keeps its element, text node and selection', () => {
  const dom = new JSDOM('<div id="host"></div>');
  const host = dom.window.document.getElementById('host');
  updateProseDom(host, '<p>First paragraph.</p>');
  const paragraph = host.querySelector('p');
  const text = paragraph.firstChild;
  const selection = dom.window.getSelection();
  const range = dom.window.document.createRange();
  range.selectNodeContents(paragraph);
  selection.removeAllRanges();
  selection.addRange(range);

  updateProseDom(host, '<p>First paragraph. More text.</p>');
  assert.equal(host.querySelector('p'), paragraph);
  assert.equal(paragraph.firstChild, text);
  assert.equal(text.nodeValue, 'First paragraph. More text.');
  assert.equal(selection.toString(), 'First paragraph. More text.');
  dom.window.close();
});

test('opening and closing inline markup replaces only the changed child', () => {
  const dom = new JSDOM('<div id="host"></div>');
  const host = dom.window.document.getElementById('host');
  updateProseDom(host, '<p>Hello world</p>');
  const paragraph = host.querySelector('p');
  const text = paragraph.firstChild;

  updateProseDom(host, '<p>Hello <strong>world</strong></p>');
  assert.equal(host.querySelector('p'), paragraph);
  assert.equal(paragraph.firstChild, text);
  assert.equal(text.nodeValue, 'Hello ');
  assert.equal(paragraph.querySelector('strong').textContent, 'world');

  updateProseDom(host, '<p>Hello world!</p>');
  assert.equal(host.querySelector('p'), paragraph);
  assert.equal(paragraph.firstChild, text);
  assert.equal(text.nodeValue, 'Hello world!');
  assert.equal(paragraph.querySelector('strong'), null);
  dom.window.close();
});

test('a changed block structure still rebuilds the changed block', () => {
  const dom = new JSDOM('<div id="host"></div>');
  const host = dom.window.document.getElementById('host');
  updateProseDom(host, '<p>Before</p><p>Keep</p>');
  const kept = host.querySelectorAll('p')[1];
  updateProseDom(host, '<ul><li>After</li></ul><p>Keep</p>');
  assert.equal(host.textContent, 'AfterKeep');
  assert.equal(host.querySelectorAll('p').length, 1);
  assert.equal(host.querySelector('p'), kept);
  dom.window.close();
});

test('growing code preserves its mounted header and unchanged highlighting', async () => {
  const dom = new JSDOM('<div class="tool-run-prose is-live is-tail" id="host"></div>');
  const previous = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const { wireCodeBlockHeaders } = await import('../src/render/postRender.ts');
    const host = document.getElementById('host');
    const markup = (source) => '<pre><code class="language-js">' + source + '</code></pre>';
    updateProseDom(host, markup('const x'));
    wireCodeBlockHeaders(host);
    const pre = host.querySelector('pre');
    const wrapper = pre.parentElement;
    const actions = wrapper.querySelector('[data-code-block-actions-root]');
    const button = document.createElement('button');
    actions.append(button);
    button.focus();
    updateProseDom(host, markup('const x = 1') + '<p>After</p>');
    wireCodeBlockHeaders(host);
    assert.equal(host.querySelector('pre'), pre);
    assert.equal(pre.parentElement, wrapper);
    assert.equal(document.activeElement, button);
    assert.equal(host.querySelectorAll('.code-block-header').length, 1);
    const code = pre.querySelector('code');
    const highlighted = document.createElement('span');
    highlighted.className = 'hljs-keyword';
    highlighted.textContent = 'const';
    code.replaceChildren(highlighted, ' x = 1');
    code.dataset.hljsDone = '1';
    updateProseDom(host, markup('const x = 1') + '<p>After, more</p>');
    assert.equal(code.firstChild, highlighted);
    assert.equal(code.dataset.hljsDone, '1');
    updateProseDom(host, markup('const x = 2'));
    assert.equal(host.querySelector('pre'), pre);
    assert.equal(code.textContent, 'const x = 2');
    assert.equal(code.dataset.hljsDone, undefined);
    assert.equal(actions.firstChild, button);
  } finally {
    globalThis.document = previous;
    dom.window.close();
  }
});

test('unchanged visualization placeholders retain the actual mounted widget', () => {
  const dom = new JSDOM('<div id="host"></div>');
  const host = dom.window.document.getElementById('host');
  const placeholder = (id, body) =>
    '<div class="viz" id="' +
    id +
    '" data-viz-state="loading"><div class="viz-body">' +
    body +
    '</div></div>';
  const first = placeholder('viz-one', 'loading');
  updateProseDom(host, '<p>Intro</p>' + first);
  const card = host.querySelector('.viz');
  card.dataset.vizState = 'ready';
  const iframe = dom.window.document.createElement('iframe');
  card.querySelector('.viz-body').replaceChildren(iframe);
  updateProseDom(host, '<p>Intro extended</p>' + first + '<p>After</p>');
  assert.equal(host.querySelector('.viz'), card);
  assert.equal(card.querySelector('iframe'), iframe);
  assert.equal(card.dataset.vizState, 'ready');
  updateProseDom(host, '<p>Intro extended</p><div>Inserted</div>' + first + '<p>After</p>');
  assert.equal(host.querySelector('.viz'), card);
  assert.equal(card.querySelector('iframe'), iframe);
  updateProseDom(host, placeholder('viz-one', 'new spec'));
  assert.notEqual(host.querySelector('.viz'), card);
  assert.equal(host.querySelector('.viz').textContent, 'new spec');
  updateProseDom(host, placeholder('viz-two', 'second spec'));
  assert.equal(host.querySelector('.viz').id, 'viz-two');
  updateProseDom(host, '<div>Done</div>');
  assert.equal(host.querySelector('.viz'), null);
  dom.window.close();
});
