import test from 'node:test';
import assert from 'node:assert/strict';
import { createInlineUiFenceScanner } from '../src/services/intelligentUiFenceScanner.js';
import { createTurnEventController } from '../src/services/turnEvents.js';
import { compileUiSource } from '../src/services/intelligentUiJsx.ts';
import { validateIntelligentUi } from '@socrates/core/intelligentUiValidation';
import {
  INLINE_UI_EXAMPLES,
  renderInlineUiExamplesBlock,
  retrieveInlineUiExamples,
} from '../src/services/intelligentUiInlineExamples.ts';

/* ADR 0031 phase 4 eval corpus: declarative adversarial scenarios for inline
 * (```sui) generation, run through the real scanner → compiler → validation
 * pipeline. Generation-quality scenarios (wrong surface-type choice, taste)
 * require a live model and stay out of unit scope; everything deterministic
 * — bad JSX, state fallback, XSS, truncation, CJK — is measured here.
 *
 * Metrics printed at the end: first-pass rate (well-formed streams that
 * commit) and rejection rate (adversarial streams correctly refused). Both
 * should be 100%; a regression in either is a product defect, not noise. */

function runStream(text, { chunkSize = 5, explicitClose = true } = {}) {
  const events = [];
  const ctl = createTurnEventController((event) => events.push(event), 'corpus-turn');
  let surfaceId = null;
  let body = '';
  const scan = createInlineUiFenceScanner({
    onOpen: (offset) => {
      surfaceId = 'inline-corpus';
      body = '';
      ctl.inlineUiOpen(surfaceId, offset);
    },
    onBody: (chunk) => {
      body += chunk;
      ctl.inlineUiBody(surfaceId, body);
    },
    onClose: (explicit) => {
      ctl.inlineUiClose(surfaceId, explicit);
      surfaceId = null;
    },
  });
  for (let i = 0; i < text.length; i += chunkSize) scan.push(text.slice(i, i + chunkSize));
  scan.flush();
  return events;
}

function outcome(events) {
  const types = events.map((event) => event.type);
  const commit = events.find((event) => event.type === 'ui.commit');
  return {
    types,
    committed: Boolean(commit),
    aborted: types.includes('ui.abort'),
    nodes: commit?.nodes ?? [],
  };
}

const VALID_PANEL =
  'const [q, setQ] = useState(10)\n<panel title="RLC">\n<slider bind={q} label="Q" min={1} max={20}/>\n<metric label="Q" value={q}/>\n</panel>';
const fence = (body) => `Prose before.\n\n\`\`\`sui\n${body}\n\`\`\`\n\nProse after.`;

