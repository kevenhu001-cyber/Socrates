import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import { TOOL_RUN_PHASES, transitionToolRun, summarizeToolRuns } from '../src/chat/toolRunState.ts';
import { truncateLines } from '../src/react/tool-run/toolRunDetails.ts';
import { toolCategory } from '../src/render/toolCategory.ts';

const terminalNames = new Set(['succeeded', 'failed', 'cancelled', 'timed_out']);
const phase = fc.constantFrom(
  ...Object.values(TOOL_RUN_PHASES),
  '',
  'mystery',
  'Succeeded',
  'RUNNING',
  'constructor',
  '__proto__',
);

function run(phase) {
  return { id: 'run', tool: 'tool', phase, startedAt: 0 };
}

test('any tool stream keeps the first terminal phase and its original payload', () => {
  fc.assert(
    fc.property(phase, fc.array(phase, { maxLength: 25 }), (initial, events) => {
      let current = run(initial);
      let expected = initial;
      for (const [index, next] of events.entries()) {
        const before = current;
        current = transitionToolRun(current, next, { startedAt: index + 1 });
        if (terminalNames.has(expected)) assert.equal(current, before);
        else expected = next || expected;
        assert.equal(current.phase, expected);
      }
    }),
    { numRuns: 200, seed: 136451 },
  );
});

test('any tool summary counts settled phases once and ignores missing phases', () => {
  fc.assert(
    fc.property(fc.array(fc.option(phase), { maxLength: 30 }), (phases) => {
      const counts = summarizeToolRuns(phases.map((value) => (value === null ? null : run(value))));
      const count = (phase) => phases.filter((input) => input === phase).length;
      assert.deepEqual(counts, {
        total: phases.length,
        active: phases.filter((value) => value && !terminalNames.has(value)).length,
        succeeded: count('succeeded'),
        failed: count('failed'),
        cancelled: count('cancelled'),
        timed_out: count('timed_out'),
      });
    }),
    { numRuns: 200, seed: 26117 },
  );
});

test('tool details keep the start and end, including CRLF, interior blanks and Unicode', () => {
  assert.deepEqual(truncateLines(''), { lines: [], omittedLines: 0 });
  assert.deepEqual(truncateLines('甲\r\n\r\n丙\r\n丁\r\n', 2, 1), {
    lines: ['甲', '', '丁'],
    omittedLines: 1,
  });
  assert.deepEqual(truncateLines('a\nb\nc\n', 0, 2), {
    lines: ['b', 'c'],
    omittedLines: 1,
  });
  assert.deepEqual(truncateLines('a\nb\nc', 1, 0), { lines: ['a'], omittedLines: 2 });
});

test('tool categories continue dispatching to their existing renderers', () => {
  for (const [name, category] of [
    ['web_search', 'search'],
    ['github_list_repos', 'search'],
    ['code_interpreter', 'code'],
    ['WebFetch', 'fetch'],
    ['render_intelligent_ui', 'visual'],
    ['create_document', 'plan'],
    ['Read', 'read'],
    ['Write', 'write'],
    ['oc_custom', 'connector'],
    ['unknown', 'other'],
  ])
    assert.equal(toolCategory(name), category, name);
});
