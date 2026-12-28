import { describe, expect, it } from 'vitest';
import {
  buildLearningTopics,
  mergeTopicConcepts,
  topicMatchesExercise,
  type TopicConcept,
  type TopicExercise,
} from './learningTopics';

function concept(overrides: Partial<TopicConcept> = {}): TopicConcept {
  return {
    sessionId: 's1',
    sessionTitle: 'Calculus',
    nodeName: 'Derivative',
    status: 'fuzzy',
    questions: 2,
    confidenceScore: 3,
    definition: 'Instantaneous rate of change.',
    systemNote: null,
    userNote: null,
    lastEvidence: null,
    lastAssessedAt: '2026-12-01T00:00:00.000Z',
    lastReviewedAt: null,
    links: [],
    ...overrides,
  };
}

function exercise(overrides: Partial<TopicExercise> = {}): TopicExercise {
  return {
    sessionId: 's1',
    nodeName: 'Derivative',
    isResolved: false,
    collectedAt: '2026-12-02T00:00:00.000Z',
    ...overrides,
  };
}

describe('mergeTopicConcepts', () => {
  it('keeps the exact review source even when the latest assessment is from another chat', () => {
    const [node] = mergeTopicConcepts([
      concept({ sessionId: 'review', nodeName: 'derivative', lastReviewedAt: '2026-12-12T00:00:00Z', recallGrade: 3 }),
      concept({ sessionId: 'earlier', lastReviewedAt: '2026-12-08T00:00:00Z', recallGrade: 1 }),
      concept({ sessionId: 'assessment', lastAssessedAt: '2026-12-13T00:00:00Z' }),
    ]);
    expect(node.sessionId).toBe('assessment');
    expect(node.reviewSource).toEqual({ sessionId: 'review', name: 'derivative' });
    expect(node.recallGrade).toBe(3);
  });

  it('merges the same concept across sessions with the freshest assessment', () => {
    const merged = mergeTopicConcepts([
      concept({ sessionId: 's1', status: 'fuzzy', lastAssessedAt: '2026-12-01T00:00:00.000Z' }),
      concept({
        sessionId: 's2',
        status: 'internalized',
        questions: 1,
        lastAssessedAt: '2026-12-05T00:00:00.000Z',
        links: [{ target: 'Limit', relation: 'prerequisite', why: 'Needs limits.' }],
      }),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.status).toBe('internalized');
    expect(merged[0]?.questions).toBe(3);
    expect(merged[0]?.links).toHaveLength(1);
  });
});

describe('buildLearningTopics', () => {
  it('groups concepts by topic and attaches matching exercises', () => {
    const topics = buildLearningTopics(
      [
        concept({ nodeName: 'Derivative', status: 'fuzzy' }),
        concept({ nodeName: 'Integral', status: 'internalized', lastAssessedAt: '2026-12-04T00:00:00.000Z' }),
        concept({ sessionId: 's2', sessionTitle: 'Physics', nodeName: 'Momentum', status: 'blank' }),
      ],
      [
        exercise({ nodeName: 'Derivative', isResolved: false }),
        exercise({ nodeName: 'Integral', isResolved: true }),
        exercise({ sessionId: 's2', nodeName: 'Momentum', isResolved: false }),
      ],
      'Untitled topic',
    );
    expect(topics.map((topic) => topic.title)).toEqual(['Calculus', 'Physics']);
    const calculus = topics[0]!;
    expect(calculus.total).toBe(2);
    expect(calculus.mastered).toBe(1);
    expect(calculus.fuzzy).toBe(1);
    expect(calculus.masteryPercent).toBe(50);
    expect(calculus.openExercises).toBe(1);
    expect(calculus.totalExercises).toBe(2);
    expect(calculus.lastActivity).toBe('2026-12-04T00:00:00.000Z');
  });

  it('keeps an exercise-only concept as a topic card', () => {
    const topics = buildLearningTopics(
      [],
      [exercise({ sessionId: null, nodeName: 'Chain rule' })],
      'Untitled topic',
    );
    expect(topics).toHaveLength(1);
    expect(topics[0]?.title).toBe('Chain rule');
    expect(topics[0]?.nodes).toEqual([]);
    expect(topics[0]?.openExercises).toBe(1);
  });

  it('matches exercises by session or concept', () => {
    const topic = {
      sessionIds: ['s1'],
      conceptKeys: new Set(['derivative']),
    };
    expect(topicMatchesExercise(topic, { sessionId: 's1', nodeName: null })).toBe(true);
    expect(topicMatchesExercise(topic, { sessionId: null, nodeName: ' derivative ' })).toBe(true);
    expect(topicMatchesExercise(topic, { sessionId: 's2', nodeName: 'Limit' })).toBe(false);
  });
});