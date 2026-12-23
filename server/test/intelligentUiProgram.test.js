import test from 'node:test';
import assert from 'node:assert/strict';
import { createUiPhotos } from '../src/services/intelligentUiPhotos.js';
import { createToolTurnPolicy } from '../src/services/tools/toolTurnPolicy.js';
import { createTurnEventController } from '../src/services/turnEvents.js';
import { compileUiSource } from '../src/services/intelligentUiJsx.js';
import { validateIntelligentUi, INTELLIGENT_UI_TOOL } from '../src/services/intelligentUi.js';
import { repairToolArguments } from '../src/services/tools/toolCallSafety.js';

const program = [
  '<panel>',
  '<script>',
  'const [n,setN] = useState(2);',
  'render(<box><text>{[1,2].map(x=>x*n).join(",")}</text><button onClick={()=>setN(n+1)}>Next</button></box>)',
  '</script>',
  '<image query="Eiffel Tower"/>',
  '<text>Paris</text>',
  '</panel>',
].join('\n');

test('a static photo starts before the next token and patches the native gallery without replaying JS', async () => {
  const events = [];
  const turn = createTurnEventController((e) => events.push(e));
  let calls = 0;
  const photos = createUiPhotos(
    createToolTurnPolicy(),
    new AbortController().signal,
    async (query) => {
      assert.equal(query, 'Eiffel Tower');
      calls++;
      return [
        {
          title: 'Paris',
          url: '/api/v2/intelligent-ui/image?url=thumbnail',
          sourceUrl: 'https://example.org/photo',
        },
      ];
    },
  );
  const raw = JSON.stringify({ nodes: [{ type: 'jsx', source: program }] });
  const end = raw.indexOf('/>') + 2;
  const push = (args) =>
    turn.toolArguments(
      { id: 'one', name: 'render_intelligent_ui', arguments: args },
      0,
      (node, patch) => photos.preview(node, true, patch),
    );
  for (let i = 1; i <= end; i++) push(raw.slice(0, i));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1);
  assert.equal(events.at(-1).type, 'ui.patch');
  assert.equal(events.at(-1).props.images[0].alt, 'Paris');
  push(raw);
  const repaired = repairToolArguments(raw, INTELLIGENT_UI_TOOL.function.parameters, {
    toolName: 'render_intelligent_ui',
    dropUnknown: false,
  });
  assert.ok(repaired.ok);
  const { nodes } = repaired.value;
  assert.equal(nodes[1].type, 'ui-program');
  assert.match(nodes[1].source, /render\(h\(/);
  assert.equal(events.filter((e) => e.type === 'ui.add').length, 4);
  await photos.resolve(nodes, true);
  assert.equal(calls, 1);
  assert.equal(validateIntelligentUi(repaired.value).ok, true);
  turn.toolResult('one', true, repaired.value);
  assert.equal(events.at(-1).type, 'ui.commit');
  assert.equal(events.at(-1).nodes[2].images[0].sourceUrl, 'https://example.org/photo');
});

test('image permissions, cancellation, timeout, upstream failure and duplicate queries', async () => {
  for (const mode of ['denied', 'abort', 'timeout', 'error', 'empty']) {
    const controller = new AbortController();
    let calls = 0;
    const photos = createUiPhotos(
      createToolTurnPolicy(),
      controller.signal,
      async () => {
        calls++;
        if (mode === 'timeout') return new Promise(() => {});
        if (mode === 'error') throw Error();
        return [];
      },
      10,
    );
    const nodes = compileUiSource(
      '<panel>\n<image query="Paris"/>\n<image query="Paris"/>\n</panel>',
    );
    if (mode === 'abort') controller.abort();
    await photos.resolve(nodes, mode !== 'denied');
    assert.equal(calls, ['denied', 'abort'].includes(mode) ? 0 : 1);
    assert.ok(nodes.slice(1).every((n) => n.photoDone && !n.images.length));
  }
});

test('streaming auto-closes partial tags and script blocks before commit', () => {
  const events = [];
  const turn = createTurnEventController((event) => events.push(event));
  const source = [
    'const [n, setN] = useState(2)',
    '<panel title="Recipe">',
    '<text>Flour {n * 75} g</text>',
    '<script>',
    'const [k, setK] = useState(1)',
    'render(<box><text>Hello {k}</text><button onClick={() => setK(k + 1)}>Next</button></box>)',
    '</script>',
    '</panel>',
  ].join('\n');
  const raw = JSON.stringify({ nodes: [{ type: 'jsx', source }] });
  const push = (text) =>
    turn.toolArguments({ id: 'progressive', name: 'render_intelligent_ui', arguments: text }, 0);

  const leafEnd = raw.indexOf('Flour {n * 75} g') + 'Flour {n * 75} g'.length;
  push(raw.slice(0, leafEnd));
  const textNode = events.find((event) => event.type === 'ui.add' && event.node.type === 'text');
  assert.ok(textNode, 'partial leaf appears before its closing tag');
  assert.ok(events.some((event) => event.type === 'ui.add' && event.node.type === 'panel'));

  const scriptPartial = raw.indexOf('Hello {k') + 'Hello {k'.length;
  push(raw.slice(0, scriptPartial));
  const program = events.find(
    (event) => event.type === 'ui.add' && event.node.type === 'ui-program',
  );
  assert.ok(program, 'partial script compiles before its closing tag');
  assert.match(program.node.source, /render\(h\(/);
  const earlierSource = program.node.source;

  const scriptText = raw.indexOf('Hello {k}') + 'Hello {k}'.length;
  push(raw.slice(0, scriptText));
  push(raw.slice(0, scriptText + 1));
  push(raw.slice(0, raw.indexOf('</box>)') + '</box>)'.length));
  const sourcePatches = events.filter(
    (event) => event.type === 'ui.patch' && event.nodeId === program.node.id,
  );
  assert.ok(sourcePatches.length > 0, 'script revisions patch the same program identity');
  assert.notEqual(sourcePatches.at(-1).props.source, earlierSource);

  push(raw);
  turn.toolResult('progressive', true, JSON.parse(raw));
  const committed = events.at(-1);
  assert.equal(committed.type, 'ui.commit');
  assert.deepEqual(
    committed.nodes.map((node) => node.type),
    ['panel', 'text', 'ui-program'],
  );
  assert.equal(validateIntelligentUi(committed).ok, true);
});

test('streamed script previews close JSX fragments and member tags', () => {
  const source = [
    '<script>',
    'const [n, setN] = useState(1)',
    'render(<><text>N {n}</text><UI.Card><button onClick={() => setN(n + 1)}>Next</button></UI.Card></>)',
    '</script>',
  ].join('\n');
  const raw = JSON.stringify({ nodes: [{ type: 'jsx', source }] });
  const events = [];
  const turn = createTurnEventController((event) => events.push(event));
  const push = (text) =>
    turn.toolArguments({ id: 'fragment', name: 'render_intelligent_ui', arguments: text }, 0);
  const end = raw.indexOf('Next</button>') + 'Next</button>'.length;
  push(raw.slice(0, end));
  const added = events.find((event) => event.type === 'ui.add' && event.node.type === 'ui-program');
  assert.ok(added, 'fragment preview appears before closing tags and </script>');
  assert.match(added.node.source, /Fragment/);
  push(raw);
  turn.toolResult('fragment', true, JSON.parse(raw));
  const committed = events.at(-1);
  assert.equal(committed.type, 'ui.commit');
  assert.equal(committed.nodes[0].type, 'ui-program');
});

test('streamed JSX previews start when extra fields precede the type and source', () => {
  const source = ['<panel title="A">', '<text>Hi</text>', '</panel>'].join('\n');
  const raw = JSON.stringify({ version: 1, nodes: [{ id: 'calc', type: 'jsx', source }] });
  const events = [];
  const turn = createTurnEventController((event) => events.push(event));
  const push = (text) =>
    turn.toolArguments({ id: 'ordered', name: 'render_intelligent_ui', arguments: text }, 0);
  push(raw.slice(0, raw.indexOf('Hi') + 2));
  assert.ok(
    events.some((event) => event.type === 'ui.add' && event.node.type === 'panel'),
    'the open layout previews before the source string closes',
  );
  push(raw);
  turn.toolResult('ordered', true, JSON.parse(raw), 0);
  const committed = events.at(-1);
  assert.equal(committed.type, 'ui.commit');
  assert.deepEqual(
    committed.nodes.map((node) => node.type),
    ['panel', 'text'],
  );
});

test('invalid scripts and dynamic image queries fail before commit', () => {
  for (const source of [
    '<image query={n}/>',
    '<script>\nrender(<text>',
    '<script>\nrender(<text>)\n</script>',
    '<script>\nimport x from "y"\nrender(<text>x</text>)\n</script>',
    '<script>\nexport default 1\nrender(<text>x</text>)\n</script>',
    '<script>\nrender(<text>{import("x")}</text>)\n</script>',
    '<image query="a"/>',
  ]) {
    assert.throws(() => compileUiSource(source));
  }
  assert.equal(
    validateIntelligentUi({ version: 1, nodes: [{ id: 'g', type: 'image-gallery', images: [] }] })
      .ok,
    false,
  );
});
