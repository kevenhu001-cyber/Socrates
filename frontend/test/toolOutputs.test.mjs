/**
 * Unit tests for the ToolOutput protocol in react/tool-run/toolRunModel.ts.
 *
 * The protocol is the read boundary between the tool runtime's legacy fields
 * (`visualization`, `artifacts`, `output`, `stderr`) and every renderer: old
 * calls get the same list synthesized from those fields, new calls carry
 * `outputs[]` directly. These tests pin identity, order, validation and the
 * compat adapter so live, history and share cannot disagree about what a call
 * produced.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { attachmentOutputsOf, toolOutputsOf } from '../src/react/tool-run/toolRunModel.ts';

const VIZ = {
  version: 1,
  template: 'function',
  title: 'y = x²',
  accessibilitySummary: 'A parabola.',
  payload: { functions: [{ expression: 'x^2' }] },
};

test('legacy calls synthesize the protocol in a fixed order with stable ids', () => {
  const outputs = toolOutputsOf({
    id: 'call-1',
    name: 'code_interpreter',
    input: { code: 'print(1)' },
    visualization: VIZ,
    artifacts: [{ id: 'file-1', mimeType: 'image/png', name: 'plot.png' }, { id: 'file-2' }],
    output: '1',
    stderr: 'warning',
  });
  assert.deepEqual(
    outputs.map((output) => [output.kind, output.id]),
    [
      ['artifact', 'call-1:artifact:file-1'],
      ['artifact', 'call-1:artifact:file-2'],
      ['text', 'call-1:text:result'],
      ['text', 'call-1:text:stderr'],
    ],
  );
  assert.deepEqual(
    { mimeType: outputs[0].mimeType, name: outputs[0].name },
    { mimeType: 'image/png', name: 'plot.png' },
  );
  assert.deepEqual(outputs[2].stream, 'result');
  assert.deepEqual(outputs[2].text, '1');
  assert.deepEqual(outputs[3].stream, 'stderr');
});

test('legacy artifacts dedupe by fileId and drop malformed entries', () => {
  const outputs = toolOutputsOf({
    id: 'call-2',
    name: 'code_interpreter',
    artifacts: [
      { id: 'dup', mimeType: 'text/csv' },
      { id: 'dup', name: 'again.csv' },
      { id: '' },
      null,
      {},
    ],
    output: 'ok',
  });
  assert.deepEqual(
    outputs.filter((output) => output.kind === 'artifact').map((output) => output.id),
    ['call-2:artifact:dup'],
  );
});

test('a non-v1 spec is never handed to a renderer', () => {
  assert.deepEqual(toolOutputsOf({ id: 'x', name: 'Read', visualization: { version: 2 } }), []);
});

test('a rejected visualization does not mount the unvalidated input as an output', () => {
  assert.deepEqual(
    toolOutputsOf({
      id: 'bad-viz',
      name: 'render_intelligent_ui',
      input: VIZ,
      status: 'failed',
      isError: true,
    }),
    [],
  );
});

test('persisted outputs win over legacy fields and are validated entry by entry', () => {
  const outputs = toolOutputsOf({
    id: 'call-4',
    name: 'code_interpreter',
    visualization: VIZ,
    artifacts: [{ id: 'legacy-file' }],
    output: 'legacy text',
    outputs: [
      { kind: 'visualization', spec: VIZ },
      { kind: 'visualization', spec: VIZ },
      { kind: 'artifact', fileId: 'file-9', mimeType: 'image/png' },
      { kind: 'artifact', fileId: '' },
      { kind: 'text', stream: 'stdout', text: 'chunk' },
      { kind: 'text', stream: 'nope', text: 'fallback' },
      { kind: 'mystery' },
      null,
    ],
  });
  assert.deepEqual(
    outputs.map((output) => output.id),
    [
      'call-4:visualization:0',
      'call-4:artifact:file-9',
      'call-4:text:stdout',
      'call-4:text:result',
    ],
  );
  // The legacy visualization/artifact/text on the same call must not also
  // appear: the writer's normalized list is authoritative.
  assert.equal(
    outputs.some((output) => output.kind === 'artifact' && output.fileId === 'legacy-file'),
    false,
  );
  assert.equal(
    outputs.some((output) => output.kind === 'text' && output.text === 'legacy text'),
    false,
  );
  // Empty text and unknown streams collapse to result; empty text is dropped.
  assert.equal(outputs[3].stream, 'result');
  assert.equal(outputs[3].text, 'fallback');
});

test('attachment outputs keep charts and files but leave text in the row', () => {
  const outputs = attachmentOutputsOf({
    id: 'call-5',
    name: 'code_interpreter',
    visualization: VIZ,
    artifacts: [{ id: 'file-5' }],
    output: '3 rows',
  });
  assert.deepEqual(
    outputs.map((output) => output.kind),
    ['artifact'],
  );
  assert.deepEqual(attachmentOutputsOf(null), []);
  assert.deepEqual(toolOutputsOf(undefined), []);
});

test('image artifacts stay out of automatic attachments for both output protocols', () => {
  const legacy = attachmentOutputsOf({
    id: 'call-6',
    name: 'code_interpreter',
    visualization: VIZ,
    artifacts: [
      { id: 'png', mimeType: 'image/png' },
      { id: 'svg', mimeType: 'image/svg+xml' },
      { id: 'csv', mimeType: 'text/csv' },
    ],
  });
  const normalized = attachmentOutputsOf({
    id: 'call-7',
    name: 'code_interpreter',
    outputs: [
      { kind: 'artifact', fileId: 'jpeg', mimeType: 'image/jpeg' },
      { kind: 'artifact', fileId: 'pdf', mimeType: 'application/pdf' },
    ],
  });

  assert.deepEqual(
    legacy.map((output) => (output.kind === 'artifact' ? output.fileId : output.kind)),
    ['csv'],
  );
  assert.deepEqual(
    normalized.map((output) => (output.kind === 'artifact' ? output.fileId : output.kind)),
    ['pdf'],
  );
});

test('disposing a visualization output cannot clear a sibling output host', async () => {
  const { JSDOM } = await import('jsdom');
  const { act, createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { VisualizationOutput } = await import('../src/react/tool-output/VisualizationOutput.tsx');
  const { setLegacyActions, resetBridgeCache } = await import('../src/react/legacy/gateway.ts');
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
  const previous = [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT];
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const mounted = [];
  setLegacyActions({
    postRender: {
      mountVisualization(_spec, host, options) {
        const card = document.createElement('div');
        card.id = options.toolCallId;
        host.append(card);
        mounted.push(card);
        return Promise.resolve(card);
      },
      disposeVisualization(card) {
        card.remove();
      },
      disposeVisualizations(host) {
        host.replaceChildren();
      },
    },
  });
  const root = createRoot(document.getElementById('root'));
  const render = (ids) =>
    act(() =>
      root.render(
        ids.map((id) =>
          createElement(VisualizationOutput, {
            key: id,
            output: { id, toolCallId: id, kind: 'visualization', spec: VIZ },
          }),
        ),
      ),
    );
  try {
    await render(['first', 'second']);
    assert.equal(mounted.length, 2);
    const second = document.getElementById('second');
    assert.notEqual(mounted[0].parentElement, second.parentElement);
    await render(['second']);
    assert.equal(document.getElementById('first'), null);
    assert.equal(document.getElementById('second'), second);
    assert.equal(mounted.length, 2);
  } finally {
    await act(() => root.unmount());
    resetBridgeCache();
    dom.window.close();
    [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT] = previous;
  }
});
