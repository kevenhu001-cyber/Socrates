import test from 'node:test';
import assert from 'node:assert/strict';
import { createInlineUiFenceScanner } from '../src/services/intelligentUiFenceScanner.js';
import { createTurnEventController } from '../src/services/turnEvents.js';

function recorder() {
  const events = [];
  return {
    events,
    sink: {
      onOpen: (offset) => events.push(['open', offset]),
      onBody: (text) => events.push(['body', text]),
      onClose: () => events.push(['close']),
    },
  };
}

test('scanner reports open offset, exact body and close across chunk boundaries', () => {
  const jsx = '<panel title="A">\n<text>hi</text>\n</panel>';
  const text = 'Intro prose.\n```sui\n' + jsx + '\n```\nAfter.\n';
  for (const size of [1, 3, 7, 64]) {
    const { events, sink } = recorder();
    const scan = createInlineUiFenceScanner(sink);
    for (let i = 0; i < text.length; i += size) scan.push(text.slice(i, i + size));
    scan.flush();
    assert.equal(events.find((e) => e[0] === 'open')?.[1], text.indexOf('```sui'));
    assert.equal(
      events.filter((e) => e[0] === 'body').map((e) => e[1]).join(''),
      jsx + '\n',
    );
    assert.equal(events.filter((e) => e[0] === 'close').length, 1);
  }
});

test('scanner ignores fences inside plain code blocks', () => {
  const { events, sink } = recorder();
  const scan = createInlineUiFenceScanner(sink);
  scan.push('text\n```js\n```sui\nnot ui\n```\n```\ndone\n');
  scan.flush();
  assert.equal(events.filter((e) => e[0] === 'open').length, 0);
});

test('scanner auto-closes an unterminated fence at flush', () => {
  const { events, sink } = recorder();
  const scan = createInlineUiFenceScanner(sink);
  scan.push('text\n```sui\n<panel title="A">\n<tex');
  scan.flush();
  const body = events.filter((e) => e[0] === 'body').map((e) => e[1]).join('');
  assert.equal(body, '<panel title="A">\n<tex');
  assert.equal(events.filter((e) => e[0] === 'close').length, 1);
});

test('inline fence streams progressive ui.add events and commits validated nodes', () => {
  const events = [];
  const ctl = createTurnEventController((event) => events.push(event), 'turn-test');
  let surfaceId = null;
  let body = '';
  const scan = createInlineUiFenceScanner({
    onOpen: (offset) => {
      surfaceId = 'inline-test-1';
      body = '';
      ctl.inlineUiOpen(surfaceId, offset);
    },
    onBody: (text) => {
      body += text;
      ctl.inlineUiBody(surfaceId, body);
    },
    onClose: (explicit) => {
      ctl.inlineUiClose(surfaceId, explicit);
      surfaceId = null;
    },
  });
  const jsx =
    'const [q, setQ] = useState(10)\n<panel title="RLC">\n<slider bind={q} label="Q" min={1} max={20}/>\n<metric label="Q" value="{q}"/>\n</panel>';
  const text = 'Prose before.\n\n```sui\n' + jsx + '\n```\n\nProse after.';
  for (let i = 0; i < text.length; i += 5) scan.push(text.slice(i, i + 5));
  scan.flush();

  const types = events.map((event) => event.type);
  assert.equal(types[0], 'ui.begin');
  assert.ok(types.includes('ui.add'));
  assert.equal(types.at(-1), 'ui.commit');
  const begin = events.find((event) => event.type === 'ui.begin');
  assert.equal(begin.textOffset, text.indexOf('```sui'));
  assert.equal(begin.origin, 'inline');
  const commit = events.find((event) => event.type === 'ui.commit');
  assert.ok(commit.nodes.some((node) => node.type === 'slider'));
  assert.ok(commit.nodes.some((node) => node.type === 'panel'));
});

test('malformed inline programs abort and leave the fence as client fallback', () => {
  const events = [];
  const ctl = createTurnEventController((event) => events.push(event), 'turn-bad');
  ctl.inlineUiOpen('inline-bad', 0);
  ctl.inlineUiBody('inline-bad', 'this is not valid jsx [[[');
  ctl.inlineUiClose('inline-bad', true);
  assert.deepEqual(
    events.map((event) => event.type),
    ['ui.begin', 'ui.abort'],
  );
});

