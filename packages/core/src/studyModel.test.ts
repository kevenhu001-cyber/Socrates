import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildKnowledgeGraph,
  conceptRelations,
  clampZoom,
  diagnosticReport,
  estimateLabelWidth,
  filterMistakeViews,
  fitZoom,
  formatSnapshotDate,
  groupMistakesByTopic,
  knowledgeCounts,
  knowledgeRelations,
  knowledgeSections,
  mistakeEmptyKind,
  mistakeView,
  nextConfidence,
  normalizeKnowledgeStatus,
  rankRecallItems,
  reviewIntervalDays,
  reviewUrgencyDays,
  normalizeMistakeFilter,
  separateBoxes,
  snapshotHistory,
  truncateLabel,
  type GraphNodeBox,
} from './studyModel.ts';

const NODES = [
  { name: 'Limits', status: 'internalized', questions: 9, confidence_score: 5 },
  { name: 'Derivatives', status: 'fuzzy', questions: 4, confidence_score: 2 },
  { name: 'Chain Rule', status: 'fuzzy', questions: 1 },
  { name: 'Integrals', status: 'unknown' },
  { name: 'A very long node name that should be truncated', status: 'internalized', questions: 16 },
];

test('status normalisation folds unknown values into blank', () => {
  assert.equal(normalizeKnowledgeStatus('internalized'), 'internalized');
  assert.equal(normalizeKnowledgeStatus('fuzzy'), 'fuzzy');
  assert.equal(normalizeKnowledgeStatus('weird'), 'blank');
  assert.equal(normalizeKnowledgeStatus(undefined), 'blank');
});

test('labels truncate by character, CJK-safe, and size by script', () => {
  assert.equal(truncateLabel('短名'), '短名');
  assert.equal(truncateLabel('一二三四五六七八九十十一'), '一二三四五六七八九…');
  assert.ok(estimateLabelWidth('导数导数') > estimateLabelWidth('abcd'));
});

test('graph: one pill per node, only asserted links become edges, no overlaps, active flag', () => {
  const graph = buildKnowledgeGraph(NODES, 1);
  assert.equal(graph.nodes.length, 5);
  /* The fixture carries no concept links, so no edges are fabricated. */
  assert.equal(graph.edgeKind, 'path');
  assert.deepEqual(graph.edges, []);
  assert.equal(
    graph.nodes
      .filter((node) => node.active)
      .map((node) => node.index)
      .join(),
    '1',
  );
  assert.equal(graph.nodes[4]!.label.endsWith('…'), true);
  assert.equal(graph.nodes[3]!.status, 'blank');
  for (const node of graph.nodes) {
    assert.ok(
      node.x >= 0 &&
        node.y >= 0 &&
        node.x + node.width <= graph.width &&
        node.y + node.height <= graph.height,
    );
  }
  for (let a = 0; a < graph.nodes.length; a += 1) {
    for (let b = a + 1; b < graph.nodes.length; b += 1) {
      const p = graph.nodes[a]!;
      const q = graph.nodes[b]!;
      const overlap =
        p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
      assert.equal(overlap, false, `${p.name} overlaps ${q.name}`);
    }
  }
  assert.deepEqual(buildKnowledgeGraph(NODES, 1), graph, 'layout is deterministic');
  assert.deepEqual(buildKnowledgeGraph([]), {
    nodes: [],
    edges: [],
    edgeKind: 'path',
    width: 0,
    height: 0,
  });
});

test('graph stays legible for a large map', () => {
  const many = Array.from({ length: 24 }, (_, index) => ({
    name: `知识点 ${index + 1}`,
    status: index % 3 ? 'fuzzy' : 'blank',
  }));
  const graph = buildKnowledgeGraph(many);
  assert.equal(graph.nodes.length, 24);
  assert.equal(graph.edges.length, 0);
  assert.ok(graph.width > 280);
});

test('separateBoxes pushes stacked pills apart', () => {
  const box = (index: number): GraphNodeBox => ({
    index,
    name: '',
    label: '',
    status: 'blank',
    questions: 0,
    confidence: 0,
    active: false,
    x: 0,
    y: 0,
    width: 60,
    height: 28,
  });
  const [a, b] = separateBoxes([box(0), box(1)]);
  assert.ok(Math.abs(a!.y - b!.y) >= 28 || Math.abs(a!.x - b!.x) >= 60);
});

