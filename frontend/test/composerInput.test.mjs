import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { syncComposerMultiline } from '../src/react/composer-input/composerShapeGeometry.ts';

import {
  clearComposer,
  focusComposer,
  getComposerHandle,
  getComposerExtensionToken,
  getComposerMarkdown,
  getComposerSelection,
  activateComposerSurface,
  insertComposerText,
  registerComposer,
  resetComposerControllerState,
  readComposerSurface,
  setComposerMarkdown,
  setComposerExtensionToken,
} from '../src/composer/controller.ts';
import { tiptapJSONToMarkdown } from '../src/react/composer-input/markdown.ts';

test('rich composer serializes supported formatting to markdown', () => {
  const markdown = tiptapJSONToMarkdown({
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Plan' }],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Read ', marks: [] },
          { type: 'text', text: 'carefully', marks: [{ type: 'bold' }] },
          { type: 'text', text: ' and continue.' },
        ],
      },
      {
        type: 'taskList',
        content: [
          {
            type: 'taskItem',
            attrs: { checked: true },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Verified' }] }],
          },
        ],
      },
      {
        type: 'codeBlock',
        attrs: { language: 'js' },
        content: [{ type: 'text', text: 'console.log("ok")' }],
      },
    ],
  });

  assert.match(markdown, /^## Plan/);
  assert.match(markdown, /Read \*\*carefully\*\*/);
  assert.match(markdown, /- \[x\] Verified/);
  assert.match(markdown, /```js\nconsole\.log\("ok"\)\n```/);
});

test('selected workflow tokens stay visual and never enter the markdown payload', () => {
  const markdown = tiptapJSONToMarkdown({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'extensionToken',
            attrs: { key: 'research', title: 'Find sources', icon: '<svg />' },
          },
          { type: 'text', text: 'Compare the evidence.' },
        ],
      },
    ],
  });

  assert.equal(markdown, 'Compare the evidence\\.');
});

/* One mounted editor serves both UI surfaces while typed lifecycle state
   keeps their draft and token values independent. */
test('composer controller serves one live handle with per-surface drafts and tokens', () => {
  resetComposerControllerState();
  let value = '';
  let token = null;
  let focused = false;
  const dispose = registerComposer('topic', {
    getMarkdown: () => value,
    setMarkdown: (next) => {
      value = next;
    },
    insertText: (next) => {
      value += next;
    },
    clear: () => {
      value = '';
    },
    setExtensionToken: (next) => {
      token = next;
    },
    getExtensionToken: () => token,
    focus: () => {
      focused = true;
    },
    getSelection: () => ({ from: 2, to: 4 }),
    isVisible: () => true,
  });
  assert.equal(getComposerHandle('topic'), getComposerHandle('chat'));

  setComposerMarkdown('topic', 'hello');
  insertComposerText('topic', ' world');
  const topicToken = { key: 'topic', title: 'Topic', icon: 'topic-icon' };
  setComposerExtensionToken('topic', topicToken);
  focusComposer('topic');
  assert.equal(getComposerMarkdown('topic'), 'hello world');
  assert.equal(focused, true);
  assert.deepEqual(getComposerSelection('topic'), { from: 2, to: 4 });

  /* Inactive-surface writes park in the stash; the live draft is untouched. */
  setComposerMarkdown('chat', 'cached reply');
  assert.equal(getComposerMarkdown('chat'), 'cached reply');
  assert.equal(getComposerMarkdown('topic'), 'hello world');

  activateComposerSurface('chat');
  assert.equal(readComposerSurface(), 'chat');
  assert.equal(getComposerMarkdown('chat'), 'cached reply');
  assert.equal(getComposerMarkdown('topic'), 'hello world');
  assert.equal(token, null);
  const chatToken = { key: 'chat', title: 'Chat', icon: 'chat-icon' };
  setComposerExtensionToken('chat', chatToken);

  activateComposerSurface('topic');
  assert.equal(getComposerMarkdown('topic'), 'hello world');
  assert.deepEqual(token, topicToken);
  assert.deepEqual(getComposerExtensionToken('chat'), chatToken);
  activateComposerSurface('chat');
  assert.equal(getComposerMarkdown('chat'), 'cached reply');
  assert.deepEqual(token, chatToken);

  clearComposer('chat');
  assert.equal(getComposerMarkdown('chat'), '');
  assert.equal(getComposerMarkdown('topic'), 'hello world');
  dispose();
  assert.equal(getComposerHandle('topic'), null);
  resetComposerControllerState();
});