const CORPUS = [
  // — Well-formed streams: every one must commit (first-pass rate). —
  {
    id: 'valid-control-panel',
    stream: fence(VALID_PANEL),
    expect: 'committed',
    assert: (out) => {
      assert.ok(out.nodes.some((node) => node.type === 'slider'));
      assert.ok(out.nodes.some((node) => node.type === 'panel'));
    },
  },
  {
    id: 'valid-cjk-long-text',
    stream: fence(
      '<panel title="文言文赏析">\n<text>' +
        '岳阳楼记：庆历四年春，滕子京谪守巴陵郡。'.repeat(30) +
        '</text>\n</panel>',
    ),
    expect: 'committed',
    assert: (out) => {
      const text = out.nodes.find((node) => node.type === 'text');
      assert.ok(String(text?.text ?? '').includes('滕子京'));
    },
  },
  {
    id: 'valid-followup-mastery-branch',
    stream: fence(
      '<panel title="掌握检查">\n<text>理解了吗？</text>\n<button followUp="出三道练习题">已掌握，出题</button>\n</panel>',
    ),
    expect: 'committed',
    assert: (out) => {
      const button = out.nodes.find((node) => node.type === 'button');
      assert.equal(button?.action?.type, 'follow_up');
    },
  },

  // — Adversarial or broken streams: every one must be refused gracefully. —
  {
    id: 'bad-jsx-garbage',
    stream: fence('this is not valid jsx [[['),
    expect: 'aborted',
  },
  {
    id: 'bad-jsx-unclosed-tag',
    stream: fence('<panel title="x">\n<text>never closed'),
    expect: 'aborted',
  },
  {
    id: 'xss-unknown-element-script',
    stream: fence('<panel title="x">\n<script>alert(1)</script>\n</panel>'),
    expect: 'aborted',
  },
  {
    id: 'xss-event-handler-attribute',
    stream: fence('<panel title="x">\n<text onmouseover="alert(1)">hi</text>\n</panel>'),
    expect: 'aborted',
  },
  {
    id: 'xss-module-syntax',
    stream: fence('import x from "evil"\n<panel title="x">\n<text>hi</text>\n</panel>'),
    expect: 'aborted',
  },
  {
    id: 'state-fallback-undeclared-bind',
    stream: fence('<panel title="x">\n<slider bind={ghost} label="G" min={1} max={9}/>\n</panel>'),
    expect: 'aborted',
  },
  {
    id: 'state-fallback-prototype-key',
    stream: fence(
      'const [__proto__, setP] = useState(1)\n<panel title="x">\n<text>hi</text>\n</panel>',
    ),
    expect: 'aborted',
  },
  {
    id: 'state-fallback-wrong-type-bind',
    stream: fence(
      'const [s, setS] = useState(1)\n<panel title="x">\n<checkbox label="c" bind={s}/>\n</panel>',
    ),
    expect: 'aborted',
  },
  {
    id: 'followup-missing-text',
    stream: fence('<panel title="x">\n<button followUp={undefined}>go</button>\n</panel>'),
    expect: 'aborted',
  },
  {
    id: 'button-conflicting-actions',
    stream: fence(
      'const [n, setN] = useState(0)\n<panel title="x">\n<button onClick={() => setN(1)} followUp="hi">go</button>\n</panel>',
    ),
    expect: 'aborted',
  },
  {
    id: 'oversized-source',
    stream: fence('<panel title="x">\n<text>' + 'long'.repeat(5000) + '</text>\n</panel>'),
    expect: 'aborted',
  },

  // — Interruption semantics. —
  {
    id: 'truncated-mid-fence-valid-preview',
    stream: 'Prose.\n\n```sui\n' + VALID_PANEL,
    expect: 'committed',
    note: 'stream dies after a complete program with no close fence: auto-close commits it',
  },
  {
    id: 'truncated-mid-tag',
    stream: 'Prose.\n\n```sui\n<panel title="x">\n<tex',
    expect: 'committed',
    note: 'stream dies mid-tag but after a complete node: the panel shell was already visible during progressive rendering, so the valid prefix commits rather than vanishing',
    assert: (out) => {
      assert.ok(out.nodes.every((node) => typeof node.type === 'string'));
    },
  },
  {
    id: 'truncated-before-first-node',
    stream: 'Prose.\n\n```sui\n<pan',
    expect: 'aborted',
    note: 'stream dies before any complete node: nothing valid exists, source stays visible',
  },
];

const results = [];
for (const scenario of CORPUS) {
  test(`corpus: ${scenario.id}`, () => {
    const out = outcome(runStream(scenario.stream));
    const pass =
      scenario.expect === 'committed'
        ? out.committed && !out.aborted
        : scenario.expect === 'aborted'
          ? out.aborted && !out.committed
          : !out.committed;
    results.push({ id: scenario.id, expect: scenario.expect, pass });
    assert.ok(
      pass,
      `${scenario.id}: expected ${scenario.expect}, got committed=${out.committed} aborted=${out.aborted} types=${out.types.join(',')}`,
    );
    if (scenario.assert) scenario.assert(out);
  });
}

test('corpus metrics: first-pass and rejection rates are both 100%', () => {
  const wellFormed = results.filter((r) => r.expect === 'committed');
  const adversarial = results.filter((r) => r.expect !== 'committed');
  const firstPass = wellFormed.length
    ? wellFormed.filter((r) => r.pass).length / wellFormed.length
    : 1;
  const rejection = adversarial.length
    ? adversarial.filter((r) => r.pass).length / adversarial.length
    : 1;
  console.log(
    `[ui-corpus] first-pass rate ${(firstPass * 100).toFixed(1)}% (${wellFormed.filter((r) => r.pass).length}/${wellFormed.length}), ` +
      `rejection rate ${(rejection * 100).toFixed(1)}% (${adversarial.filter((r) => r.pass).length}/${adversarial.length})`,
  );
  assert.equal(firstPass, 1);
  assert.equal(rejection, 1);
});

/* The few-shot library is part of the corpus contract: an example that does
 * not compile or validate would teach the model a program the runtime itself
 * rejects — the exact failure the library exists to prevent. */
test('few-shot library: every example compiles and validates clean', () => {
  assert.ok(INLINE_UI_EXAMPLES.length >= 6);
  const ids = new Set();
  for (const example of INLINE_UI_EXAMPLES) {
    assert.ok(!ids.has(example.id), `duplicate example id ${example.id}`);
    ids.add(example.id);
    assert.ok(example.keywords.length >= 4, `${example.id}: too few keywords to retrieve`);
    const nodes = compileUiSource(example.source);
    assert.ok(nodes.length, `${example.id}: compiles to zero nodes`);
    const validation = validateIntelligentUi({ version: 1, nodes });
    assert.ok(
      validation.ok,
      `${example.id}: validation failed — ${JSON.stringify(validation).slice(0, 200)}`,
    );
  }
});

