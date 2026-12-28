/* Learning-center aggregation: turn the flat concept and exercise records
   into topic-shaped views the dashboard can show — focus topics with mastery,
   a mind map rooted at each topic, and the AI exercises that belong to it. */

export type TopicConcept = {
  sessionId?: string;
  sessionTitle?: string | null;
  nodeName: string | null;
  status: string;
  questions: number;
  confidenceScore: number;
  definition: string | null;
  systemNote: string | null;
  userNote: string | null;
  lastEvidence: string | null;
  lastAssessedAt?: string | null;
  lastReviewedAt?: string | null;
  recallGrade?: number | null;
  reviewSource?: { sessionId: string; name: string };
  verifiedCount?: number;
  links: Array<{ target: string; relation: string; why: string }>;
};

export type TopicExercise = {
  sessionId: string | null;
  nodeName: string | null;
  isResolved: boolean;
  collectedAt: string;
};

export type LearningTopic<T extends TopicConcept = TopicConcept> = {
  id: string;
  title: string;
  nodes: T[];
  sessionIds: string[];
  conceptKeys: Set<string>;
  total: number;
  mastered: number;
  fuzzy: number;
  blank: number;
  masteryPercent: number;
  openExercises: number;
  totalExercises: number;
  lastActivity: string | null;
};

function key(value: string | null | undefined) {
  return (value ?? '').trim().toLocaleLowerCase();
}

function timeOf(value: string | null | undefined) {
  if (!value) return 0;
  const time = Date.parse(value);
  return Number.isNaN(time) ? 0 : time;
}

/** Merge the same concept tracked in several tutor sessions.
 *  The freshest assessment represents the concept; counts and links are
 *  combined so the mind map never shows duplicate pills. */
export function mergeTopicConcepts<T extends TopicConcept>(nodes: readonly T[]): T[] {
  const merged = new Map<string, T>();
  const order: string[] = [];
  for (const node of nodes) {
    const name = key(node.nodeName);
    const id = name || `unnamed:${node.sessionId ?? ''}:${order.length}`;
    const existing = merged.get(id);
    if (!existing) {
      merged.set(id, { ...node, links: [...node.links] });
      order.push(id);
      continue;
    }
    const representative = timeOf(node.lastAssessedAt) >= timeOf(existing.lastAssessedAt) ? node : existing;
    const secondary = representative === node ? existing : node;
    const seen = new Set<string>();
    const links = [...representative.links, ...secondary.links].filter((link) => {
      if (key(link.target) === name) return false;
      const linkId = `${key(link.target)}→${key(link.relation)}`;
      if (seen.has(linkId)) return false;
      seen.add(linkId);
      return true;
    });
    // The latest assessment and the latest self-rating can belong to different sessions.
    const reviewed = timeOf(node.lastReviewedAt) >= timeOf(existing.lastReviewedAt) ? node : existing;
    merged.set(id, {
      ...representative,
      questions: (representative.questions ?? 0) + (secondary.questions ?? 0),
      verifiedCount: (representative.verifiedCount ?? 0) + (secondary.verifiedCount ?? 0),
      definition: representative.definition ?? secondary.definition,
      systemNote: representative.systemNote ?? secondary.systemNote,
      userNote: representative.userNote ?? secondary.userNote,
      lastEvidence: representative.lastEvidence ?? secondary.lastEvidence,
      lastReviewedAt: reviewed.lastReviewedAt ?? null,
      recallGrade: reviewed.recallGrade,
      reviewSource: reviewed.reviewSource ?? (reviewed.lastReviewedAt && reviewed.sessionId && reviewed.nodeName
        ? { sessionId: reviewed.sessionId, name: reviewed.nodeName }
        : undefined),
      links,
    });
  }
  return order.map((id) => merged.get(id)!);
}

export function topicMatchesExercise(
  topic: Pick<LearningTopic, 'sessionIds' | 'conceptKeys'>,
  exercise: Pick<TopicExercise, 'sessionId' | 'nodeName'>,
) {
  if (exercise.sessionId && topic.sessionIds.includes(exercise.sessionId)) return true;
  const concept = key(exercise.nodeName);
  return Boolean(concept && topic.conceptKeys.has(concept));
}

function activityOf(nodes: readonly TopicConcept[], exercises: readonly TopicExercise[]) {
  let latest = '';
  let latestTime = 0;
  const consider = (value: string | null | undefined) => {
    const time = timeOf(value);
    if (time > latestTime) {
      latestTime = time;
      latest = value ?? '';
    }
  };
  for (const node of nodes) consider(node.lastAssessedAt || node.lastReviewedAt);
  for (const exercise of exercises) consider(exercise.collectedAt);
  return latest || null;
}