test('zoom clamps and fits', () => {
  assert.equal(clampZoom(10), 2.5);
  assert.equal(clampZoom(0.1), 0.5);
  assert.equal(fitZoom({ width: 600, height: 400 }, { width: 300, height: 400 }), 0.75);
  assert.equal(fitZoom({ width: 600, height: 400 }, { width: 300, height: 400 }, 0.5), 0.5);
  assert.equal(fitZoom({ width: 400, height: 200 }, { width: 320, height: 280 }), 0.8);
  assert.equal(fitZoom({ width: 200, height: 100 }, { width: 300, height: 400 }), 1);
  assert.equal(fitZoom({ width: 0, height: 0 }, { width: 300, height: 400 }), 1);
});

test('relations are the neighbours on the learning path', () => {
  assert.deepEqual(
    knowledgeRelations(NODES, 0).map((r) => [r.role, r.name]),
    [['after', 'Derivatives']],
  );
  assert.deepEqual(
    knowledgeRelations(NODES, 2).map((r) => [r.role, r.index, r.status]),
    [
      ['before', 1, 'fuzzy'],
      ['after', 3, 'blank'],
    ],
  );
  assert.deepEqual(
    knowledgeRelations(NODES, 4).map((r) => r.role),
    ['before'],
  );
});

test('sections keep legacy order and drop empty groups', () => {
  const sections = knowledgeSections(NODES);
  assert.deepEqual(
    sections.map((s) => [s.status, s.entries.map((e) => e.index)]),
    [
      ['internalized', [0, 4]],
      ['fuzzy', [1, 2]],
      ['blank', [3]],
    ],
  );
  assert.deepEqual(
    knowledgeSections([{ name: 'x', status: 'fuzzy' }]).map((s) => s.status),
    ['fuzzy'],
  );
  assert.deepEqual(knowledgeCounts(NODES), { internalized: 2, fuzzy: 2, blank: 1 });
});

test('snapshot history: newest first, eight max, date fallbacks', () => {
  const history = Array.from({ length: 10 }, (_, index) => ({
    date: `2026-09-${String(index + 1).padStart(2, '0')}`,
    summary: `s${index}`,
  }));
  const rows = snapshotHistory(history);
  assert.equal(rows.length, 8);
  assert.equal(rows[0]!.date, '2026-09-10');
  assert.equal(formatSnapshotDate({ at: Date.UTC(2026, 8, 20) }), '2026-09-20');
  assert.equal(formatSnapshotDate({ at: Number.NaN }), '');
  assert.equal(formatSnapshotDate({}), '');
});

test('confidence toggle clears on the same step', () => {
  assert.equal(nextConfidence(3, 3), 0);
  assert.equal(nextConfidence(3, 4), 4);
});

test('diagnostic report ranks gaps first and keeps learning order', () => {
  const report = diagnosticReport([
    { name: 'A', status: 'fuzzy' },
    { name: 'B', status: 'blank' },
    { name: 'C', status: 'fuzzy' },
    { name: 'D', status: 'blank' },
    { name: 'E', status: 'blank' },
    { name: 'F', status: 'blank' },
  ]);
  assert.equal(report.total, 6);
  assert.equal(report.familiar, 2);
  assert.equal(report.blank, 4);
  assert.equal(report.coverage, 33);
  assert.deepEqual(
    report.ranked.map((node) => node.name),
    ['B', 'D', 'E', 'F', 'A', 'C'],
  );
  assert.deepEqual(
    report.ranked.map((node) => node.rank),
    [1, 2, 3, 4, 5, 6],
  );
  assert.equal(report.startsWith, 'A');
  assert.deepEqual(report.focus, ['B', 'D', 'E']);
  assert.deepEqual(diagnosticReport([]), {
    total: 0,
    familiar: 0,
    blank: 0,
    coverage: 0,
    ranked: [],
    startsWith: null,
    focus: [],
  });
});

