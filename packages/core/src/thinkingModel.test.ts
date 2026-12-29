import assert from 'node:assert/strict';
import test from 'node:test';
import {
  publicAnswerOutline,
  publicSummariesOf,
  splitSummary,
  summaryLine,
} from './thinkingModel.ts';

test('answer outlines extract headings or methods without exposing scratch work or code', () => {
  assert.equal(
    publicAnswerOutline('<think>private</think>\n## 统一单位\n数据\n## 计算速度'),
    '统一单位 → 计算速度',
  );
  assert.equal(
    publicAnswerOutline('The result is 4. First compare the two sides.\n```sh\nprivate\n```'),
    'First compare the two sides.',
  );
  assert.equal(publicAnswerOutline('<thinking>unfinished'), '');
  assert.equal(publicAnswerOutline('3.5 千米比 2.5 千米远。'), '3.5 千米比 2.5 千米远。');
  assert.equal(publicAnswerOutline('-5 °C'), '-5 °C');
  assert.equal(publicAnswerOutline('| a | b |\n| -- | -- |\n| 1 | 2 |'), '');
  assert.equal(publicAnswerOutline('$$\nx = 5\n$$\nThe result is five.'), 'The result is five.');
  assert.equal(publicAnswerOutline('```python\nprint(123)\n```'), '');
  assert.equal(summaryLine('ABC😀😀😀', 5), 'ABC…');
});

test('splitSummary separates a bold public title from its body', () => {
  assert.deepEqual(splitSummary('**Reviewed the request**\n\nRan helper checks.'), {
    title: 'Reviewed the request',
    summary: 'Ran helper checks.',
  });
});

test('splitSummary keeps a short plain update as a title-only row', () => {
  assert.deepEqual(splitSummary('Checking the constraints'), {
    title: 'Checking the constraints',
    summary: '',
  });
});

test('publicSummariesOf ignores raw reasoning and duplicate public summaries', () => {
  assert.deepEqual(
    publicSummariesOf([
      { id: 'raw', kind: 'reasoning', text: 'private scratch work' },
      { id: 'public', kind: 'reasoning_summary', text: '**Title**\n\nPublic detail.' },
      { id: 'duplicate', kind: 'reasoning_summary', text: '**Title**\n\nPublic detail.' },
    ]).map((step) => [step.id, step.title, step.summary]),
    [['public', 'Title', 'Public detail.']],
  );
});
