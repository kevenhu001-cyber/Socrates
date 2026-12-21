import { Alert, Button, Menu, Modal } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, apiLegacy } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { useAccount } from '../auth/session';
import { useChatOptions } from '../chat/models';
import { RichText } from '../chat/RichText';
import { IconButton } from '../../ui/IconButton';
import {
  AlertIcon,
  BulbIcon,
  ChatIcon,
  ChevronDownIcon,
  DiagramIcon,
  EllipsisIcon,
  LearningIcon,
  MemoryIcon,
  ResearchIcon,
  StarFilledIcon,
  StarIcon,
  TrashIcon,
} from '../../ui/icons';
import { DirectoryRowsSkeleton } from '../workspace/DirectoryFrame';
import styles from './learning.module.css';
import { TopicMindMap, type TopicMindMapNode } from './TopicMindMap';
import { findBlindSpots } from './blindSpots';
import {
  buildLearningTopics,
  mergeTopicConcepts,
  topicMatchesExercise,
  type TopicConcept,
} from './learningTopics';

type Mistake = {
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
type KnowledgeNode = TopicConcept & {
  sessionId: string;
  sessionTitle: string | null;
  evidenceMessageId?: string | null;
  nodeIndex: number;
  confidenceScore: number;
  definition: string | null;
  lastEvidence: string | null;
  lastAssessedAt: string | null;
  lastReviewedAt: string | null;
  links: Array<{ target: string; relation: string; why: string }>;
  systemNote: string | null;
  userNote: string | null;
};
type MistakeList = { items: Mistake[]; total: number };
type KnowledgeList = {
  items: KnowledgeNode[];
  summary: { total: number; fuzzy: number; internalized: number; blank: number };
};

function countOr(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function normalizeMistakeList(data: Partial<MistakeList> | null | undefined): MistakeList {
  const items = Array.isArray(data?.items) ? data.items : [];
  return { items, total: countOr(data?.total, items.length) };
}

function normalizeKnowledgeList(data: Partial<KnowledgeList> | null | undefined): KnowledgeList {
  const items = Array.isArray(data?.items) ? data.items : [];
  const summary = data?.summary;
  return {
    items,
    summary: {
      total: countOr(summary?.total, items.length),
      fuzzy: countOr(summary?.fuzzy),
      internalized: countOr(summary?.internalized),
      blank: countOr(summary?.blank),
    },
  };
}

const mistakeKey = ['learning', 'mistakes'] as const;
const knowledgeKey = ['learning', 'knowledge'] as const;

/* One status vocabulary across the whole learning surface. */
function useStatusStrings() {
  const t = useLanguage();
  return useMemo(
    () => ({
      internalized: t({ en: 'Mastered', zh: '已掌握' }),
      fuzzy: t({ en: 'Developing', zh: '待巩固' }),
      blank: t({ en: 'Not assessed', zh: '未评估' }),
    }),
    [t],
  );
}

function statusBand(item: TopicConcept) {
  return item.status === 'fuzzy' ? 0 : item.status === 'blank' ? 1 : 2;
}

/* The learning center is a dashboard, not a second chat: it presents the
   learner's focus topics, a topic-rooted mind map and the AI-generated
   exercises collected from tutor conversations. Actions that need the tutor
   hand off to the main chat with a prepared prompt. */
export default function LearningPage() {
  const t = useLanguage();
  const status = useStatusStrings();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const account = useAccount();
  const setMode = useChatOptions((state) => state.setMode);
  const [explanation, setExplanation] = useState<TopicMindMapNode | null>(null);
  const explanationButton = useRef<HTMLButtonElement | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Mistake | null>(null);
  const [openAnswers, setOpenAnswers] = useState<ReadonlySet<string>>(() => new Set());
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [showAllExercises, setShowAllExercises] = useState(false);

  const evidence = useQuery({
    queryKey: [
      'tutor-explanation',
      account.data?.id,
      explanation?.sessionId,
      explanation?.evidenceMessageId,
    ],
    queryFn: async () => {
      const id = encodeURIComponent(explanation!.evidenceMessageId!);
      const session = encodeURIComponent(explanation!.sessionId!);
      const page = await api<{ messages: { rawText?: string }[] }>(
        `/api/v2/sessions/${session}/messages?evidenceMessageId=${id}`,
      );
      return page.messages[0]?.rawText ?? '';
    },
    enabled: Boolean(account.data && explanation?.evidenceMessageId && explanation.sessionId),
    retry: false,
    gcTime: 0,
  });

  const mistakes = useQuery({
    queryKey: mistakeKey,
    queryFn: async ({ signal }) =>
      normalizeMistakeList(
        await apiLegacy<Partial<MistakeList>>('/api/mistakes?limit=200', { signal }),
      ),
    enabled: Boolean(account.data),
  });
  const knowledge = useQuery({
    queryKey: knowledgeKey,
    queryFn: async ({ signal }) =>
      normalizeKnowledgeList(
        await apiLegacy<Partial<KnowledgeList>>('/api/knowledge-boundary', { signal }),
      ),
    enabled: Boolean(account.data),
  });
  const setFavorite = useMutation({
    mutationFn: ({ id, isFavorite }: { id: string; isFavorite: boolean }) =>
      apiLegacy<Mistake>(`/api/mistakes/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ isFavorite }),
      }),
    onMutate: async ({ id, isFavorite }) => {
      await queryClient.cancelQueries({ queryKey: mistakeKey });
      const previous = queryClient.getQueryData<MistakeList>(mistakeKey);
      queryClient.setQueryData<MistakeList>(mistakeKey, (current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) =>
                item.id === id ? { ...item, isFavorite } : item,
              ),
            }
          : current,
      );
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(mistakeKey, context.previous);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: mistakeKey });
    },
  });
  const deleteMistake = useMutation({
    mutationFn: (id: string) =>
      apiLegacy<{ deleted: number }>(`/api/mistakes/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: mistakeKey });
    },
  });

  const mistakeItems = useMemo(() => mistakes.data?.items ?? [], [mistakes.data?.items]);
  const knowledgeItems = useMemo(() => knowledge.data?.items ?? [], [knowledge.data?.items]);
  const mergedKnowledge = useMemo(() => mergeTopicConcepts(knowledgeItems), [knowledgeItems]);
  const sortedKnowledge = useMemo(
    () => [...mergedKnowledge].sort((a, b) => statusBand(a) - statusBand(b)),
    [mergedKnowledge],
  );
  const weakTopics = useMemo(
    () =>
      sortedKnowledge
        .filter((item) => item.status !== 'internalized' && item.nodeName?.trim())
        .sort((a, b) => a.confidenceScore - b.confidenceScore),
    [sortedKnowledge],
  );
  const openMistakes = useMemo(
    () => mistakeItems.filter((item) => !item.isResolved),
    [mistakeItems],
  );
  const blindSpots = useMemo(
    () => findBlindSpots(knowledgeItems, mistakeItems),
    [knowledgeItems, mistakeItems],
  );
  const fallbackTopic = t({ en: 'General study', zh: '综合学习' });
  const topics = useMemo(
    () => buildLearningTopics(knowledgeItems, mistakeItems, fallbackTopic),
    [knowledgeItems, mistakeItems, fallbackTopic],
  );
  const selectedTopic = useMemo(
    () => topics.find((topic) => topic.id === selectedTopicId) ?? topics[0] ?? null,
    [topics, selectedTopicId],
  );
  const topicExercises = useMemo(
    () =>
      selectedTopic
        ? mistakeItems.filter((item) => topicMatchesExercise(selectedTopic, item))
        : [],
    [mistakeItems, selectedTopic],
  );
  const visibleExercises = showAllExercises || !selectedTopic ? mistakeItems : topicExercises;
  const conceptSummary = useMemo(() => {
    const mastered = mergedKnowledge.filter((node) => node.status === 'internalized').length;
    const fuzzy = mergedKnowledge.filter((node) => node.status === 'fuzzy').length;
    const blank = mergedKnowledge.length - mastered - fuzzy;
    return {
      total: mergedKnowledge.length,
      mastered,
      fuzzy,
      blank,
      percent: mergedKnowledge.length ? Math.round((mastered / mergedKnowledge.length) * 100) : 0,
    };
  }, [mergedKnowledge]);

  const loading = account.isPending || mistakes.isPending || knowledge.isPending;
  const loadError = mistakes.error || knowledge.error;
  const hasLearningActivity = topics.length > 0 || mistakeItems.length > 0;
  const featuredWeak = weakTopics[0] ?? null;
  const featuredWeakName = featuredWeak?.nodeName?.trim() || null;
  const nextStepDescription = featuredWeakName
    ? t({
        en: `Start with “${featuredWeakName}” — it is your least secure concept right now. AI will ask one question at a time and update your map as you answer.`,
        zh: `建议先从「${featuredWeakName}」开始——它是你当前最需要巩固的知识点。AI 会一次只问一个问题，并根据回答更新你的知识网络。`,
      })
    : openMistakes.length > 0
      ? t({
          en: 'Retry one open mistake with AI. You answer first; the explanation comes only after your attempt.',
          zh: '建议先和 AI 重做一道待复习错题。你先作答，讲解只会在尝试之后出现。',
        })
      : hasLearningActivity
        ? t({
            en: 'Your reviewed concepts are stable. Use a Feynman challenge to test whether you can explain them simply.',
            zh: '你已复习的内容比较稳定。可以用费曼挑战检验自己能否把它们简单讲清楚。',
          })
        : t({
            en: 'Learn with Socrates once, and AI will turn the conversation into topics, a concept map and exercises here.',
            zh: '先和 Socrates 学习一次，AI 会把对话整理成这里的主题、思维导图和习题。',
          });
  const summaryText =
    topics.length === 0 && mistakeItems.length === 0
      ? t({ en: 'No learning records yet', zh: '还没有学习记录' })
      : t({
          en: `${topics.length} topic${topics.length === 1 ? '' : 's'} · ${conceptSummary.mastered}/${conceptSummary.total} concepts mastered · ${openMistakes.length} to review`,
          zh: `${topics.length} 个主题 · 已掌握 ${conceptSummary.mastered}/${conceptSummary.total} 个知识点 · ${openMistakes.length} 道待复习`,
        });

  const startAi = (
    prompt: string,
    extra?: { redoMistakeId?: string; incognitoPrompt?: string },
  ) => {
    setMode('tutor');
    void navigate('/', {
      state: {
        composePrompt: prompt,
        composeSend: true,
        ...(extra?.incognitoPrompt ? { incognitoComposePrompt: extra.incognitoPrompt } : {}),
        ...(extra?.redoMistakeId ? { redoMistakeId: extra.redoMistakeId } : {}),
      },
    });
  };

  const startReview = () => {
    const names = weakTopics
      .map((item) => item.nodeName?.trim())
      .filter((name): name is string => Boolean(name))
      .slice(0, 3);
    const focus =
      names.length > 0
        ? t({
            en: `Start with the concepts I am least secure about: ${names.join(', ')}.`,
            zh: `先从我比较薄弱的知识点开始：${names.join('、')}。`,
          })
        : '';
    const mistakesHint =
      openMistakes.length > 0
        ? t({
            en: 'You may also fold in one of my open mistakes when it fits.',
            zh: '合适的话，也可以结合我待复习的错题。',
          })
        : '';
    startAi(
      [
        t({
          en: 'Guide me through a focused review based on my learning records. Pick the single most useful thing to work on first, ask one question at a time, and wait for my answer. Do not reveal the answer or steps before I try. After each answer, briefly assess it and update my knowledge network with the new evidence.',
          zh: '请根据我的学习记录带我复习。先挑最需要巩固的一项，每次只问一个问题并等我作答，不要在我尝试前透露答案或解题步骤；每次回答后简要判断，并把新的证据更新到知识网络。',
        }),
        focus,
        mistakesHint,
      ]
        .filter(Boolean)
        .join(' '),
    );
  };

  const startFeynman = () => {
    startAi(
      t({
        en: 'Give me a Feynman challenge. Pick one concept from my knowledge network that needs strengthening and ask me to explain it in my own words. Act as a curious beginner: ask one specific follow-up question at a time for three rounds, including a counterexample or a new situation once. Do not explain it for me. At the end, point out what I explained well, correct any misconception, and ask me to explain it more simply.',
        zh: '对我做一次费曼挑战：从我最需要巩固的知识点里挑一个，让我用自己的话讲给你听。你扮演好奇的初学者，每次只追问一个具体问题，共三轮，其中一次用反例或新情境检验；不要替我讲解。最后指出我讲清楚的地方，纠正误解，并让我用更简单的话再讲一遍。',
      }),
    );
  };

  const startBlindSpots = () => {
    const names = blindSpots
      .map((spot) => spot.node.nodeName?.trim())
      .filter((name): name is string => Boolean(name))
      .slice(0, 5);
    startAi(
      names.length > 0
        ? t({
            en: `Check my possible blind spots from my learning records: ${names.join(', ')}. For each, judge whether my confidence is hiding a misconception, then start with one concrete question about the most likely gap. Wait for my answer before explaining, and update my knowledge network with what you find.`,
            zh: `请根据我的学习记录帮我检查这些可能的盲区：${names.join('、')}。判断我的自信是否掩盖了误解，并从最可能的一个开始提出一个具体问题。等我回答后再讲解，并把发现的证据更新到知识网络。`,
          })
        : t({
            en: 'Find my most likely blind spots from my knowledge network and ask one concrete question about the largest gap. Wait for my answer before explaining, then update my knowledge network with the evidence.',
            zh: '请根据我的知识网络找出我最可能存在的理解盲区，围绕最大的缺口先提出一个具体问题。等我回答后再讲解，并把新的证据更新到知识网络。',
          }),
    );
  };

  const startRecall = () => {
    startAi(
      t({
        en: 'Run an active recall check on my weakest concepts. Ask one short question at a time, wait for my answer, then briefly say what it shows and continue. Focus on ideas that are still developing or not assessed yet.',
        zh: '请对我最薄弱的知识点做一次主动回忆检查。每次只问一个简短的问题，等我回答后，简要说明这反映了什么再继续。重点放在待巩固和尚未评估的概念上。',
      }),
    );
  };

  const startNewExercises = () => {
    const names = weakTopics
      .map((item) => item.nodeName?.trim())
      .filter((name): name is string => Boolean(name))
      .slice(0, 3);
    startAi(
      names.length > 0
        ? t({
            en: `Generate a few new exercises around the concepts I most need to strengthen: ${names.join(', ')}. Give me one question at a time, wait for my answer before judging it, do not reveal the answer in advance, and update my knowledge network with the new evidence.`,
            zh: `请围绕我最需要巩固的知识点（${names.join('、')}）为我生成几道新习题。每次只给一道题，等我作答后再判断和讲解，不要提前透露答案，并把新的学习证据更新到知识网络。`,
          })
        : t({
            en: 'Generate a few progressive exercises for me based on my learning profile. Give me one question at a time, wait for my answer before judging it, do not reveal the answer in advance, and update my knowledge network with the new evidence.',
            zh: '请根据我的学习情况为我生成几道循序渐进的习题。每次只给一道题，等我作答后再判断和讲解，不要提前透露答案，并把新的学习证据更新到知识网络。',
          }),
    );
  };

  const startTopicStudy = (title: string) => {
    startAi(
      t({
        en: `Continue teaching me the topic “${title}”. Pick the most important thing to work on, and update my knowledge network with new concepts and relationships as we go.`,
        zh: `请围绕主题「${title}」继续带我学习。先挑最值得推进的内容，并把新的概念和关联补充到我的知识网络。`,
      }),
    );
  };

  const practiceKnowledgeNode = (node: TopicMindMapNode) => {
    const concept = node.nodeName || t({ en: 'this concept', zh: '这个知识点' });
    const statusLabel =
      node.status === 'internalized'
        ? status.internalized
        : node.status === 'fuzzy'
          ? status.fuzzy
          : status.blank;
    startAi(
      t({
        en: `Give me a focused practice round on “${concept}”. My current level is ${statusLabel} (${node.confidenceScore}/5). Choose a suitable difficulty, ask one question at a time, and do not reveal the answer before I try. After each answer, briefly assess it and update my knowledge network with new evidence.`,
        zh: `请围绕知识点「${concept}」带我进行针对性练习。我目前的掌握情况是${statusLabel}（${node.confidenceScore}/5）。请选择合适的难度，每次只问一个问题，不要在我尝试前透露答案；收到回答后简要判断，并把新证据更新到知识网络。`,
      }),
    );
  };

  const redoExercise = (item: Mistake) => {
    startAi(
      t({
        en: 'Let me retry a previous mistake. Show the problem and wait for my answer — do not reveal the answer or solution steps before I try.',
        zh: '请带我重做一道之前的错题。先让我自己尝试，不要提前透露答案或解题步骤。',
      }),
      {
        redoMistakeId: item.id,
        incognitoPrompt: t({
          en: `Let me retry this previous mistake:\n\n${item.questionContent}\n\nWait for my answer — do not reveal the answer or solution steps before I try.`,
          zh: `请带我重做这道之前的错题：\n\n${item.questionContent}\n\n先让我自己尝试，不要提前透露答案或解题步骤。`,
        }),
      },
    );
  };

  const startSuggestedNextStep = () => {
    if (!featuredWeakName && openMistakes[0]) {
      redoExercise(openMistakes[0]);
      return;
    }
    startReview();
  };

  const toggleAnswer = (id: string) => {
    setOpenAnswers((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const sourceLabel = (source: string | null) =>
    source === 'practice'
      ? t({ en: 'AI practice', zh: 'AI 练习' })
      : source === 'manual'
        ? t({ en: 'Added manually', zh: '手动收录' })
        : t({ en: 'AI quiz', zh: 'AI 测验' });

  if (!account.data && !account.isPending)
    return (
      <div className={styles.guest}>
        <GuestEmpty
          icon={<LearningIcon size={24} />}
          title={t({ en: 'Sign in to view your learning data', zh: '登录后查看学习数据' })}
          description={t({
            en: 'Mistakes and knowledge notes are saved to your account.',
            zh: '错题与知识笔记会保存在你的账户中。',
          })}
          action={
            <Button
              component={Link}
              to={`/sign-in?next=${encodeURIComponent('/learning')}`}
              radius="xl"
            >
              {t({ en: 'Sign in', zh: '登录' })}
            </Button>
          }
        />
      </div>
    );

  const topicLabel = selectedTopic?.title || fallbackTopic;
  
  return (
    <div className={styles.page}>
      <div className={styles.scroll}>
        <div className={styles.inner}>
          <header className={styles.header}>
            <div className={styles.headerText}>
              <h1 className={styles.title}>{t({ en: 'Learning', zh: '学习中心' })}</h1>
              <p className={styles.subtitle}>{summaryText}</p>
            </div>
          </header>

          {loadError && (
            <Alert color="red" variant="light" icon={<AlertIcon size={18} />}>
              <div className={styles.alertBody}>
                <span>
                  {loadError instanceof Error
                    ? loadError.message
                    : t({ en: 'Could not load learning data.', zh: '无法加载学习数据。' })}
                </span>
                <Button
                  variant="light"
                  size="compact-sm"
                  onClick={() => {
                    void mistakes.refetch();
                    void knowledge.refetch();
                  }}
                >
                  {t({ en: 'Retry', zh: '重试' })}
                </Button>
              </div>
            </Alert>
          )}

          {loading ? (
            <DirectoryRowsSkeleton
              rows={6}
              label={t({ en: 'Loading learning data', zh: '正在加载学习数据' })}
            />
          ) : (
            <>
              {hasLearningActivity && (
                <section
                  className={styles.overview}
                  aria-label={t({ en: 'Learning overview', zh: '学习概览' })}
                >
                  <div className={styles.nextStep}>
                    <h2 className={styles.overviewTitle}>
                      {t({ en: 'Suggested next step', zh: '建议的下一步' })}
                    </h2>
                    <p className={styles.nextStepText}>{nextStepDescription}</p>
                    <div className={styles.learningActions}>
                      {(openMistakes.length > 0 || weakTopics.length > 0) && (
                        <button
                          type="button"
                          className={styles.primaryAction}
                          onClick={startSuggestedNextStep}
                        >
                          {t({ en: 'Review with AI', zh: '让 AI 带我复习' })}
                        </button>
                      )}
                      <button type="button" className={styles.quietAction} onClick={startFeynman}>
                        <BulbIcon size={16} />
                        {t({ en: 'Feynman challenge', zh: '费曼挑战' })}
                      </button>
                      <button type="button" className={styles.quietAction} onClick={startBlindSpots}>
                        <ResearchIcon size={16} />
                        {t({ en: 'Blind spots', zh: '盲区诊断' })}
                        {blindSpots.length > 0 && (
                          <span className={styles.actionCount}>{blindSpots.length}</span>
                        )}
                      </button>
                      <button type="button" className={styles.quietAction} onClick={startRecall}>
                        <MemoryIcon size={16} />
                        {t({ en: 'Active recall', zh: '主动回忆' })}
                      </button>
                      <button type="button" className={styles.quietAction} onClick={startNewExercises}>
                        <LearningIcon size={16} />
                        {t({ en: 'New AI exercises', zh: 'AI 出新题' })}
                      </button>
                    </div>
                  </div>
                  <div className={styles.metrics} aria-label={t({ en: 'Learning metrics', zh: '学习指标' })}>
                    <div className={styles.metric}>
                      <span className={styles.metricValue}>{conceptSummary.percent}%</span>
                      <span className={styles.metricLabel}>
                        {t({ en: 'Concept mastery', zh: '概念掌握度' })}
                      </span>
                      <span className={styles.metricTrack} aria-hidden="true">
                        <span style={{ width: `${conceptSummary.percent}%` }} />
                      </span>
                    </div>
                    <div className={styles.metric}>
                      <span className={styles.metricValue}>{openMistakes.length}</span>
                      <span className={styles.metricLabel}>
                        {t({ en: 'Exercises to review', zh: '待复习习题' })}
                      </span>
                    </div>
                    <div className={styles.metric}>
                      <span className={styles.metricValue}>{topics.length}</span>
                      <span className={styles.metricLabel}>
                        {t({ en: 'Focus topics', zh: '关注主题' })}
                      </span>
                    </div>
                  </div>
                </section>
              )}

              <section
                className={styles.topicSection}
                aria-label={t({ en: 'Focus topics', zh: '关注的主题' })}
              >
                <div className={styles.sectionHead}>
                  <h2 className={styles.sectionTitle}>
                    {t({ en: 'Focus topics', zh: '关注的主题' })}
                    {topics.length > 0 && <span className={styles.count}>{topics.length}</span>}
                  </h2>
                  <p className={styles.sectionDescription}>
                    {t({
                      en: 'AI groups what you study into topics and keeps the weakest ones close.',
                      zh: 'AI 会把你的学习内容整理成主题，并把最需要巩固的部分放在前面。',
                    })}
                  </p>
                </div>
                {topics.length > 0 ? (
                  <div className={styles.topicGrid}>
                    {topics.map((topic) => {
                      const active = topic.id === selectedTopic?.id;
                      return (
                        <button
                          key={topic.id}
                          type="button"
                          className={styles.topicCard}
                          data-active={active || undefined}
                          aria-pressed={active}
                          title={topic.title}
                          onClick={() => {
                            setSelectedTopicId(topic.id);
                            setShowAllExercises(false);
                          }}
                        >
                          <span className={styles.topicCardTop}>
                            <span className={styles.topicCardTitle}>
                              <RichText inline text={topic.title} />
                            </span>
                            <span className={styles.topicCardPercent}>{topic.masteryPercent}%</span>
                          </span>
                          <span className={styles.topicMasteryTrack} aria-hidden="true">
                            <span style={{ width: `${topic.masteryPercent}%` }} />
                          </span>
                          <span className={styles.topicCardMeta}>
                            {t({
                              en: `${topic.total} concepts · ${topic.openExercises} to review`,
                              zh: `${topic.total} 个知识点 · ${topic.openExercises} 道待复习`,
                            })}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className={styles.emptyBox}>
                    <LearningIcon size={20} aria-hidden="true" />
                    <div className={styles.emptyText}>
                      <strong>{t({ en: 'No focus topics yet', zh: '还没有关注的主题' })}</strong>
                      <span>
                        {t({
                          en: 'When you learn with Socrates, AI organizes your topics and concepts here.',
                          zh: '在对话中学习后，AI 会自动整理你的主题和概念图。',
                        })}
                      </span>
                    </div>
                    <Button component={Link} to="/" variant="light" size="compact-sm">
                      {t({ en: 'Start in chat', zh: '去对话开始' })}
                    </Button>
                  </div>
                )}
              </section>

              <section
                className={styles.mapSection}
                aria-label={t({ en: 'Topic mind map', zh: '主题思维导图' })}
              >
                <div className={styles.sectionHead}>
                  <h2 className={styles.sectionTitle}>
                    <DiagramIcon size={18} />
                    {t({ en: 'Topic mind map', zh: '主题思维导图' })}
                  </h2>
                  <p className={styles.sectionDescription}>
                    {t({
                      en: 'Select a concept to inspect its definition, evidence and relationships.',
                      zh: '选择一个知识点，查看它的定义、学习依据和概念关联。',
                    })}
                  </p>
                </div>
                {selectedTopic && selectedTopic.nodes.length > 0 ? (
                  <TopicMindMap
                    key={selectedTopic.id}
                    title={selectedTopic.title}
                    nodes={selectedTopic.nodes}
                    onPractice={practiceKnowledgeNode}
                    onEvidence={(node, button) => {
                      explanationButton.current = button;
                      setExplanation(node);
                    }}
                  />
                ) : (
                  <div className={styles.emptyBox}>
                    <MemoryIcon size={20} aria-hidden="true" />
                    <div className={styles.emptyText}>
                      <strong>
                        {selectedTopic
                          ? t({
                              en: `No mind map for “${selectedTopic.title}” yet`,
                              zh: `「${selectedTopic.title}」还没有思维导图`,
                            })
                          : t({ en: 'No mind map yet', zh: '还没有思维导图' })}
                      </strong>
                      <span>
                        {t({
                          en: 'Study this topic with AI and its concepts will appear here.',
                          zh: '和 AI 学习这个主题后，这里会自动生成概念图。',
                        })}
                      </span>
                    </div>
                    {selectedTopic && (
                      <Button
                        variant="light"
                        size="compact-sm"
                        onClick={() => startTopicStudy(selectedTopic.title)}
                      >
                        {t({ en: 'Study with AI', zh: '和 AI 学习' })}
                      </Button>
                    )}
                  </div>
                )}
              </section>

              <section
                className={styles.section}
                aria-label={t({ en: 'AI generated exercises', zh: 'AI 生成的习题' })}
              >
                <div className={styles.exerciseHead}>
                  <h2 className={styles.sectionTitle}>
                    {t({ en: 'AI exercises', zh: 'AI 习题' })}
                    {mistakeItems.length > 0 && (
                      <span className={styles.count}>{mistakeItems.length}</span>
                    )}
                  </h2>
                  {mistakeItems.length > 0 && (
                    <div
                      className={styles.exerciseFilter}
                      role="group"
                      aria-label={t({ en: 'Exercise filter', zh: '习题筛选' })}
                    >
                      {selectedTopic && (
                        <button
                          type="button"
                          className={styles.filterButton}
                          aria-pressed={!showAllExercises}
                          title={topicLabel}
                          onClick={() => setShowAllExercises(false)}
                        >
                          {t({
                            en: `This topic · ${topicExercises.length}`,
                            zh: `当前主题 · ${topicExercises.length}`,
                          })}
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.filterButton}
                        aria-pressed={showAllExercises || !selectedTopic}
                        onClick={() => setShowAllExercises(true)}
                      >
                        {t({
                          en: `All · ${mistakeItems.length}`,
                          zh: `全部 · ${mistakeItems.length}`,
                        })}
                      </button>
                    </div>
                  )}
                </div>

                {visibleExercises.length > 0 ? (
                  <div className={styles.exerciseList}>
                    {visibleExercises.map((item) => {
                      const expanded = openAnswers.has(item.id);
                      return (
                        <article
                          key={item.id}
                          className={styles.exerciseRow}
                          data-resolved={item.isResolved || undefined}
                        >
                          <div className={styles.question}>
                            <RichText text={item.questionContent} />
                          </div>
                          {expanded && (
                            <div className={styles.answerPanel} aria-live="polite">
                              {item.userAnswer && (
                                <div className={styles.answerRow}>
                                  <span className={styles.answerLabel}>
                                    {t({ en: 'My answer', zh: '我的作答' })}
                                  </span>
                                  <div className={styles.answerText}>
                                    <RichText text={item.userAnswer} />
                                  </div>
                                </div>
                              )}
                              {item.correctAnswer ? (
                                <div className={styles.answerRow}>
                                  <span className={styles.answerLabel}>
                                    {t({ en: 'Reference answer', zh: '参考答案' })}
                                  </span>
                                  <div className={styles.answerText}>
                                    <RichText text={item.correctAnswer} />
                                  </div>
                                </div>
                              ) : (
                                <p className={styles.answerMissing}>
                                  {t({
                                    en: 'No reference answer was saved for this exercise.',
                                    zh: '这道习题没有保存参考答案。',
                                  })}
                                </p>
                              )}
                            </div>
                          )}
                          <div className={styles.exerciseFoot}>
                            <span className={styles.exerciseMetaText}>
                              {sourceLabel(item.source)}
                              {item.nodeName && (
                                <>
                                  {' · '}
                                  <RichText inline text={item.nodeName} />
                                </>
                              )}
                              {' · '}
                              {item.isResolved
                                ? t({ en: 'Reviewed', zh: '已复习' })
                                : t({ en: 'To review', zh: '待复习' })}
                            </span>
                            <div className={styles.exerciseActions}>
                              <button
                                type="button"
                                className={styles.answerToggle}
                                aria-expanded={expanded}
                                onClick={() => toggleAnswer(item.id)}
                              >
                                {expanded
                                  ? t({ en: 'Hide answer', zh: '收起答案' })
                                  : t({ en: 'Show answer', zh: '查看答案' })}
                                <ChevronDownIcon size={14} data-open={expanded || undefined} />
                              </button>
                              <button
                                type="button"
                                className={styles.askButton}
                                onClick={() => redoExercise(item)}
                              >
                                {t({ en: 'Redo with AI', zh: '和 AI 重做' })}
                              </button>
                              <IconButton
                                compact
                                className={styles.rowIcon}
                                aria-label={
                                  item.isFavorite
                                    ? t({ en: 'Remove from favorites', zh: '取消收藏' })
                                    : t({ en: 'Add to favorites', zh: '加入收藏' })
                                }
                                aria-pressed={item.isFavorite}
                                onClick={() =>
                                  setFavorite.mutate({
                                    id: item.id,
                                    isFavorite: !item.isFavorite,
                                  })
                                }
                              >
                                {item.isFavorite ? (
                                  <StarFilledIcon size={16} />
                                ) : (
                                  <StarIcon size={16} />
                                )}
                              </IconButton>
                              <Menu position="bottom-end" width={200}>
                                <Menu.Target>
                                  <IconButton
                                    compact
                                    className={styles.rowIcon}
                                    aria-label={t({
                                      en: 'More exercise actions',
                                      zh: '更多习题操作',
                                    })}
                                  >
                                    <EllipsisIcon size={16} />
                                  </IconButton>
                                </Menu.Target>
                                <Menu.Dropdown>
                                  {item.sessionId && (
                                    <Menu.Item
                                      component={Link}
                                      to={`/chat/${encodeURIComponent(item.sessionId)}`}
                                      leftSection={<ChatIcon size={16} />}
                                    >
                                      {t({ en: 'Open conversation', zh: '打开对话' })}
                                    </Menu.Item>
                                  )}
                                  <Menu.Item
                                    color="red"
                                    leftSection={<TrashIcon size={16} />}
                                    onClick={() => setDeleteTarget(item)}
                                  >
                                    {t({ en: 'Delete', zh: '删除' })}
                                  </Menu.Item>
                                </Menu.Dropdown>
                              </Menu>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className={styles.emptyBox}>
                    <LearningIcon size={20} aria-hidden="true" />
                    <div className={styles.emptyText}>
                      <strong>
                        {selectedTopic && !showAllExercises && mistakeItems.length > 0
                          ? t({
                              en: `No exercises for “${selectedTopic.title}” yet`,
                              zh: `「${selectedTopic.title}」下还没有 AI 习题`,
                            })
                          : t({ en: 'No AI exercises yet', zh: '还没有 AI 习题' })}
                      </strong>
                      <span>
                        {t({
                          en: 'Ask the tutor to quiz you, or generate new exercises from your weakest concepts.',
                          zh: '在对话中让导师出题，或让 AI 围绕薄弱知识点生成新习题。',
                        })}
                      </span>
                    </div>
                    {selectedTopic && !showAllExercises && mistakeItems.length > 0 ? (
                      <Button
                        variant="light"
                        size="compact-sm"
                        onClick={() => setShowAllExercises(true)}
                      >
                        {t({ en: 'Show all', zh: '查看全部' })}
                      </Button>
                    ) : (
                      <Button variant="light" size="compact-sm" onClick={startNewExercises}>
                        {t({ en: 'Generate with AI', zh: '让 AI 出题' })}
                      </Button>
                    )}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>

      <Modal
        opened={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleteMistake.isPending) setDeleteTarget(null);
        }}
        centered
        title={t({ en: 'Delete this exercise?', zh: '删除这道习题？' })}
      >
        <div className={styles.modalBody}>
          <p>
            {t({
              en: 'It will be permanently removed from your mistake book.',
              zh: '它将从错题本中永久删除。',
            })}
          </p>
          {deleteMistake.error && (
            <Alert color="red" role="alert">
              {t({ en: 'Could not delete the exercise. Try again.', zh: '删除失败，请重试。' })}
            </Alert>
          )}
          <div className={styles.modalActions}>
            <Button
              variant="subtle"
              color="gray"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteMistake.isPending}
            >
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button
              color="red"
              leftSection={<TrashIcon size={16} />}
              loading={deleteMistake.isPending}
              onClick={() => deleteTarget && deleteMistake.mutate(deleteTarget.id)}
            >
              {t({ en: 'Delete', zh: '删除' })}
            </Button>
          </div>
        </div>
      </Modal>
      <Modal
        opened={Boolean(explanation)}
        onClose={() => setExplanation(null)}
        title={t({ en: 'Previous explanation', zh: '原解释' })}
        onExitTransitionEnd={() => explanationButton.current?.focus()}
        size="lg"
        centered
      >
        {evidence.isFetching ? (
          <DirectoryRowsSkeleton
            label={t({ en: 'Loading explanation', zh: '正在加载解释' })}
            rows={2}
          />
        ) : evidence.data ? (
          <RichText text={evidence.data} />
        ) : explanation ? (
          <div className={styles.modalBody}>
            <p>
              {t({ en: 'This explanation is no longer available.', zh: '这段原解释已不可用。' })}
            </p>
            <Button
              component={Link}
              to={`/chat/${encodeURIComponent(explanation.sessionId!)}`}
              variant="subtle"
            >
              {t({ en: 'Open conversation', zh: '打开对话' })}
            </Button>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function GuestEmpty({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className={styles.guestEmpty}>
      <span className={styles.guestIcon} aria-hidden="true">
        {icon}
      </span>
      <h2 className={styles.guestTitle}>{title}</h2>
      <p className={styles.guestText}>{description}</p>
      {action}
    </div>
  );
}