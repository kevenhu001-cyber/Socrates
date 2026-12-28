import { Disclosure } from '@heroui/react/disclosure';
import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { reviewUrgencyDays } from '@socrates/core/studyModel';

import { Menu } from '../../ui/Menu';
import { Alert } from '../../ui/Alert';
import { ButtonLink } from '../../ui/Button';
import { Modal } from '../../ui/Modal';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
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
import { DirectoryEmpty, DirectoryRowsSkeleton, DirectorySegments } from '../workspace/DirectoryFrame';
import directory from '../workspace/directory.module.css';
import styles from './learning.module.css';
import { TopicMindMap, type TopicMindMapNode } from './TopicMindMap';
import { RecallDeck, dueRecall, recallDeck } from './RecallDeck';
import { findBlindSpots } from './blindSpots';
import { buildReviewPrompt, mistakeKey, normalizeMistakeList, redoMistakeHandoff, type Mistake } from './mistakes';
import {
  buildLearningTopics,
  mergeTopicConcepts,
  topicMatchesExercise,
  type TopicConcept,
} from './learningTopics';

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

type Translate = ReturnType<typeof useLanguage>;
type LearningTopic = ReturnType<typeof buildLearningTopics>[number];

function statusBand(item: TopicConcept) {
  if (item.status === 'fuzzy') return 0;
  if (item.status === 'blank') return 1;
  return 2;
}

function nextStepText({
  featuredWeakName,
  hasOpenMistakes,
  t,
}: Readonly<{
  featuredWeakName: string | null;
  hasOpenMistakes: boolean;
  t: Translate;
}>): string {
  if (featuredWeakName) {
    return t({
      en: `Review “${featuredWeakName}” one question at a time. Your map updates as you answer.`,
      zh: `从「${featuredWeakName}」开始复习。每次回答一个问题，概念图会随之更新。`,
    });
  }
  if (hasOpenMistakes) {
    return t({
      en: 'Retry a missed question. Answer first, then see the explanation.',
      zh: '重做一道错题，先作答，再看讲解。',
    });
  }
  return t({
    en: 'Nothing due right now. Explain a concept in your own words.',
    zh: '暂无待复习的内容。试试用自己的话讲清一个概念。',
  });
}

function learningSummaryText({
  topicCount,
  mastered,
  total,
  openMistakeCount,
  t,
}: Readonly<{
  topicCount: number;
  mastered: number;
  total: number;
  openMistakeCount: number;
  t: Translate;
}>): string {
  const topics = t({ en: `${topicCount} topic${topicCount === 1 ? '' : 's'}`, zh: `${topicCount} 个主题` });
  const progress = total ? t({
    en: `${mastered}/${total} concept${total === 1 ? '' : 's'} mastered`,
    zh: `已掌握 ${mastered}/${total} 个知识点`,
  }) : null;
  const review = t({
    en: `${openMistakeCount} ${openMistakeCount === 1 ? 'exercise' : 'exercises'} to review`,
    zh: `${openMistakeCount} 道待复习`,
  });
  return [topics, progress, review].filter(Boolean).join(' · ');
}

function practiceStatusLabel(
  status: string | undefined,
  labels: { internalized: string; fuzzy: string; blank: string },
): string {
  if (status === 'internalized') return labels.internalized;
  if (status === 'fuzzy') return labels.fuzzy;
  return labels.blank;
}

function sourceLabelFor(source: string | null, t: Translate): string {
  if (source === 'practice') return t({ en: 'AI practice', zh: 'AI 练习' });
  if (source === 'manual') return t({ en: 'Added manually', zh: '手动收录' });
  return t({ en: 'AI quiz', zh: 'AI 测验' });
}

function hasActivity(topics: readonly unknown[], mistakes: readonly unknown[]): boolean {
  return topics.length > 0 || mistakes.length > 0;
}

function isReviewable(openMistakeCount: number, weakTopicCount: number): boolean {
  return openMistakeCount > 0 || weakTopicCount > 0;
}

