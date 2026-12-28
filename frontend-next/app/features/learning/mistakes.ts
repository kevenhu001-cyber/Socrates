import type { useLanguage } from '../../lib/language';

export type Mistake = {
  id: string;
  sessionId: string | null;
  nodeName: string | null;
  questionContent: string;
  userAnswer: string | null;
  correctAnswer: string | null;
  source: string | null;
  isResolved: boolean;
  isFavorite: boolean;
  collectedAt: string;
};
export type MistakeList = { items: Mistake[]; total: number; openTotal: number };

function countOr(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function normalizeMistakeList(data: Partial<MistakeList> | null | undefined): MistakeList {
  const items = Array.isArray(data?.items) ? data.items : [];
  return {
    items,
    total: countOr(data?.total, items.length),
    openTotal: countOr(data?.openTotal, items.filter((item) => !item.isResolved).length),
  };
}

export const mistakeKey = ['learning', 'mistakes'] as const;

/* One redo handoff shared by the exercise list and the exam result sheet so a
   wrong objective answer starts the same tutor retry from either surface. */
export function redoMistakeHandoff(t: Translate, item: Pick<Mistake, 'id' | 'questionContent'>) {
  return {
    redoMistakeId: item.id,
    prompt: t({
      en: 'Let me retry a previous mistake. Show the problem and wait for my answer — do not reveal the answer or solution steps before I try.',
      zh: '请带我重做一道之前的错题。先让我自己尝试，不要提前透露答案或解题步骤。',
    }),
    incognitoPrompt: t({
      en: `Let me retry this previous mistake:

${item.questionContent}

Wait for my answer — do not reveal the answer or solution steps before I try.`,
      zh: `请带我重做这道之前的错题：

${item.questionContent}

先让我自己尝试，不要提前透露答案或解题步骤。`,
    }),
  };
}

type Translate = ReturnType<typeof useLanguage>;

/* The review handoff prompt is shared verbatim between the learning center
   and the home review chip so both entries start the same tutor session. */
export function buildReviewPrompt(
  t: Translate,
  { weakNames = [], includeMistakesHint = false }: { weakNames?: string[]; includeMistakesHint?: boolean } = {},
): string {
  const focus =
    weakNames.length > 0
      ? t({
          en: `Start with the concepts I am least secure about: ${weakNames.join(', ')}.`,
          zh: `先从我比较薄弱的知识点开始：${weakNames.join('、')}。`,
        })
      : '';
  const mistakesHint = includeMistakesHint
    ? t({
        en: 'You may also fold in one of my open mistakes when it fits.',
        zh: '合适的话，也可以结合我待复习的错题。',
      })
    : '';
  return [
    t({
      en: 'Guide me through a focused review based on my learning records. Pick the single most useful thing to work on first, ask one question at a time, and wait for my answer. Do not reveal the answer or steps before I try. After each answer, briefly assess it and update my knowledge network with the new evidence.',
      zh: '请根据我的学习记录带我复习。先挑最需要巩固的一项，每次只问一个问题并等我作答，不要在我尝试前透露答案或解题步骤；每次回答后简要判断，并把新的证据更新到知识网络。',
    }),
    focus,
    mistakesHint,
  ]
    .filter(Boolean)
    .join(' ');
}
