import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM(
  '<!doctype html><html><body><div class="msg-body"><pre><code>&lt;main&gt;hello&lt;/main&gt;</code></pre></div></body></html>',
);
globalThis.document = dom.window.document;
globalThis.window = dom.window;

const { wireCodeBlockHeaders } = await import('../src/render/postRender.ts');

test('code block headers infer markup and remain idempotent', () => {
  const body = document.querySelector('.msg-body');
  wireCodeBlockHeaders(body);

  const pre = body.querySelector('pre');
  const header = body.querySelector('.code-block-header');
  assert.equal(header.nextElementSibling, pre);
  assert.equal(header.querySelector('.code-block-header-lang').textContent, 'HTML');
  assert.ok(header.querySelector('[data-code-block-actions-root]'));
  assert.equal(
    header.querySelector('button'),
    null,
    'interactive controls are mounted by the React action island',
  );

  wireCodeBlockHeaders(body);
  assert.equal(body.querySelectorAll('.code-block-header').length, 1);
});

test('code block headers use product language spellings', () => {
  const body = document.createElement('div');
  body.className = 'msg-body';
  body.innerHTML =
    '<pre><code class="language-js">const x = 1;</code></pre>' +
    '<pre><code class="language-python">print(1)</code></pre>';
  wireCodeBlockHeaders(body);
  const labels = [...body.querySelectorAll('.code-block-header-lang')].map((el) => el.textContent);
  assert.deepEqual(labels, ['JavaScript', 'Python']);
});

test('tool and visualization artifacts do not receive code headers', () => {
  const body = document.createElement('div');
  body.className = 'msg-body';
  body.innerHTML =
    '<div class="exec-artifact"><pre><code>const x = 1;</code></pre></div>' +
    '<div class="viz"><pre><code>const y = 2;</code></pre></div>';
  wireCodeBlockHeaders(body);
  assert.equal(body.querySelectorAll('.code-block-header').length, 0);
  assert.equal(body.querySelectorAll('pre[tabindex]').length, 0);
});

test('completed code is a keyboard-scrollable named region, including promoted tails', () => {
  const body = document.createElement('div');
  body.className = 'tool-run-prose is-live is-tail';
  body.innerHTML = '<pre><code class="language-python">print(1)</code></pre>';
  wireCodeBlockHeaders(body);
  const pre = body.querySelector('pre');
  assert.equal(pre.hasAttribute('tabindex'), false);
  assert.equal(pre.hasAttribute('role'), false);

  body.classList.replace('is-live', 'is-settled');
  wireCodeBlockHeaders(body);
  assert.equal(pre.tabIndex, 0);
  assert.equal(pre.getAttribute('role'), 'region');
  assert.equal(pre.getAttribute('aria-label'), 'Python');
  assert.equal(body.querySelector('pre'), pre);
  assert.equal(body.querySelectorAll('.code-block-header').length, 1);
});
