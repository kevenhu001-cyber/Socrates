import assert from 'node:assert/strict';
import test from 'node:test';
import { publicSummariesOf, splitSummary } from './thinkingModel.ts';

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
