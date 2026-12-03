import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

/* promptTemplates keeps a localStorage cache and reconciles it with
   /api/prompts in the background. Give it a browser-shaped global and a
   scripted fetch so the cache, merge and write-through paths are all
   exercised without a network. */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.localStorage = dom.window.localStorage;
globalThis.CustomEvent = dom.window.CustomEvent;

const requests = [];
let responses = [];
globalThis.fetch = async (url, options = {}) => {
  requests.push({ url: String(url), options });
  const body = responses.length ? responses.shift() : {};
  const text = JSON.stringify(body);
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    text: async () => text,
    json: async () => body,
  };
};

const mod = await import('../src/chat/promptTemplates.ts');
const KEY = mod.PROMPT_TEMPLATES_KEY;

/* Settle the throttled background sync once so later loadPromptTemplates()
   calls stay synchronous and cannot race a scripted response. */
await mod.syncPromptTemplates(true);
requests.length = 0;

test('builtins load and local customs merge, with a custom shortcut winning', () => {
  dom.window.localStorage.clear();
  const builtins = mod.loadPromptTemplates();
  assert.ok(
    builtins.some((template) => template.shortcut === '/summarize' && template.isBuiltin === true),
    'built-in templates remain available',
  );

  dom.window.localStorage.setItem(
    KEY,
    JSON.stringify([{ id: 'tpl-1', title: 'Zed', shortcut: '/zed', body: 'x' }]),
  );
  const merged = mod.loadPromptTemplates();
  assert.ok(merged.some((template) => template.shortcut === '/zed'));

  dom.window.localStorage.setItem(
    KEY,
    JSON.stringify([{ id: 'tpl-2', title: 'My summary', shortcut: '/summarize', body: 'custom' }]),
  );
  assert.equal(mod.findTemplateByShortcut('/summarize').title, 'My summary');
  assert.equal(mod.findTemplateByShortcut(null), null);
  assert.equal(mod.findTemplateByShortcut(''), null);
});

test('a corrupt cache falls back to builtins and save never persists builtins', () => {
  dom.window.localStorage.setItem(KEY, '{not json');
  assert.ok(mod.loadPromptTemplates().some((template) => template.shortcut === '/summarize'));

  mod.savePromptTemplates([
    { id: 'builtin', shortcut: '/b', title: 'B', isBuiltin: true },
    { id: 'custom', shortcut: '/c', title: 'C', body: 'keep me' },
  ]);
  const stored = JSON.parse(dom.window.localStorage.getItem(KEY));
  assert.deepEqual(
    stored.map((template) => template.id),
    ['custom'],
  );

  assert.doesNotThrow(() => mod.savePromptTemplates(null));
  assert.doesNotThrow(() => mod.savePromptTemplates(undefined));
});

test('upsert replaces an existing custom by id and delete removes only its target', () => {
  dom.window.localStorage.clear();
  mod.upsertCustomTemplate({ id: 'tpl-a', title: 'A', shortcut: '/a', body: '1' });
  mod.upsertCustomTemplate({ id: 'tpl-a', title: 'A2', shortcut: '/a', body: '2' });
  mod.upsertCustomTemplate({ id: 'tpl-b', title: 'B', shortcut: '/b', body: '3' });

  let customs = JSON.parse(dom.window.localStorage.getItem(KEY));
  assert.equal(customs.length, 2);
  assert.equal(customs.find((template) => template.id === 'tpl-a').title, 'A2');

  mod.deleteCustomTemplate('tpl-a');
  customs = JSON.parse(dom.window.localStorage.getItem(KEY));
  assert.deepEqual(
    customs.map((template) => template.id),
    ['tpl-b'],
  );
});

test('sync merges server rows, ignores rows without ids, and pushes local-only templates', async () => {
  dom.window.localStorage.clear();
  dom.window.localStorage.setItem(
    KEY,
    JSON.stringify([{ id: 'tpl-local', title: 'Local', shortcut: '/local', body: 'x' }]),
  );
  requests.length = 0;
  responses = [
    {
      templates: [
        {
          id: '11111111-1111-1111-1111-111111111111',
          title: 'Remote',
          shortcut: '/remote',
          body: 'r',
        },
        { title: 'no id row' },
      ],
    },
    { id: '22222222-2222-2222-2222-222222222222' },
  ];

  await mod.syncPromptTemplates(true);

  const stored = JSON.parse(dom.window.localStorage.getItem(KEY));
  assert.ok(
    stored.some(
      (template) => template.shortcut === '/remote' && template.id.startsWith('11111111'),
    ),
  );
  assert.ok(
    stored.some((template) => template.shortcut === '/local' && template.id.startsWith('22222222')),
    'a local-only template adopts the server uuid after POST',
  );
  assert.equal(stored.filter((template) => template.title === 'no id row').length, 0);

  const pulls = requests.filter((request) => request.url.includes('/prompts?scope=mine'));
  assert.equal(pulls.length, 1);
  const posts = requests.filter(
    (request) => request.url.endsWith('/prompts') && request.options.method === 'POST',
  );
  assert.equal(posts.length, 1);
  const body = JSON.parse(posts[0].options.body);
  assert.equal(body.shortcut, '/local');
  assert.equal(body.title, 'Local');
});

test('a failed pull keeps the local cache intact', async () => {
  dom.window.localStorage.clear();
  dom.window.localStorage.setItem(
    KEY,
    JSON.stringify([{ id: 'tpl-offline', title: 'Offline', shortcut: '/offline', body: 'x' }]),
  );
  requests.length = 0;
  globalThis.fetch = async () => {
    throw new Error('offline');
  };
  try {
    await mod.syncPromptTemplates(true);
  } finally {
    globalThis.fetch = async () => {
      const text = JSON.stringify({});
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () => text,
        json: async () => ({}),
      };
    };
  }
  const stored = JSON.parse(dom.window.localStorage.getItem(KEY));
  assert.ok(stored.some((template) => template.shortcut === '/offline'));
});