function LearningOverview({
  nextStepDescription,
  actionLabel,
  exercises,
  onStartSuggested,
  t,
}: Readonly<{
  nextStepDescription: string;
  actionLabel: string;
  exercises: ReactNode;
  onStartSuggested: () => void;
  t: Translate;
}>) {
  return (
    <section
      className={styles.overview}
      aria-label={t({ en: 'Learning overview', zh: '学习概览' })}
    >
      <p className={styles.nextStep}>{nextStepDescription}</p>
      <div className={styles.stepActions}>
        <HeroButton variant="primary" type="button" onPress={onStartSuggested}>
          {actionLabel}
        </HeroButton>
        <Menu position="bottom-end">
          <Menu.Target>
            <HeroButton type="button" variant="ghost">
              {t({ en: 'More practice', zh: '更多练习' })}
              <ChevronDownIcon size={16} />
            </HeroButton>
          </Menu.Target>
          <Menu.Dropdown>{exercises}</Menu.Dropdown>
        </Menu>
      </div>
    </section>
  );
}

function topicProgress(topic: LearningTopic, t: Translate) {
  const review = t({
    en: `${topic.openExercises} to review`,
    zh: `${topic.openExercises} 道待复习`,
  });
  if (!topic.total) return review;
  return t({
    en: `${topic.total} concept${topic.total === 1 ? '' : 's'} · ${topic.masteryPercent}% mastered · ${review}`,
    zh: `${topic.total} 个知识点 · 已掌握 ${topic.masteryPercent}% · ${review}`,
  });
}