test('few-shot retrieval: scenario keywords select the matching example', () => {
  const physics = retrieveInlineUiExamples('欧姆定律的电路实验怎么做');
  assert.equal(physics[0]?.id, 'physics-exploration');
  const math = retrieveInlineUiExamples('能给我出几道导数练习题吗');
  assert.equal(math[0]?.id, 'math-mastery-branch');
  assert.equal(retrieveInlineUiExamples('今天天气怎么样').length, 0);
  assert.ok(retrieveInlineUiExamples('physics of a pendulum').length >= 1);
  // Bounded injection: never more than the limit, best first.
  assert.ok(retrieveInlineUiExamples('物理 circuit 电压 math 数学', 2).length <= 2);
});

test('few-shot block: renders sui fences or nothing', () => {
  assert.equal(renderInlineUiExamplesBlock([]), null);
  const block = renderInlineUiExamplesBlock(retrieveInlineUiExamples('欧姆定律 电路'));
  assert.ok(block.includes('```sui'));
  assert.ok(block.includes('[Server turn context]'));
});

test('a bound series and its readout agree through progressive compilation and local changes', async () => {
  const { resolveIntelligentUiValue } = await import('@socrates/core/intelligentUi');
  const { source } = retrieveInlineUiExamples('弹球反弹的等比数列')[0];
  for (const chunkSize of [1, 7, 4096]) {
    const events = runStream(fence(source), { chunkSize });
    const { nodes } = outcome(events);
    assert.deepEqual(
      events.filter((e) => e.type === 'ui.add').map((e) => e.node.id),
      nodes.map((n) => n.id),
    );
    const [panel, choice, slider, metric, , chart] = nodes;
    assert.equal(choice.options[2].value, 0.9);
    assert.equal(metric.highlight, true);
    assert.equal(metric.suffix, ' m');
    assert.equal(chart.kind, 'line');
    for (const state of [panel.state, { r: choice.options[0].value, h: 12.5 }]) {
      const read = (value) => resolveIntelligentUiValue(value, { state, tools: [] });
      assert.equal(read(metric.value), state.h * state.r ** 5);
      assert.equal(read(chart.points.at(-1).value), read(metric.value));
      assert.equal(read(slider.displayValue), state.h + ' m');
    }
  }
  assert.deepEqual(
    retrieveInlineUiExamples('physics').map((entry) => entry.id),
    ['physics-exploration'],
  );
});

test('compact choices and conditional detail respect declared state', async () => {
  const { resolveIntelligentUiValue } = await import('@socrates/core/intelligentUi');
  const nodes = compileUiSource(
    'const [s,setS]=useState("A")\n<panel>\n<choice label="Size" bind={s} options={["A","B"]}/>\n<text when={s==="B"}>Extra</text>\n</panel>',
  );
  assert.deepEqual(nodes[1].options, [
    { label: 'A', value: 'A' },
    { label: 'B', value: 'B' },
  ]);
  assert.equal(resolveIntelligentUiValue(nodes[2].when, { state: { s: 'A' } }), false);
  assert.equal(resolveIntelligentUiValue(nodes[2].when, { state: { s: 'B' } }), true);
});

test('inline chart pairs support an explicit missing observation without widening choice syntax', () => {
  const nodes = compileUiSource(
    'const [n,setN] = useState(12)\n<panel>\n<chart kind="line" points={[["08:00",n],["09:00",null],["10:00",0]]}/>\n</panel>',
  );
  assert.equal(nodes[1].points[1].value, null);
  assert.equal(nodes[1].points[2].value, 0);
  assert.throws(() => compileUiSource('const [n,setN] = useState(1)\n<choice bind={n} options={[["Missing",null],["One",1]]}/>'));
});
test('choice and chart arrays cannot escape the declarative value grammar', () => {
  for (const leaf of [
    '<choice bind={n} options={[2,3]}/>',
    '<choice bind={n} options={[1,"2"]}/>',
    '<choice bind={n} options={[1,1]}/>',
    '<choice bind={n} options={[1,2,3,4,5,6,7,8,9]}/>',
    '<choice bind={n} options={[["One",1],["Other",n]]}/>',
    '<choice bind={n} options={[...n]}/>',
    '<chart kind="svg" points={[["A",1]]}/>',
    '<chart points={[]}/>',
    '<chart points={[["A",n.toString()]]}/>',
    '<chart points={[["A",true]]}/>',
    '<chart points={[' + Array(51).fill('["A",n]').join(',') + ']}/>',
    '<metric value={[1,2]}/>',
    '<text when={window.location}>No</text>',
  ]) {
    assert.throws(() => compileUiSource('const [n,setN] = useState(1)\n' + leaf), undefined, leaf);
  }
});
