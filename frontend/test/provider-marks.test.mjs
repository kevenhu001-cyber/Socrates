import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { PROVIDER_PRESETS } from '../../packages/contracts/src/providerPresets.js';

const namespace = 'http://www.w3.org/2000/svg';
const allowed = {
  svg: ['viewBox', 'fill', 'fill-rule', 'xmlns'],
  path: ['d', 'fill', 'fill-rule', 'clip-rule', 'transform'],
  title: [],
  defs: [],
  linearGradient: ['id', 'gradientUnits', 'x1', 'x2', 'y1', 'y2'],
  stop: ['offset', 'stop-color', 'stop-opacity'],
};

test('every provider preset ships self-contained light and dark vector marks', async () => {
  const dom = new JSDOM('');
  const parser = new dom.window.DOMParser();
  try {
    for (const id of new Set(PROVIDER_PRESETS.map(({ id }) => id.replace(/-intl$/, '')))) {
      for (const suffix of ['', '-dark']) {
        const file = `${id}${suffix}.svg`;
        const source = await readFile(
          new URL(`../public/provider-marks/${file}`, import.meta.url),
          'utf8',
        );
        assert.doesNotMatch(source, /<!DOCTYPE|<\?|\bcdata\b/i, file);
        const doc = parser.parseFromString(source, 'image/svg+xml');
        const root = doc.documentElement;
        assert.equal(root.localName, 'svg', file);
        const viewBox = (root.getAttribute('viewBox') ?? '').trim().split(/\s+/).map(Number);
        assert.equal(viewBox.length, 4, file);
        assert.ok(viewBox.every(Number.isFinite) && viewBox[2] > 0 && viewBox[3] > 0, file);
        assert.ok(
          [...doc.querySelectorAll('path')].some((path) => path.getAttribute('d')?.trim()),
          file,
        );

        const gradientIds = new Set(
          [...doc.querySelectorAll('linearGradient[id]')].map((node) => node.id),
        );
        for (const node of doc.querySelectorAll('*')) {
          assert.equal(node.namespaceURI, namespace, file);
          assert.ok(Object.hasOwn(allowed, node.localName), `${file}: ${node.localName}`);
          for (const { name, value } of node.attributes) {
            assert.ok(allowed[node.localName].includes(name), `${file}: ${name}`);
            if (name !== 'xmlns') {
              assert.doesNotMatch(value, /(?:data:|https?:|javascript:|base64|@import)/i, file);
            }
            if (/url\s*\(/i.test(value)) {
              const fragment = /^url\(#([\w-]+)\)$/.exec(value)?.[1];
              assert.ok(fragment && gradientIds.has(fragment), `${file}: ${value}`);
            }
          }
        }
      }
    }
  } finally {
    dom.window.close();
  }
});

test('model identity is selected from the actual model name, independent of API provider', async () => {
  const { resolveModelFamily } = await import('../src/react/providers/modelFamily.ts');
  const fixtures = [
    ['openrouter/deepseek/deepseek-v4', 'OpenRouter', 'deepseek'],
    ['anthropic/claude-sonnet', 'Custom alias', 'claude'],
    ['openai/gpt-6.2-sol', 'Socrates', 'openai'],
    ['google/gemma-3', 'Gemini gateway', 'gemma'],
    ['google/gemini-3-pro', '', 'gemini'],
    ['z-ai/glm-5.3', '', 'zai'],
    ['moonshotai/kimi-k3', '', 'kimi'],
    ['qwen/qwen3', '', 'qwen'],
    ['x-ai/grok-4', '', 'xai'],
    ['meta-llama/llama-4', '', 'meta'],
    ['mistralai/devstral', '', 'mistral'],
    ['unknown/model-123', 'Claude custom', 'claude'],
    ['unknown/model-123', 'Custom model', null],
  ];
  for (const [model, label, expected] of fixtures) {
    assert.equal(resolveModelFamily(model, label), expected, model);
    if (expected)
      for (const suffix of ['', '-dark']) {
        const raw = await readFile(
          new URL(`../public/provider-marks/${expected}${suffix}.svg`, import.meta.url),
          'utf8',
        );
        assert.match(raw, /<svg\b/);
      }
  }
});