test('inline close falls back to validated preview nodes when the final program does not compile', () => {
  const events = [];
  const ctl = createTurnEventController((event) => events.push(event), 't-stop');
  ctl.inlineUiOpen('i-stop', 5);
  // Stream a valid slider inside a panel, but the panel never closes —
  // the shape of a fence cut off mid-layout when the user presses Stop.
  ctl.inlineUiBody(
    'i-stop',
    'const [q, setQ] = useState(10)\n<panel title="RLC">\n<slider bind={q} label="Q" min={1} max={20}/>\n',
  );
  const result = ctl.inlineUiClose('i-stop', false);
  const commit = events.find((event) => event.type === 'ui.commit');
  assert.ok(commit, 'usable preview controls must survive a truncated fence');
  assert.deepEqual(commit.nodes.map((node) => node.type), ['panel', 'slider']);
  assert.equal(events.some((event) => event.type === 'ui.abort'), false);
  assert.equal(result.nodes.length, 2);
});

test('explicitly closed malformed fence aborts even when preview nodes exist', () => {
  const events = [];
  const ctl = createTurnEventController((event) => events.push(event), 't-explicit-bad');
  ctl.inlineUiOpen('i-exp', 5);
  // A valid slider streams, then garbage — and the fence is explicitly closed,
  // so the model finished writing malformed JSX: the source must be shown.
  ctl.inlineUiBody(
    'i-exp',
    'const [q, setQ] = useState(10)\n<panel title="RLC">\n<slider bind={q} label="Q" min={1} max={20}/>\n[[[broken',
  );
  const result = ctl.inlineUiClose('i-exp', true);
  assert.equal(result, null);
  assert.ok(events.find((event) => event.type === 'ui.abort'));
  assert.equal(events.some((event) => event.type === 'ui.commit'), false);
});

test('inline close merges bounded photo resolution into the commit', async () => {
  const events = [];
  const ctl = createTurnEventController((event) => events.push(event), 't-photo');
  ctl.inlineUiOpen('i-photo', 0);
  ctl.inlineUiBody('i-photo', '<panel title="P">\n<image query="bagels"/>\n</panel>\n');
  const result = ctl.inlineUiClose('i-photo', true, async (nodes) => {
    for (const node of nodes) {
      if (node.photoQuery) {
        node.images = [
          { url: 'https://img.example/x.jpg', thumbnailUrl: 'https://img.example/t.jpg', title: 'x' },
        ];
        node.photoDone = true;
      }
    }
    return nodes;
  });
  assert.ok(result.pending, 'photo-bearing commits resolve asynchronously');
  const merged = await result.pending;
  const commit = events.find((event) => event.type === 'ui.commit');
  assert.ok(commit, 'commit publishes after the merge');
  const gallery = commit.nodes.find((node) => node.photoQuery);
  assert.equal(gallery.images.length, merged.find((node) => node.photoQuery).images.length);
});

test('inline close without photos commits synchronously', () => {
  const events = [];
  const ctl = createTurnEventController((event) => events.push(event), 't-sync');
  ctl.inlineUiOpen('i-sync', 0);
  ctl.inlineUiBody('i-sync', '<panel title="P">\n<text>hi</text>\n</panel>\n');
  const result = ctl.inlineUiClose('i-sync', true);
  assert.equal(result.pending, undefined);
  assert.ok(events.find((event) => event.type === 'ui.commit'));
});

test('follow_up button actions validate and compile from JSX', async () => {
  const { compileUiSource } = await import('../src/services/intelligentUiJsx.ts');
  const { validateIntelligentUi } = await import('../src/services/intelligentUi.ts');
  const nodes = compileUiSource(
    '<panel title="Mastery">\n<button followUp="出三道练习题">已掌握，出题</button>\n</panel>',
  );
  const button = nodes.find((node) => node.type === 'button');
  assert.deepEqual(button.action, { type: 'follow_up', text: '出三道练习题' });
  const validation = validateIntelligentUi({ version: 1, nodes });
  assert.equal(validation.ok, true);
});

test('follow_up without text is rejected', async () => {
  const { validateIntelligentUi } = await import('../src/services/intelligentUi.ts');
  const validation = validateIntelligentUi({
    version: 1,
    nodes: [{ id: 'b1', type: 'button', label: 'go', action: { type: 'follow_up' } }],
  });
  assert.equal(validation.ok, false);
});