function FocusTopics({
  topics,
  selectedTopic,
  allExercises,
  showAll,
  onSelect,
  t,
}: Readonly<{
  topics: readonly LearningTopic[];
  selectedTopic: LearningTopic | null;
  allExercises: number;
  showAll: boolean;
  onSelect: (id: string | null) => void;
  t: Translate;
}>) {
  const label = t({ en: 'Focus topics', zh: '关注的主题' });
  if (!selectedTopic) return null;

  const allLabel = t({ en: 'All topics', zh: '全部主题' });
  const title = showAll ? allLabel : selectedTopic.title;
  return (
    <section className={styles.topicSection} aria-label={label}>
      <h2 className={styles.topicTitle}>
        {topics.length === 1 ? (
          <RichText inline text={title} />
        ) : (
          <Menu position="bottom-start" width="min(22rem, calc(100vw - 2rem))">
            <Menu.Target>
              <HeroButton
                variant="ghost"
                className={styles.topicTrigger}
                aria-label={t({ en: `Change topic, ${title}`, zh: `切换主题，${title}` })}
              >
                <span className={styles.topicName}>
                  <RichText inline text={title} />
                </span>
                <ChevronDownIcon size={18} />
              </HeroButton>
            </Menu.Target>
            <Menu.Dropdown aria-label={label}>
              <Menu.RadioGroup
                value={showAll ? 'all' : selectedTopic.id}
                onChange={(id) => onSelect(id === 'all' ? null : id)}
              >
                {allExercises > 0 && (
                  <Menu.RadioItem value="all" textValue={allLabel} closeMenuOnClick>
                    {allLabel} · {allExercises}
                  </Menu.RadioItem>
                )}
                {topics.map((topic) => (
                  <Menu.RadioItem
                    key={topic.id}
                    value={topic.id}
                    textValue={topic.title}
                    closeMenuOnClick
                  >
                    <span className={styles.topicOption}>
                      <RichText inline text={topic.title} />
                      <span className={styles.progress}>{topicProgress(topic, t)}</span>
                    </span>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Dropdown>
          </Menu>
        )}
      </h2>
      {topics.length > 1 && (
        <p className={styles.progress}>
          {showAll
            ? t({ en: `${topics.length} topics`, zh: `${topics.length} 个主题` })
            : topicProgress(selectedTopic, t)}
        </p>
      )}
    </section>
  );
}

function MindMapSection({
  selectedTopic,
  selectedName,
  onSelect,
  onPractice,
  onEvidence,
  onStudy,
  t,
}: Readonly<{
  selectedTopic: LearningTopic | null;
  selectedName: string | null;
  onSelect: (name: string) => void;
  onPractice: (node: TopicMindMapNode) => void;
  onEvidence: (node: TopicMindMapNode, button: HTMLButtonElement) => void;
  onStudy: (title: string) => void;
  t: Translate;
}>) {
  return (
    <section
      className={styles.mapSection}
      aria-label={t({ en: 'Topic mind map', zh: '主题思维导图' })}
    >
      {selectedTopic && selectedTopic.nodes.length > 0 ? (
        <TopicMindMap
          key={selectedTopic.id}
          title={selectedTopic.title}
          nodes={selectedTopic.nodes}
          selectedName={selectedName}
          onSelect={onSelect}
          onPractice={onPractice}
          onEvidence={onEvidence}
        />
      ) : (
        <DirectoryEmpty
          icon={<DiagramIcon size={22} />}
          title={selectedTopic
            ? t({
                en: `No mind map for “${selectedTopic.title}” yet`,
                zh: `「${selectedTopic.title}」还没有思维导图`,
              })
            : t({ en: 'No learning records yet', zh: '还没有学习记录' })}
          description={t({
            en: 'Study a topic in chat to see how its concepts connect here.',
            zh: '和 Socrates 学习一个主题后，就能在这里查看知识点之间的联系。',
          })}
          action={selectedTopic ? (
            <HeroButton variant="secondary" onPress={() => onStudy(selectedTopic.title)}>
              {t({ en: 'Study with AI', zh: '和 AI 学习' })}
            </HeroButton>
          ) : (
            <ButtonLink as={Link} to="/">
              {t({ en: 'Start in chat', zh: '去对话开始' })}
            </ButtonLink>
          )}
        />
      )}
    </section>
  );
}

function ExerciseRow({
  item,
  expanded,
  onToggle,
  onRedo,
  onFavorite,
  onDelete,
  t,
}: Readonly<{
  item: Mistake;
  expanded: boolean;
  onToggle: () => void;
  onRedo: () => void;
  onFavorite: () => void;
  onDelete: () => void;
  t: Translate;
}>) {
  // Keep the answer measurable through HeroUI's exit, then remove it so
  // find-in-page cannot reveal a collapsed answer. Reduced motion settles immediately.
  const panel = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (!closing) return;
    let current = true;
    const animations = panel.current?.getAnimations?.() ?? [];
    void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
      if (current) setClosing(false);
    });
    return () => {
      current = false;
    };
  }, [closing]);

  return (
    <article className={styles.exerciseRow} data-resolved={item.isResolved || undefined}>
      <div className={styles.question}>
        <RichText text={item.questionContent} />
      </div>
      <Disclosure
        isExpanded={expanded}
        onExpandedChange={(open) => {
          setClosing(!open);
          onToggle();
        }}
      >
        <div className={styles.exerciseFoot}>
          <span className={styles.exerciseMetaText}>
            {sourceLabelFor(item.source, t)}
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
            <HeroButton
              variant="ghost"
              type="button"
              className={styles.answerToggle}
              slot="trigger"
            >
              {expanded
                ? t({ en: 'Hide answer', zh: '收起答案' })
                : t({ en: 'Show answer', zh: '查看答案' })}
              <Disclosure.Indicator />
            </HeroButton>
            <HeroButton variant="ghost" type="button" onPress={onRedo}>
              {t({ en: 'Redo with AI', zh: '和 AI 重做' })}
            </HeroButton>
            <IconButton
              compact
              className={styles.rowIcon}
              label={
                item.isFavorite
                  ? t({ en: 'Remove from favorites', zh: '取消收藏' })
                  : t({ en: 'Add to favorites', zh: '加入收藏' })
              }
              aria-pressed={item.isFavorite}
              onClick={onFavorite}
            >
              {item.isFavorite ? <StarFilledIcon size={16} /> : <StarIcon size={16} />}
            </IconButton>
            <Menu position="bottom-end" width={200}>
              <Menu.Target>
                <IconButton
                  compact
                  className={styles.rowIcon}
                  label={t({ en: 'More exercise actions', zh: '更多习题操作' })}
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
                  onClick={onDelete}
                >
                  {t({ en: 'Delete', zh: '删除' })}
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </div>
        </div>
        <Disclosure.Content ref={panel}>
          {(expanded || closing) && (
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
        </Disclosure.Content>
      </Disclosure>
    </article>
  );
}

function ExerciseEmpty({
  showTopicEmpty,
  currentTopicTitle,
  onShowAll,
  onGenerate,
  t,
}: Readonly<{
  showTopicEmpty: boolean;
  currentTopicTitle?: string;
  onShowAll: () => void;
  onGenerate: () => void;
  t: Translate;
}>) {
  let title: string;
  if (showTopicEmpty && currentTopicTitle) {
    title = t({
      en: `No exercises for “${currentTopicTitle}” yet`,
      zh: `「${currentTopicTitle}」下还没有 AI 习题`,
    });
  } else {
    title = t({ en: 'No AI exercises yet', zh: '还没有 AI 习题' });
  }
  return (
    <DirectoryEmpty
      icon={<LearningIcon size={22} />}
      title={title}
      description={t({
        en: 'Generate practice questions or revisit mistakes here.',
        zh: '让 AI 生成练习题，或在这里重做错题。',
      })}
      action={
        <HeroButton variant="secondary" onPress={showTopicEmpty ? onShowAll : onGenerate}>
          {showTopicEmpty
            ? t({ en: 'Show all', zh: '查看全部' })
            : t({ en: 'Generate with AI', zh: '让 AI 出题' })}
        </HeroButton>
      }
    />
  );
}

function ExercisesSection({
  mistakeItems,
  visibleExercises,
  selectedTopic,
  showAllExercises,
  openAnswers,
  onToggleAnswer,
  onRedo,
  onFavorite,
  onDelete,
  onShowAll,
  onGenerate,
  t,
}: Readonly<{
  mistakeItems: readonly Mistake[];
  visibleExercises: readonly Mistake[];
  selectedTopic: LearningTopic | null;
  showAllExercises: boolean;
  openAnswers: ReadonlySet<string>;
  onToggleAnswer: (id: string) => void;
  onRedo: (item: Mistake) => void;
  onFavorite: (item: Mistake) => void;
  onDelete: (item: Mistake) => void;
  onShowAll: () => void;
  onGenerate: () => void;
  t: Translate;
}>) {
  const topicEmpty =
    Boolean(selectedTopic) && !showAllExercises && mistakeItems.length > 0;
  return (
    <section
      className={styles.section}
      aria-label={t({ en: 'AI generated exercises', zh: 'AI 生成的习题' })}
    >
      {visibleExercises.length > 0 ? (
        <div
          key={`${selectedTopic?.id ?? 'all'}:${showAllExercises ? 'all' : 'topic'}`}
          className={styles.exerciseList}
        >
          {visibleExercises.map((item) => (
            <ExerciseRow
              key={item.id}
              item={item}
              expanded={openAnswers.has(item.id)}
              onToggle={() => onToggleAnswer(item.id)}
              onRedo={() => onRedo(item)}
              onFavorite={() => onFavorite(item)}
              onDelete={() => onDelete(item)}
              t={t}
            />
          ))}
        </div>
      ) : (
        <ExerciseEmpty
          showTopicEmpty={topicEmpty}
          currentTopicTitle={selectedTopic?.title}
          onShowAll={onShowAll}
          onGenerate={onGenerate}
          t={t}
        />
      )}
    </section>
  );
}

function DeleteMistakeModal({
  open,
  pending,
  failed,
  onClose,
  onDelete,
  t,
}: Readonly<{
  open: boolean;
  pending: boolean;
  failed: boolean;
  onClose: () => void;
  onDelete: () => void;
  t: Translate;
}>) {
  return (
    <Modal
      opened={open}
      onClose={onClose}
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
        {failed && (
          <Alert color="red" role="alert">
            {t({ en: 'Could not delete the exercise. Try again.', zh: '删除失败，请重试。' })}
          </Alert>
        )}
        <div className={styles.modalActions}>
          <HeroButton variant="ghost" onPress={onClose} isDisabled={pending}>
            {t({ en: 'Cancel', zh: '取消' })}
          </HeroButton>
          <HeroButton variant="danger" isPending={pending} onPress={onDelete}>
            {pending ? <HeroSpinner size="sm" color="current" /> : <TrashIcon size={16} />}
            {t({ en: 'Delete', zh: '删除' })}
          </HeroButton>
        </div>
      </div>
    </Modal>
  );
}

function ExplanationModal({
  explanation,
  data,
  fetching,
  onClose,
  onExited,
  t,
}: Readonly<{
  explanation: TopicMindMapNode | null;
  data: string | undefined;
  fetching: boolean;
  onClose: () => void;
  onExited: () => void;
  t: Translate;
}>) {
  let body: ReactNode = null;
  if (fetching) {
    body = (
      <DirectoryRowsSkeleton
        label={t({ en: 'Loading explanation', zh: '正在加载解释' })}
        rows={2}
      />
    );
  } else if (data) {
    body = <RichText text={data} />;
  } else if (explanation) {
    body = (
      <div className={styles.modalBody}>
        <p>
          {t({ en: 'This explanation is no longer available.', zh: '这段原解释已不可用。' })}
        </p>
        <ButtonLink
          as={Link}
          to={`/chat/${encodeURIComponent(explanation.sessionId!)}`}
          variant="ghost"
        >
          {t({ en: 'Open conversation', zh: '打开对话' })}
        </ButtonLink>
      </div>
    );
  }
  return (
    <Modal
      opened={Boolean(explanation)}
      onClose={onClose}
      title={t({ en: 'Previous explanation', zh: '原解释' })}
      onExitTransitionEnd={onExited}
      size="lg"
      centered
    >
      {body}
    </Modal>
  );
}

/* The learning center is a dashboard, not a second chat: it presents the
   learner's focus topics, a topic-rooted mind map and the AI-generated
   exercises collected from tutor conversations. Actions that need the tutor
   hand off to the main chat with a prepared prompt. */
export default function LearningPage() {
  const t = useLanguage();
  const status = useStatusStrings();
  const navigate = useNavigate();
  const tab = useParams().section === 'mistakes' ? 'exercises' : 'map';
  const queryClient = useQueryClient();
  const account = useAccount();
  const [deck, setDeck] = useState<{ owner: string; cards: ReturnType<typeof recallDeck> } | null>(null);
  const setMode = useChatOptions((state) => state.setMode);
  const [explanation, setExplanation] = useState<TopicMindMapNode | null>(null);
  const explanationButton = useRef<HTMLButtonElement | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Mistake | null>(null);
  const [openAnswers, setOpenAnswers] = useState<ReadonlySet<string>>(() => new Set());
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [showAllExercises, setShowAllExercises] = useState(false);
  const [concept, setConcept] = useState<{ topicId: string; name: string } | null>(null);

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
    queryKey: [...knowledgeKey, account.data?.id],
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
              items: current.items.map((item) => (item.id === id ? { ...item, isFavorite } : item)),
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
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 60000);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
    };
  }, []);
  const due = useMemo(() => dueRecall(knowledgeItems, now), [knowledgeItems, now]);
  const mergedKnowledge = useMemo(() => mergeTopicConcepts(knowledgeItems), [knowledgeItems]);
  const sortedKnowledge = useMemo(
    () => [...mergedKnowledge].sort((a, b) => statusBand(a) - statusBand(b)),
    [mergedKnowledge],
  );
  const weakTopics = useMemo(
    () =>
      sortedKnowledge
        .filter((item) => item.status !== 'internalized' && item.nodeName?.trim() &&
          (!item.lastReviewedAt || reviewUrgencyDays(item, now) >= 0))
        .sort((a, b) => a.confidenceScore - b.confidenceScore),
    [sortedKnowledge, now],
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
  // A single topic has no scope picker. Include exercises with no session
  // or concept key in that case so they are still reachable.
  const visibleExercises = useMemo(
    () => showAllExercises || topics.length < 2 || !selectedTopic
      ? mistakeItems
      : mistakeItems.filter((item) => topicMatchesExercise(selectedTopic, item)),
    [mistakeItems, selectedTopic, showAllExercises, topics.length],
  );
  const mastered = useMemo(
    () => mergedKnowledge.filter((node) => node.status === 'internalized').length,
    [mergedKnowledge],
  );

  const loading = account.isPending || mistakes.isPending || knowledge.isPending;
  const loadError = mistakes.error || knowledge.error;
  const hasLearningActivity = hasActivity(topics, mistakeItems);
  const featuredWeak = weakTopics[0] ?? null;
  const featuredWeakName = featuredWeak?.nodeName?.trim() || null;
  const firstDue = due[0];
  const nextStepDescription = firstDue ? t({
    en: `${due.length} ${due.length === 1 ? 'concept' : 'concepts'} due. Start with “${firstDue.nodeName}”.`,
    zh: `有 ${due.length} 个知识点到期，先回忆「${firstDue.nodeName}」。`,
  }) : nextStepText({
    featuredWeakName,
    hasOpenMistakes: openMistakes.length > 0,
    t,
  });
  const summaryText = learningSummaryText({
    topicCount: topics.length,
    mastered,
    total: mergedKnowledge.length,
    openMistakeCount: openMistakes.length,
    t,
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
    startAi(
      buildReviewPrompt(t, { weakNames: names, includeMistakesHint: openMistakes.length > 0 }),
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

  const startAiRecall = () => {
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
    const statusLabel = practiceStatusLabel(node.status, status);
    startAi(
      t({
        en: `Give me a focused practice round on “${concept}”. My current level is ${statusLabel} (${node.confidenceScore}/5). Choose a suitable difficulty, ask one question at a time, and do not reveal the answer before I try. After each answer, briefly assess it and update my knowledge network with new evidence.`,
        zh: `请围绕知识点「${concept}」带我进行针对性练习。我目前的掌握情况是${statusLabel}（${node.confidenceScore}/5）。请选择合适的难度，每次只问一个问题，不要在我尝试前透露答案；收到回答后简要判断，并把新证据更新到知识网络。`,
      }),
    );
  };

  const redoExercise = (item: Mistake) => {
    const handoff = redoMistakeHandoff(t, item);
    startAi(handoff.prompt, {
      redoMistakeId: handoff.redoMistakeId,
      incognitoPrompt: handoff.incognitoPrompt,
    });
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

  if (!account.data && !account.isPending)
    return (
      <div className={styles.guest}>
        <DirectoryEmpty
          icon={<LearningIcon size={24} />}
          title={t({ en: 'Sign in to view your learning data', zh: '登录后查看学习数据' })}
          description={t({
            en: 'Mistakes and knowledge notes are saved to your account.',
            zh: '错题与知识笔记会保存在你的账户中。',
          })}
          action={
            <ButtonLink as={Link} to={`/sign-in?next=${encodeURIComponent('/learning')}`}>
              {t({ en: 'Sign in', zh: '登录' })}
            </ButtonLink>
          }
        />
      </div>
    );

  const canReview = isReviewable(openMistakes.length, weakTopics.length);
  const startDeck = () => {
    if (account.data) setDeck({ owner: account.data.id, cards: recallDeck(knowledgeItems, Date.now()) });
  };
  const recall = {
    label: t({ en: 'Active recall', zh: '主动回忆' }),
    Icon: MemoryIcon,
    onClick: startDeck,
  };
  const review = {
    label: t({ en: 'Review with AI', zh: '让 AI 带我复习' }),
    Icon: MemoryIcon,
    onClick: canReview ? startSuggestedNextStep : startAiRecall,
  };
  const feynman = {
    label: t({ en: 'Feynman challenge', zh: '费曼挑战' }),
    Icon: BulbIcon,
    onClick: startFeynman,
  };
  const suggested = firstDue ? recall : canReview ? review : feynman;
  const exercises = [
    feynman,
    {
      label: t({ en: 'Blind spots', zh: '盲区诊断' }),
      Icon: ResearchIcon,
      onClick: startBlindSpots,
      count: blindSpots.length,
    },
    firstDue ? review : recall,
    {
      label: t({ en: 'New AI exercises', zh: 'AI 出新题' }),
      Icon: LearningIcon,
      onClick: startNewExercises,
    },
  ]
    .filter((action) => action !== suggested)
    .map((action) => (
      <Menu.Item
        key={action.label}
        leftSection={<action.Icon size={16} />}
        rightSection={'count' in action && action.count ? (
          <span className={styles.actionCount}>{action.count}</span>
        ) : null}
        onClick={action.onClick}
      >
        {action.label}
      </Menu.Item>
    ));

  return (
    <div className={styles.page}>
      <div className={styles.scroll}>
        <div className={`${directory.page} ${styles.inner}`}>
          <header className={styles.header}>
            <h1 className={directory.title}>{t({ en: 'Learning', zh: '学习中心' })}</h1>
            {!loading && !loadError && hasLearningActivity && (
              <p className={styles.subtitle}>{summaryText}</p>
            )}
          </header>

          {loadError && (
            <Alert color="red" icon={<AlertIcon size={18} />}>
              <div className={styles.alertBody}>
                <span>
                  {loadError instanceof Error
                    ? loadError.message
                    : t({ en: 'Could not load learning data.', zh: '无法加载学习数据。' })}
                </span>
                <HeroButton
                  variant="secondary"
                  size="sm"
                  onPress={() => {
                    void mistakes.refetch();
                    void knowledge.refetch();
                  }}
                >
                  {t({ en: 'Retry', zh: '重试' })}
                </HeroButton>
              </div>
            </Alert>
          )}

          {loading ? (
            <DirectoryRowsSkeleton
              rows={6}
              label={t({ en: 'Loading learning data', zh: '正在加载学习数据' })}
            />
          ) : loadError && !hasLearningActivity ? null : (
            <>
              {hasLearningActivity && (
                <LearningOverview
                  nextStepDescription={nextStepDescription}
                  actionLabel={suggested.label}
                  exercises={exercises}
                  onStartSuggested={suggested.onClick}
                  t={t}
                />
              )}

              <div className={styles.workspaceTools}>
                <FocusTopics
                  topics={topics}
                  selectedTopic={selectedTopic}
                  allExercises={tab === 'exercises' ? mistakeItems.length : 0}
                  showAll={tab === 'exercises' && showAllExercises && topics.length > 1}
                  onSelect={(id) => {
                    if (id !== null) setSelectedTopicId(id);
                    setShowAllExercises(id === null);
                  }}
                  t={t}
                />

                <DirectorySegments
                  value={tab}
                  aria-label={t({ en: 'Learning view', zh: '学习内容' })}
                  onChange={(next) =>
                    void navigate(next === 'exercises' ? '/learning/mistakes' : '/learning', {
                      replace: true,
                      preventScrollReset: true,
                    })
                  }
                >
                  <DirectorySegments.Option value="map">
                    {t({ en: 'Mind map', zh: '思维导图' })}
                  </DirectorySegments.Option>
                  <DirectorySegments.Option value="exercises">
                    {visibleExercises.length > 0
                      ? t({
                          en: `Exercises ${visibleExercises.length}`,
                          zh: `习题 ${visibleExercises.length}`,
                        })
                      : t({ en: 'Exercises', zh: '习题' })}
                  </DirectorySegments.Option>
                </DirectorySegments>
              </div>

              {tab === 'map' ? (
                <MindMapSection
                  selectedTopic={selectedTopic}
                  selectedName={concept && concept.topicId === selectedTopic?.id ? concept.name : null}
                  onSelect={(name) => {
                    if (selectedTopic) setConcept({ topicId: selectedTopic.id, name });
                  }}
                  onPractice={practiceKnowledgeNode}
                  onEvidence={(node, button) => {
                    explanationButton.current = button;
                    setExplanation(node);
                  }}
                  onStudy={startTopicStudy}
                  t={t}
                />
              ) : (
                <ExercisesSection
                  mistakeItems={mistakeItems}
                  visibleExercises={visibleExercises}
                  selectedTopic={selectedTopic}
                  showAllExercises={showAllExercises}
                  openAnswers={openAnswers}
                  onToggleAnswer={toggleAnswer}
                  onRedo={redoExercise}
                  onFavorite={(item) =>
                    setFavorite.mutate({ id: item.id, isFavorite: !item.isFavorite })
                  }
                  onDelete={setDeleteTarget}
                  onShowAll={() => setShowAllExercises(true)}
                  onGenerate={startNewExercises}
                  t={t}
                />
              )}
            </>
          )}
        </div>
      </div>

      {deck && deck.owner === account.data?.id && (
        <RecallDeck
          cards={deck.cards}
          onPractice={startAiRecall}
          onClose={() => setDeck(null)}
          onRefresh={() => {
            setNow(Date.now());
            void queryClient.invalidateQueries({ queryKey: knowledgeKey });
            void queryClient.invalidateQueries({ queryKey: ['learning', 'recall-history'] });
          }}
        />
      )}
      <DeleteMistakeModal
        open={Boolean(deleteTarget)}
        pending={deleteMistake.isPending}
        failed={Boolean(deleteMistake.error)}
        onClose={() => {
          if (!deleteMistake.isPending) setDeleteTarget(null);
        }}
        onDelete={() => deleteTarget && deleteMistake.mutate(deleteTarget.id)}
        t={t}
      />
      <ExplanationModal
        explanation={explanation}
        data={evidence.data}
        fetching={evidence.isFetching}
        onClose={() => setExplanation(null)}
        onExited={() => explanationButton.current?.focus()}
        t={t}
      />
    </div>
  );
}