test('mistake view tags options and spells out both answers', () => {
  const quiz = mistakeView({
    id: 'm1',
    type: 'quiz',
    topic: '导数',
    q: 'd/dx x²',
    options: [
      { letter: 'A', text: '2x' },
      { letter: 'B', text: 'x' },
    ],
    correct: 'A',
    userAnswer: 'B',
    redoCount: 3,
    resolved: true,
  });
  assert.deepEqual(
    quiz.options.map((o) => o.tag),
    ['correct', 'wrong'],
  );
  assert.equal(quiz.yourAnswer, 'B · x');
  assert.equal(quiz.correctAnswer, 'A · 2x');
  assert.equal(quiz.resolved, true);
  assert.equal(quiz.redoCount, 3);

  const practice = mistakeView({
    id: 'm2',
    type: 'practice',
    q: '∫x dx',
    options: [],
    correct: 'x²/2',
    userAnswer: 'x',
    isResolved: false,
    redoCount: -1,
  });
  assert.equal(practice.yourAnswer, 'x');
  assert.equal(practice.correctAnswer, 'x²/2');
  assert.equal(practice.redoCount, 0);

  const legacy = mistakeView({
    id: 'm3',
    options: ['yes', 'no'],
    correct: null,
    judgedAnswer: 'B',
    userAnswer: null,
    isResolved: true,
  });
  assert.deepEqual(
    legacy.options.map((o) => o.letter),
    ['A', 'B'],
  );
  assert.equal(legacy.correctAnswer, 'B · no');
  assert.equal(legacy.yourAnswer, null);
  assert.equal(legacy.resolved, true);
});

test('mistake filter, empty states and topic groups', () => {
  const rows = [
    mistakeView({ id: '1', topic: '导数', resolved: true }),
    mistakeView({ id: '2', topic: '积分' }),
    mistakeView({ id: '3', topic: '' }),
    mistakeView({ id: '4', topic: '导数' }),
  ];
  assert.equal(normalizeMistakeFilter('resolved'), 'resolved');
  assert.equal(normalizeMistakeFilter('x'), 'all');
  assert.deepEqual(
    filterMistakeViews(rows, 'unresolved').map((r) => r.id),
    ['2', '3', '4'],
  );
  assert.deepEqual(
    filterMistakeViews(rows, 'resolved').map((r) => r.id),
    ['1'],
  );
  assert.equal(mistakeEmptyKind(0, 0, 'all'), 'empty');
  assert.equal(mistakeEmptyKind(2, 0, 'resolved'), 'filterResolved');
  assert.equal(mistakeEmptyKind(2, 0, 'unresolved'), 'filterOther');
  assert.equal(mistakeEmptyKind(2, 1, 'all'), null);
  assert.deepEqual(
    groupMistakesByTopic(rows).map((g) => [g.topic, g.items.map((r) => r.id)]),
    [
      ['导数', ['1', '4']],
      ['积分', ['2']],
      ['', ['3']],
    ],
  );
});

/* RN-6: AI-written concept links, definitions and mistake analysis. */
test('concept links replace the learning path as graph edges and carry their reason', () => {
  const nodes = [
    {
      name: 'Prior',
      links: [
        {
          target: 'Posterior',
          relation: 'feeds into',
          why: 'The posterior is the prior reweighted by the evidence.',
        },
      ],
    },
    {
      name: 'Likelihood',
      links: [
        { target: 'posterior', why: 'It measures how well each hypothesis explains the data.' },
        { target: 'Nowhere', why: 'x' },
      ],
    },
    { name: 'Posterior', definition: 'Belief after the evidence.' },
  ];
  const graph = buildKnowledgeGraph(nodes);
  assert.equal(graph.edgeKind, 'concept');
  assert.deepEqual(
    graph.edges.map((edge) => [edge.from, edge.to]),
    [
      [0, 2],
      [1, 2],
    ],
  );
  const relations = conceptRelations(nodes, 2);
  assert.deepEqual(
    relations.map((relation) => [relation.index, relation.direction, relation.relation]),
    [
      [0, 'in', 'feeds into'],
      [1, 'in', null],
    ],
  );
  assert.match(relations[1]!.why, /explains the data/);
  assert.deepEqual(
    conceptRelations(nodes, 0).map((relation) => relation.index),
    [2],
  );
});

test('nodes without concept links get no fabricated edges', () => {
  const graph = buildKnowledgeGraph([{ name: 'A' }, { name: 'B' }, { name: 'C' }]);
  assert.equal(graph.edgeKind, 'path');
  assert.deepEqual(graph.edges, []);
  assert.deepEqual(conceptRelations([{ name: 'A' }, { name: 'B' }], 0), []);
});

test('mistake analysis surfaces only what the model wrote', () => {
  const withAnalysis = mistakeView({
    id: 'a',
    q: 'Q',
    analysis: { whyWrong: ' Confused P(A|B) with P(B|A). ', correctApproach: '' },
  });
  assert.equal(withAnalysis.whyWrong, 'Confused P(A|B) with P(B|A).');
  assert.equal(withAnalysis.rightWay, null);
  const legacy = mistakeView({ id: 'b', q: 'Q' });
  assert.equal(legacy.whyWrong, null);
  assert.equal(legacy.rightWay, null);
});

