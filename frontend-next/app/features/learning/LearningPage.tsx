import { SegmentedControl } from '../../ui/ChoiceControls';
import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { reviewUrgencyDays } from '@socrates/core/studyModel';

import { Menu } from '../../ui/Menu';
import { Alert } from '../../ui/Alert';
import { ButtonLink } from '../../ui/Button';
import { useMediaQuery } from '@mantine/hooks';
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
import { DirectoryRowsSkeleton, DirectorySegments } from '../workspace/DirectoryFrame';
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
  hasLearningActivity,
  t,
}: Readonly<{
  featuredWeakName: string | null;
  hasOpenMistakes: boolean;
  hasLearningActivity: boolean;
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
  if (hasLearningActivity) {
    return t({
      en: 'Nothing due right now. Try a Feynman challenge to explain an idea in your own words.',
      zh: '暂时没有到期的复习任务。可以试试费曼挑战，用自己的话讲清一个概念。',
    });
  }
  return t({
    en: 'Learn with Socrates once, and AI will turn the conversation into topics, a concept map and exercises here.',
    zh: '先和 Socrates 学习一次，AI 会把对话整理成这里的主题、思维导图和习题。',
  });
}

function learningSummaryText({
  topicCount,
  mistakeCount,
  mastered,
  total,
  openMistakeCount,
  t,
}: Readonly<{
  topicCount: number;
  mistakeCount: number;
  mastered: number;
  total: number;
  openMistakeCount: number;
  t: Translate;
}>): string {
  if (topicCount === 0 && mistakeCount === 0) {
    return t({ en: 'No learning records yet', zh: '还没有学习记录' });
  }
  return t({
    en: `${topicCount} topic${topicCount === 1 ? '' : 's'} · ${mastered}/${total} concepts mastered · ${openMistakeCount} ${openMistakeCount === 1 ? 'exercise' : 'exercises'} to review`,
    zh: `${topicCount} 个主题 · 已掌握 ${mastered}/${total} 个知识点 · ${openMistakeCount} 道待复习`,
  });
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

function visibleExercisesFor(
  showAll: boolean,
  selectedTopic: LearningTopic | null,
  mistakeItems: readonly Mistake[],
  topicExercises: readonly Mistake[],
): readonly Mistake[] {
  if (showAll || !selectedTopic) return mistakeItems;
  return topicExercises;
}

function hasActivity(topics: readonly unknown[], mistakes: readonly unknown[]): boolean {
  return topics.length > 0 || mistakes.length > 0;
}

function isReviewable(openMistakeCount: number, weakTopicCount: number): boolean {
  return openMistakeCount > 0 || weakTopicCount > 0;
}

function topicTitle(selectedTopic: LearningTopic | null, fallbackTopic: string): string {
  return selectedTopic?.title || fallbackTopic;
}

function LearningOverview({
  dueCount,
  nextStepDescription,
  canReview,
  mobile,
  exercises,
  onStartSuggested,
  t,
}: Readonly<{
  dueCount: number;
  nextStepDescription: string;
  canReview: boolean;
  mobile: boolean;
  exercises: ReactNode;
  onStartSuggested: () => void;
  t: Translate;
}>) {
  return (
    <section
      className={styles.overview}
      aria-label={t({ en: 'Learning overview', zh: '学习概览' })}
    >
      <div className={styles.nextStep}>
        <div className={styles.nextStepCopy}>
          <h2 className={styles.overviewTitle}>
            {t({ en: 'Today’s study', zh: '今日学习' })}
          </h2>
          <p className={styles.nextStepText}>{nextStepDescription}</p>
        </div>
        {(canReview || mobile) && (
          <div className={styles.stepActions}>
            {canReview && (
              <HeroButton
                variant="primary"
                type="button"
                onPress={onStartSuggested}
              >
                {dueCount
                  ? t({ en: 'Active recall', zh: '主动回忆' })
                  : t({ en: 'Review with AI', zh: '让 AI 带我复习' })}
              </HeroButton>
            )}
            {mobile && (
              <Menu position="bottom-end">
                <Menu.Target>
                  <HeroButton type="button" variant="secondary" size="sm">
                    {t({ en: 'More practice', zh: '更多练习' })}
                    <ChevronDownIcon size={16} />
                  </HeroButton>
                </Menu.Target>
                <Menu.Dropdown>{exercises}</Menu.Dropdown>
              </Menu>
            )}
          </div>
        )}
      </div>
      {!mobile && <div className={styles.learningActions}>{exercises}</div>}
    </section>
  );
}

function FocusTopics({
  topics,
  selectedTopicId,
  onSelect,
  t,
}: Readonly<{
  topics: readonly LearningTopic[];
  selectedTopicId: string | null;
  onSelect: (id: string) => void;
  t: Translate;
}>) {
  return (
    <section
      className={styles.topicSection}
      aria-label={t({ en: 'Focus topics', zh: '关注的主题' })}
    >
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>
          {t({ en: 'Focus topics', zh: '关注的主题' })}
          {topics.length > 0 && <span className={styles.count}>{topics.length}</span>}
        </h2>
      </div>
      {topics.length > 0 ? (
        <div className={styles.topicGrid}>
          {topics.map((topic) => {
            const active = topic.id === selectedTopicId;
            return (
              <button
                key={topic.id}
                type="button"
                className={styles.topicCard}
                data-active={active || undefined}
                aria-pressed={active}
                title={topic.title}
                onClick={() => onSelect(topic.id)}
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
          <BulbIcon size={20} aria-hidden="true" />
          <div className={styles.emptyText}>
            <strong>{t({ en: 'No focus topics yet', zh: '还没有关注的主题' })}</strong>
            <span>
              {t({
                en: 'Start a conversation to build your first topic.',
                zh: '开始一段学习对话，这里会出现你的第一个主题。',
              })}
            </span>
          </div>
          <ButtonLink as={Link} to="/" variant="tertiary" size="sm">
            {t({ en: 'Start in chat', zh: '去对话开始' })}
          </ButtonLink>
        </div>
      )}
    </section>
  );
}

function MindMapSection({
  selectedTopic,
  onPractice,
  onEvidence,
  onStudy,
  t,
}: Readonly<{
  selectedTopic: LearningTopic | null;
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
        <div key={selectedTopic.id} className={styles.mapStage}>
          <TopicMindMap
            title={selectedTopic.title}
            nodes={selectedTopic.nodes}
            onPractice={onPractice}
            onEvidence={onEvidence}
          />
        </div>
      ) : (
        <div className={styles.emptyBox}>
          <DiagramIcon size={20} aria-hidden="true" />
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
                en: 'As you learn, the map connects related concepts.',
                zh: '学习过程中，导图会逐步展示知识点之间的联系。',
              })}
            </span>
          </div>
          {selectedTopic && (
            <HeroButton
              variant="secondary"
              size="sm"
              onPress={() => onStudy(selectedTopic.title)}
            >
              {t({ en: 'Study with AI', zh: '和 AI 学习' })}
            </HeroButton>
          )}
        </div>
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
  return (
    <article className={styles.exerciseRow} data-resolved={item.isResolved || undefined}>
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
            aria-expanded={expanded}
            onPress={onToggle}
          >
            {expanded
              ? t({ en: 'Hide answer', zh: '收起答案' })
              : t({ en: 'Show answer', zh: '查看答案' })}
            <ChevronDownIcon size={14} data-open={expanded || undefined} />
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
    <div className={styles.emptyBox}>
      <LearningIcon size={20} aria-hidden="true" />
      <div className={styles.emptyText}>
        <strong>{title}</strong>
        <span>
          {t({
            en: 'Generate practice questions or revisit mistakes here.',
            zh: '让 AI 生成练习题，或在这里重做错题。',
          })}
        </span>
      </div>
      {showTopicEmpty ? (
        <HeroButton variant="secondary" size="sm" onPress={onShowAll}>
          {t({ en: 'Show all', zh: '查看全部' })}
        </HeroButton>
      ) : (
        <HeroButton variant="secondary" size="sm" onPress={onGenerate}>
          {t({ en: 'Generate with AI', zh: '让 AI 出题' })}
        </HeroButton>
      )}
    </div>
  );
}

function ExercisesSection({
  mistakeItems,
  visibleExercises,
  selectedTopic,
  topicExercises,
  showAllExercises,
  openAnswers,
  topicLabel: currentTopicLabel,
  onShowAllChange,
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
  topicExercises: readonly Mistake[];
  showAllExercises: boolean;
  openAnswers: ReadonlySet<string>;
  topicLabel: string;
  onShowAllChange: (showAll: boolean) => void;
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
  const filterValue = selectedTopic && !showAllExercises ? 'topic' : 'all';
  return (
    <section
      className={styles.section}
      aria-label={t({ en: 'AI generated exercises', zh: 'AI 生成的习题' })}
    >
      {mistakeItems.length > 0 && (
        <SegmentedControl
          className={styles.exerciseFilter}
          aria-label={t({ en: 'Exercise filter', zh: '习题筛选' })}
          value={filterValue}
          onChange={(value) => onShowAllChange(value === 'all')}
          size="sm"
        >
          {selectedTopic && (
            <SegmentedControl.Option value="topic" aria-description={currentTopicLabel}>
              {t({
                en: `This topic · ${topicExercises.length}`,
                zh: `当前主题 · ${topicExercises.length}`,
              })}
            </SegmentedControl.Option>
          )}
          <SegmentedControl.Option value="all">
            {t({
              en: `All · ${mistakeItems.length}`,
              zh: `全部 · ${mistakeItems.length}`,
            })}
          </SegmentedControl.Option>
        </SegmentedControl>
      )}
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
  const mobile = useMediaQuery('(max-width: 47.999em)', undefined, {
    getInitialValueInEffect: false,
  });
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
  const topicExercises = useMemo(
    () =>
      selectedTopic ? mistakeItems.filter((item) => topicMatchesExercise(selectedTopic, item)) : [],
    [mistakeItems, selectedTopic],
  );
  const visibleExercises = visibleExercisesFor(
    showAllExercises,
    selectedTopic,
    mistakeItems,
    topicExercises,
  );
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
    hasLearningActivity,
    t,
  });
  const summaryText = learningSummaryText({
    topicCount: topics.length,
    mistakeCount: mistakeItems.length,
    mastered: conceptSummary.mastered,
    total: conceptSummary.total,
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
        <GuestEmpty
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

  const topicLabel = topicTitle(selectedTopic, fallbackTopic);
  const canReview = isReviewable(openMistakes.length, weakTopics.length);
  const startDeck = () => {
    if (account.data) setDeck({ owner: account.data.id, cards: recallDeck(knowledgeItems, Date.now()) });
  };
  const exercises = [
    {
      label: t({ en: 'Feynman challenge', zh: '费曼挑战' }),
      Icon: BulbIcon,
      onClick: startFeynman,
    },
    {
      label: t({ en: 'Blind spots', zh: '盲区诊断' }),
      Icon: ResearchIcon,
      onClick: startBlindSpots,
      count: blindSpots.length,
    },
    firstDue ? {
      label: t({ en: 'Review with AI', zh: '让 AI 带我复习' }),
      Icon: MemoryIcon,
      onClick: canReview ? startSuggestedNextStep : startAiRecall,
    } : {
      label: t({ en: 'Active recall', zh: '主动回忆' }),
      Icon: MemoryIcon,
      onClick: startDeck,
    },
    {
      label: t({ en: 'New AI exercises', zh: 'AI 出新题' }),
      Icon: LearningIcon,
      onClick: startNewExercises,
    },
  ].map(({ label, Icon, onClick, count }) => {
    const badge = count ? <span className={styles.actionCount}>{count}</span> : null;
    return mobile ? (
      <Menu.Item
        key={label}
        leftSection={<Icon size={16} />}
        rightSection={badge}
        onClick={onClick}
      >
        {label}
      </Menu.Item>
    ) : (
      <HeroButton
        variant="ghost"
        key={label}
        type="button"
        className={styles.quietAction}
        onPress={onClick}
      >
        <Icon size={16} />
        {label}
        {badge}
      </HeroButton>
    );
  });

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
          ) : (
            <>
              {hasLearningActivity && (
                <LearningOverview
                  dueCount={due.length}
                  nextStepDescription={nextStepDescription}
                  canReview={canReview || due.length > 0}
                  mobile={mobile}
                  exercises={exercises}
                  onStartSuggested={firstDue ? startDeck : startSuggestedNextStep}
                  t={t}
                />
              )}

              <FocusTopics
                topics={topics}
                selectedTopicId={selectedTopic?.id ?? null}
                onSelect={(id) => {
                  setSelectedTopicId(id);
                  setShowAllExercises(false);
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
                  {mistakeItems.length > 0
                    ? t({
                        en: `Exercises ${mistakeItems.length}`,
                        zh: `习题 ${mistakeItems.length}`,
                      })
                    : t({ en: 'Exercises', zh: '习题' })}
                </DirectorySegments.Option>
              </DirectorySegments>

              {tab === 'map' ? (
                <MindMapSection
                  selectedTopic={selectedTopic}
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
                  topicExercises={topicExercises}
                  showAllExercises={showAllExercises}
                  openAnswers={openAnswers}
                  topicLabel={topicLabel}
                  onShowAllChange={setShowAllExercises}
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

function GuestEmpty({
  icon,
  title,
  description,
  action,
}: Readonly<{
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}>) {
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
