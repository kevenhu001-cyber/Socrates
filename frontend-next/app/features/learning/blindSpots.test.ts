import { expect, it } from 'vitest';
import { findBlindSpots } from './blindSpots';

it('ranks high-confidence conflicts by open questions, excluding ambiguous matches', () => {
  const node = { sessionId: 'a', nodeName: 'P', confidenceScore: 4 };
  const exercise = { ...node, isResolved: false };
  const other = { ...node, nodeName: 'Chain rule' };
  const q = { ...exercise, nodeName: ' Chain  rule ' };
  expect(
    findBlindSpots(
      [node, other],
      [
        exercise,
        q,
        q,
        { ...exercise, isResolved: true },
        { ...exercise, sessionId: 'b' },
        { ...exercise, nodeName: 'p' },
        { ...exercise, sessionId: null },
      ],
    ),
  ).toEqual([
    { node: other, questions: [q, q] },
    { node, questions: [exercise] },
  ]);
  expect(findBlindSpots([node, node], [exercise])).toEqual([]);
  expect(findBlindSpots([{ ...node, confidenceScore: 3 }], [exercise])).toEqual([]);
});