test('RN-14 mergeSessionMistakes: every session, open session first among equals, newest first', async () => {
  const { mergeSessionMistakes } = await import('./studyModel.ts');
  const merged = mergeSessionMistakes(
    [{ id: 'm-open', topic: '导数', q: 'd/dx x²', timestamp: 200 }],
    'open',
    [
      {
        sessionId: 'open',
        label: 'stale copy',
        mistakes: [{ id: 'm-open-old', q: 'old copy', timestamp: 999 }],
      },
      {
        sessionId: 's1',
        label: '积分入门',
        mistakes: [
          { id: 'm1', topic: '', q: '∫x dx', timestamp: 300 },
          { id: 'm-open', q: 'dup', timestamp: 1 },
        ],
      },
      {
        sessionId: 's2',
        label: null,
        mistakes: [{ id: 'm2', topic: '极限', q: 'lim', timestamp: 200 }],
      },
    ],
  );
  assert.deepEqual(
    merged.map((row) => row.id),
    ['m1', 'm-open', 'm2'],
  );
  assert.deepEqual(
    merged.map((row) => row.sessionId),
    ['s1', 'open', 's2'],
  );
  assert.equal(merged[0].topic, '积分入门', 'a row without a topic takes its session label');
  assert.equal(merged[2].topic, '极限');
  assert.deepEqual(mergeSessionMistakes([], null, []), []);
  assert.deepEqual(
    mergeSessionMistakes([], null, [{ sessionId: 's', mistakes: [{ id: 'x', q: 'q' }] }]).map(
      (row) => row.sessionId,
    ),
    ['s'],
    'home (no open session) still sees every session',
  );
});

test('reviewIntervalDays stretches with the grade and clamps out-of-range input', () => {
  assert.equal(reviewIntervalDays(0), 0);
  assert.equal(reviewIntervalDays(1), 0);
  assert.equal(reviewIntervalDays(2), 1);
  assert.equal(reviewIntervalDays(3), 3);
  assert.equal(reviewIntervalDays(5), 14);
  assert.equal(reviewIntervalDays(9), 14);
  assert.equal(reviewIntervalDays(undefined), 0);
});

test('reviewUrgencyDays anchors unreviewed concepts on their last assessment', () => {
  const now = Date.parse('2026-03-10T00:00:00Z');
  /* Reviewed 5 days ago with a top grade: not due for another 9 days. */
  const fresh = reviewUrgencyDays(
    { lastReviewedAt: '2026-03-05T00:00:00Z', confidenceScore: 5 },
    now,
  );
  assert.ok(Math.abs(fresh - -9) < 0.01);
  /* Never self-reviewed, assessed 4 days ago at confidence 2: 3 days overdue. */
  const overdue = reviewUrgencyDays(
    { lastAssessedAt: '2026-03-06T00:00:00Z', confidenceScore: 2 },
    now,
  );
  assert.ok(Math.abs(overdue - 3) < 0.01);
  /* Neither reviewed nor assessed: due now. */
  assert.equal(reviewUrgencyDays({}, now), 0);
  assert.equal(reviewUrgencyDays({
    lastReviewedAt: '2026-03-09T00:00:00Z', recallGrade: 1, confidenceScore: 5,
  }, now), 1);
  /* The explicit review wins over an older assessment. */
  const both = reviewUrgencyDays(
    {
      lastReviewedAt: '2026-03-09T00:00:00Z',
      lastAssessedAt: '2026-02-01T00:00:00Z',
      confidenceScore: 3,
    },
    now,
  );
  assert.ok(Math.abs(both - -2) < 0.01);
});

test('rankRecallItems orders overdue first, due-now next, future filler last', () => {
  const now = Date.parse('2026-03-10T00:00:00Z');
  const overdue = {
    name: 'overdue',
    lastReviewedAt: '2026-03-01T00:00:00Z',
    confidenceScore: 3,
  };
  const dueNow = { name: 'new' };
  const future = {
    name: 'future',
    lastReviewedAt: '2026-03-09T00:00:00Z',
    confidenceScore: 5,
  };
  const ranked = rankRecallItems([future, dueNow, overdue], now);
  assert.deepEqual(
    ranked.map((item) => item.name),
    ['overdue', 'new', 'future'],
  );
  /* Input order is stable within equal urgency: no reshuffle on refetch. */
  const a = { name: 'a' };
  const b = { name: 'b' };
  assert.deepEqual(
    rankRecallItems([a, b], now).map((item) => item.name),
    ['a', 'b'],
  );
});