function countsOf(nodes: readonly TopicConcept[]) {
  let mastered = 0;
  let fuzzy = 0;
  let blank = 0;
  for (const node of nodes) {
    if (node.status === 'internalized') mastered += 1;
    else if (node.status === 'fuzzy') fuzzy += 1;
    else blank += 1;
  }
  const total = nodes.length;
  return {
    total,
    mastered,
    fuzzy,
    blank,
    masteryPercent: total ? Math.round((mastered / total) * 100) : 0,
  };
}

/** Group concepts into topics by their tutor session title (falling back to the
 *  session id), then attach the exercises that belong to each topic. Exercises
 *  whose topic has no concepts yet still get a topic card so the dashboard
 *  never hides learning activity. */
export function buildLearningTopics<
  T extends TopicConcept,
  E extends TopicExercise,
>(nodes: readonly T[], exercises: readonly E[], fallbackTitle: string): LearningTopic<T>[] {
  type Bucket = {
    id: string;
    title: string;
    rawNodes: T[];
    sessionIds: Set<string>;
  };
  const buckets = new Map<string, Bucket>();
  for (const node of nodes) {
    const title = node.sessionTitle?.trim();
    const id = title ? `topic:${key(title)}` : `session:${node.sessionId ?? 'none'}`;
    const existing = buckets.get(id);
    if (existing) {
      existing.rawNodes.push(node);
      if (node.sessionId) existing.sessionIds.add(node.sessionId);
      if (!existing.title || existing.title === fallbackTitle) existing.title = title || existing.title;
    } else {
      buckets.set(id, {
        id,
        title: title || fallbackTitle,
        rawNodes: [node],
        sessionIds: new Set(node.sessionId ? [node.sessionId] : []),
      });
    }
  }

  const topics: LearningTopic<T>[] = [...buckets.values()].map((bucket) => {
    const merged = mergeTopicConcepts(bucket.rawNodes);
    const conceptKeys = new Set(
      merged.map((node) => key(node.nodeName)).filter((value): value is string => Boolean(value)),
    );
    const topicBase = {
      sessionIds: [...bucket.sessionIds],
      conceptKeys,
    };
    const matched = exercises.filter((exercise) => topicMatchesExercise(topicBase, exercise));
    return {
      id: bucket.id,
      title: bucket.title,
      nodes: merged,
      ...topicBase,
      ...countsOf(merged),
      openExercises: matched.filter((exercise) => !exercise.isResolved).length,
      totalExercises: matched.length,
      lastActivity: activityOf(merged, matched),
    };
  });

  /* Exercise-only topics: a learner may have collected mistakes before the
     tutor wrote any concepts, or studied outside a tracked session. */
  const unmatched = exercises.filter(
    (exercise) => !topics.some((topic) => topicMatchesExercise(topic, exercise)),
  );
  const exerciseBuckets = new Map<string, { title: string; exercises: E[]; sessionIds: Set<string> }>();
  for (const exercise of unmatched) {
    const concept = exercise.nodeName?.trim();
    const title = concept || fallbackTitle;
    const id = concept ? `concept:${key(concept)}` : `session:${exercise.sessionId ?? 'none'}`;
    const existing = exerciseBuckets.get(id);
    if (existing) {
      existing.exercises.push(exercise);
      if (exercise.sessionId) existing.sessionIds.add(exercise.sessionId);
    } else {
      exerciseBuckets.set(id, {
        title,
        exercises: [exercise],
        sessionIds: new Set(exercise.sessionId ? [exercise.sessionId] : []),
      });
    }
  }
  for (const [id, bucket] of exerciseBuckets) {
    const conceptKeys = new Set(
      bucket.exercises
        .map((exercise) => key(exercise.nodeName))
        .filter((value): value is string => Boolean(value)),
    );
    topics.push({
      id,
      title: bucket.title,
      nodes: [],
      sessionIds: [...bucket.sessionIds],
      conceptKeys,
      ...countsOf([]),
      openExercises: bucket.exercises.filter((exercise) => !exercise.isResolved).length,
      totalExercises: bucket.exercises.length,
      lastActivity: activityOf([], bucket.exercises),
    });
  }

  return topics.sort(
    (left, right) =>
      right.openExercises - left.openExercises ||
      right.fuzzy + right.blank - (left.fuzzy + left.blank) ||
      timeOf(right.lastActivity) - timeOf(left.lastActivity),
  );
}