test('replacement editors restore drafts while surface re-registration preserves live editor state', () => {
  resetComposerControllerState();
  setComposerMarkdown('topic', 'Saved before editor loaded');
  let value = '';
  let token = null;
  let restores = 0;
  const handle = () => ({
    getMarkdown: () => value,
    setMarkdown: (next) => {
      value = next;
      restores++;
    },
    insertText: (next) => {
      value += next;
    },
    clear: () => {
      value = '';
    },
    setExtensionToken: (next) => {
      token = next;
    },
    getExtensionToken: () => token,
    focus: () => {},
    getSelection: () => ({ from: 0, to: 0 }),
    isVisible: () => true,
  });
  const identity = {};
  const release = registerComposer('topic', handle(), identity);
  assert.equal(value, 'Saved before editor loaded');
  setComposerMarkdown('topic', 'Typed during recovery');
  const writes = restores;
  release();
  const releaseSameEditor = registerComposer('topic', handle(), identity);
  assert.equal(restores, writes, 'the same editor is not reinitialized by surface effects');
  releaseSameEditor();
  value = '';
  const releaseReplacement = registerComposer('topic', handle(), {});
  assert.equal(value, 'Typed during recovery');
  assert.equal(restores, writes + 1);
  releaseReplacement();
  resetComposerControllerState();
});

test('multiline composer changes the public shape only when the draft really changes shape', () => {
  const dom = new JSDOM(
    '<div class="composer-multiline"><div class="editor"><p>soft wrap</p></div></div>',
  );
  const wrap = dom.window.document.querySelector('.composer-multiline');
  const editor = wrap.querySelector('.editor');
  const original = globalThis.getComputedStyle;
  let reads = 0;
  let fitsInline = false;
  globalThis.getComputedStyle = () => ({
    lineHeight: '26px',
    paddingTop: '0px',
    paddingBottom: '0px',
  });
  Object.defineProperty(editor, 'scrollHeight', {
    get() {
      reads++;
      return wrap.hasAttribute('data-composer-probe') && !fitsInline ? 52 : 26;
    },
  });
  const observer = new dom.window.MutationObserver(() => {});
  observer.observe(wrap, { attributes: true, attributeFilter: ['class'] });
  try {
    syncComposerMultiline(editor, wrap, true);
    syncComposerMultiline(editor, wrap, true);
    assert.equal(reads, 2);
    assert.equal(wrap.classList.contains('composer-multiline'), true);
    assert.equal(wrap.hasAttribute('data-composer-probe'), false);
    assert.equal(
      observer.takeRecords().length,
      0,
      'no transient class mutations for soft wrapping',
    );
    fitsInline = true;
    syncComposerMultiline(editor, wrap, true);
    assert.equal(wrap.classList.contains('composer-multiline'), false);
    assert.equal(observer.takeRecords().length, 1);

    // A hard line break is definitive, so updates need no geometry probe.
    editor.appendChild(dom.window.document.createElement('p')).textContent = 'next line';
    syncComposerMultiline(editor, wrap, true);
    syncComposerMultiline(editor, wrap, true);
    assert.equal(reads, 3);
    assert.equal(wrap.classList.contains('composer-multiline'), true);
    assert.equal(observer.takeRecords().length, 1);

    // On a phone the editor already has the full first row: no desktop probe.
    editor.lastElementChild.remove();
    syncComposerMultiline(editor, wrap, false);
    assert.equal(reads, 4);
    assert.equal(wrap.classList.contains('composer-multiline'), false);
    assert.equal(wrap.hasAttribute('data-composer-probe'), false);
  } finally {
    observer.disconnect();
    if (original) globalThis.getComputedStyle = original;
    else delete globalThis.getComputedStyle;
    dom.window.close();
  }
});
