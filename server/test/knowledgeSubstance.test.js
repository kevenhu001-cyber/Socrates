import assert from 'node:assert/strict';
import test from 'node:test';
import { hasKnowledgeSubstance } from '../src/lib/knowledgeSubstance.js';

test('hasKnowledgeSubstance rejects bare placeholder names', () => {
  /* The fixed five-node skeleton a client can generate is all hollow. */
  assert.equal(
    hasKnowledgeSubstance({ name: 'Basic concepts of calculus', status: 'blank', questions: 0 }),
    false,
  );
  assert.equal(hasKnowledgeSubstance({ name: 'A' }), false);
  assert.equal(hasKnowledgeSubstance({ name: 'A', status: 'blank' }), false);
  assert.equal(hasKnowledgeSubstance(null), false);
  assert.equal(hasKnowledgeSubstance('name'), false);
  assert.equal(hasKnowledgeSubstance([]), false);
});

test('hasKnowledgeSubstance keeps any real signal', () => {
  assert.equal(hasKnowledgeSubstance({ name: 'A', definition: 'It maps t≥0 functions…' }), true);
  assert.equal(hasKnowledgeSubstance({ name: 'A', lastEvidence: 'asked about it' }), true);
  assert.equal(hasKnowledgeSubstance({ name: 'A', status: 'fuzzy' }), true);
  assert.equal(hasKnowledgeSubstance({ name: 'A', status: 'internalized' }), true);
  assert.equal(hasKnowledgeSubstance({ name: 'A', status: 'unfamiliar' }), true);
  assert.equal(hasKnowledgeSubstance({ name: 'A', confidence_score: 3 }), true);
  assert.equal(hasKnowledgeSubstance({ name: 'A', user_note: 'my note' }), true);
  assert.equal(hasKnowledgeSubstance({ name: 'A', system_note: 'sys' }), true);
  assert.equal(
    hasKnowledgeSubstance({ name: 'A', links: [{ target: 'B', relation: 'uses', why: 'x' }] }),
    true,
  );
  assert.equal(hasKnowledgeSubstance({ name: 'A', questions: 2 }), true);
  assert.equal(hasKnowledgeSubstance({ name: 'A', verifiedCount: 1 }), true);
  assert.equal(hasKnowledgeSubstance({ name: 'A', history: [{ to: 'fuzzy' }] }), true);
  assert.equal(hasKnowledgeSubstance({ name: 'A', lastAssessedAt: '2026-01-01T00:00:00Z' }), true);
});
