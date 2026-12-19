import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  Modal,
  Paper,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { groupMistakesByTopic, nextConfidence, rankRecallItems } from '@socrates/core/studyModel';
import { IconButton } from '../../ui/IconButton';
import {
  AlertIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  HelpIcon,
  LearningIcon,
  StarFilledIcon,
  StarIcon,
  TrashIcon,
  UndoIcon,
} from '../../ui/icons';
import { Link, useNavigate, useParams } from 'react-router';
import { api, apiLegacy } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { useAccount } from '../auth/session';
import { useChatOptions } from '../chat/models';
import {
  DirectoryEmpty,
  DirectoryHeader,
  DirectoryRowsSkeleton,
  DirectorySearch,
  DirectorySegments,
} from '../workspace/DirectoryFrame';
import directory from '../workspace/directory.module.css';
import styles from './learning.module.css';
import { RichText } from '../chat/RichText';
import { KnowledgeGraph, mergeGraphTopics, type KnowledgeGraphNode } from './KnowledgeGraph';
import { StudyTools } from './StudyTools';
import { FocusRound, type ReviewCard } from './FocusRound';

type Section = 'mistakes' | 'knowledge';
type KnowledgeStatus = 'internalized' | 'fuzzy' | 'blank';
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
type KnowledgeNode = {
  nodeName: string | null;
  status: string;
  sessionId: string;
  sessionTitle: string | null;
  evidenceMessageId?: string | null;
  nodeIndex: number;
  questions: number;
  verifiedCount: number;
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

/* One status vocabulary across the whole learning surface: summary badges,
   the network legend, topic cards and the prompts handed to the tutor. */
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

function statusColor(status: string): string {
  if (status === 'internalized') return 'teal';
  if (status === 'fuzzy') return 'yellow';
  return 'gray';
}

function formatDate(value: string, locale: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
}

/** One knowledge-network snapshot. The server keeps only current node
 *  state, so the journal lives on this device per account (latest 30);
 *  entries are written automatically once a day when the status counts
 *  move, so progress stays comparable without a manual save action. */
interface KnowledgeSnapshot {
  at: string;
  internalized: number;
  fuzzy: number;
  blank: number;
  total: number;
  shakiest: string[];
}

function snapshotKey(userId: string) {
  return `socrates-next-kb-snapshots:${userId}`;
}

function readSnapshots(userId: string): KnowledgeSnapshot[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(snapshotKey(userId)) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is KnowledgeSnapshot =>
          Boolean(entry && typeof entry === 'object' && 'at' in entry),
        )
      : [];
  } catch {
    return [];
  }
}

function writeSnapshots(userId: string, snapshots: KnowledgeSnapshot[]) {
  try {
    localStorage.setItem(snapshotKey(userId), JSON.stringify(snapshots));
  } catch {
    /* empty-catch: intentional — snapshot persistence is best-effort */
  }
}

function DiagnoseStarter({ onStart }: { onStart: (topic: string) => void }) {
  const t = useLanguage();
  const [topic, setTopic] = useState('');
  return (
    <Paper withBorder radius="md" p="md">
      <Stack gap="sm">
        <Group gap="xs" wrap="nowrap">
          <HelpIcon size={18} />
          <Text fw={500} size="sm">
            {t({ en: 'Diagnose a new topic', zh: '诊断一个新主题' })}
          </Text>
        </Group>
        <div className={styles.diagnoseRow}>
          <TextInput
            className={styles.diagnoseField}
            aria-label={t({ en: 'Topic', zh: '主题' })}
            placeholder={t({
              en: 'A topic to probe, e.g. limits and continuity',
              zh: '想探查的主题，例如：极限与连续',
            })}
            value={topic}
            maxLength={200}
            onChange={(e) => setTopic(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (!e.nativeEvent.isComposing && e.key === 'Enter' && topic.trim())
                onStart(topic.trim());
            }}
          />
          <Button
            className={styles.diagnoseButton}
            disabled={!topic.trim()}
            onClick={() => onStart(topic.trim())}
          >
            {t({ en: 'Start diagnosis', zh: '开始诊断' })}
          </Button>
        </div>
        <Text size="xs" c="dimmed">
          {t({
            en: 'The tutor probes your understanding one question at a time and writes the outcome into your knowledge network.',
            zh: '导师会逐题探查你的理解，并把结论写入知识网络。',
          })}
        </Text>
      </Stack>
    </Paper>
  );
}

/** Study plan derived from the knowledge network itself: the shakiest
 *  concepts first (developing by ascending confidence, then unassessed),
 *  capped at five so the plan stays a today-list, not a syllabus. */
function StudyPlan({
  items,
  onPractice,
}: {
  items: KnowledgeNode[];
  onPractice: (node: KnowledgeNode) => void;
}) {
  const t = useLanguage();
  const status = useStatusStrings();
  const plan = [
    ...items
      .filter((item) => item.status === 'fuzzy')
      .sort((a, b) => a.confidenceScore - b.confidenceScore),
    ...items.filter((item) => item.status === 'blank'),
  ]
    .filter((item) => item.nodeName)
    .slice(0, 5);
  if (!plan.length) return null;
  return (
    <Paper withBorder radius="md" p="md">
      <Stack gap="sm">
        <Text fw={600}>{t({ en: 'Today’s study plan', zh: '今日学习计划' })}</Text>
        {plan.map((node, index) => (
          <Group
            key={`${node.sessionId}-${node.nodeIndex}`}
            justify="space-between"
            gap="sm"
            wrap="nowrap"
          >
            <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
              <Badge variant="light" color={node.status === 'fuzzy' ? 'yellow' : 'gray'}>
                {index + 1}
              </Badge>
              <Stack gap={0} style={{ minWidth: 0 }}>
                <Text size="sm" fw={500} truncate>
                  <RichText inline text={node.nodeName ?? ''} />
                </Text>
                <Text size="xs" c="dimmed" truncate>
                  {node.status === 'fuzzy'
                    ? t({
                        en: `Confidence ${node.confidenceScore}/5`,
                        zh: `掌握程度 ${node.confidenceScore}/5`,
                      })
                    : status.blank}
                  {node.sessionTitle ? (
                    <>
                      {' '}
                      · <RichText inline text={node.sessionTitle} />
                    </>
                  ) : (
                    ''
                  )}
                </Text>
              </Stack>
            </Group>
            <Button
              variant="light"
              size="compact-sm"
              onClick={() => onPractice(node)}
              style={{ flex: 'none' }}
            >
              {t({ en: 'Practice', zh: '练习' })}
            </Button>
          </Group>
        ))}
      </Stack>
    </Paper>
  );
}

/** Recall deck: flashcard self-test over the shaky end of the knowledge
 *  network. Flipping reveals the working definition; grading writes the
 *  confidence score back through the same node path the detail editor uses. */
function RecallDeck({
  items,
  onGrade,
}: {
  items: KnowledgeNode[];
  onGrade: (item: KnowledgeNode, confidenceScore: number) => void;
}) {
  const t = useLanguage();
  /* Spaced repetition replaces the old random shuffle: the most overdue
     concepts come first, never-reviewed ones are due immediately, and
     recently solid recalls wait their turn. Mastered concepts stay in the
     deck on purpose — spacing only works if they come back. */
  const [deck] = useState<KnowledgeNode[]>(() =>
    rankRecallItems(items.filter((item) => item.nodeName)).slice(0, 20),
  );
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [done, setDone] = useState(0);
  const current = deck[index];
  if (!deck.length) return null;
  const grade = (score: number) => {
    if (!current) return;
    onGrade(current, score);
    setDone((value) => value + 1);
    setFlipped(false);
    setIndex((value) => value + 1);
  };
  return (
    <Paper withBorder radius="md" p="md">
      <Stack gap="sm">
        <Group justify="space-between">
          <Text fw={600}>{t({ en: 'Recall deck', zh: '回忆牌组' })}</Text>
          <Text size="xs" c="dimmed">
            {Math.min(index + 1, deck.length)}/{deck.length}
          </Text>
        </Group>
        {current ? (
          <>
            <Paper
              withBorder
              radius="md"
              p="lg"
              onClick={() => setFlipped(true)}
              role="button"
              tabIndex={0}
              aria-label={t({ en: 'Reveal answer', zh: '显示答案' })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setFlipped(true);
                }
              }}
              style={{ cursor: flipped ? 'default' : 'pointer', textAlign: 'center' }}
            >
              <Stack gap="xs" align="center">
                <Text size="lg" fw={600}>
                  <RichText inline text={current.nodeName ?? ''} />
                </Text>
                {flipped ? (
                  <>
                    <Text component="div" size="sm">
                      {current.definition ? (
                        <RichText text={current.definition} />
                      ) : (
                        t({ en: 'No working definition saved yet.', zh: '尚无保存的定义。' })
                      )}
                    </Text>
                    {current.lastEvidence && (
                      <Text component="div" size="xs" c="dimmed">
                        <RichText text={current.lastEvidence} />
                      </Text>
                    )}
                  </>
                ) : (
                  <Text size="xs" c="dimmed">
                    {t({
                      en: 'Tap to reveal, then grade yourself honestly.',
                      zh: '点开看答案，然后诚实评分。',
                    })}
                  </Text>
                )}
              </Stack>
            </Paper>
            <Group grow>
              <Button variant="light" color="red" disabled={!flipped} onClick={() => grade(1)}>
                {t({ en: 'Again', zh: '不会' })}
              </Button>
              <Button variant="light" color="yellow" disabled={!flipped} onClick={() => grade(3)}>
                {t({ en: 'Hard', zh: '勉强' })}
              </Button>
              <Button variant="light" color="teal" disabled={!flipped} onClick={() => grade(5)}>
                {t({ en: 'Got it', zh: '掌握' })}
              </Button>
            </Group>
          </>
        ) : (
          <Text size="sm" c="dimmed">
            {t({
              en: `Deck complete — ${done} card${done === 1 ? '' : 's'} graded.`,
              zh: `牌组完成 — 已评分 ${done} 张。`,
            })}
          </Text>
        )}
      </Stack>
    </Paper>
  );
}

/** Automatic progress journal: writes one snapshot per day when the status
 *  counts move, rendered inside a collapsed disclosure so the journal stays
 *  available without competing with the actionable modules. */
function SnapshotJournal({
  userId,
  summary,
  items,
}: {
  userId: string;
  summary: KnowledgeList['summary'];
  items: KnowledgeNode[];
}) {
  const t = useLanguage();
  const status = useStatusStrings();
  const locale = t({ en: 'en', zh: 'zh' });
  const [open, setOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<KnowledgeSnapshot[]>(() => readSnapshots(userId));

  useEffect(() => {
    if (!summary.total) return;
    const current = readSnapshots(userId);
    const latest = current[0];
    const unchanged =
      latest &&
      latest.internalized === summary.internalized &&
      latest.fuzzy === summary.fuzzy &&
      latest.blank === summary.blank &&
      latest.total === summary.total;
    if (unchanged) return;
    const today = new Date().toISOString().slice(0, 10);
    const shakiest = items
      .filter((item) => item.status !== 'internalized')
      .sort((a, b) => a.confidenceScore - b.confidenceScore)
      .slice(0, 5)
      .map((item) => item.nodeName)
      .filter((name): name is string => Boolean(name))
      .filter((name, index, names) => names.indexOf(name) === index);
    const next: KnowledgeSnapshot = {
      at: new Date().toISOString(),
      internalized: summary.internalized,
      fuzzy: summary.fuzzy,
      blank: summary.blank,
      total: summary.total,
      shakiest,
    };
    const rest = latest && latest.at.slice(0, 10) === today ? current.slice(1) : current;
    const updated = [next, ...rest].slice(0, 30);
    writeSnapshots(userId, updated);
    setSnapshots(updated);
  }, [userId, summary.internalized, summary.fuzzy, summary.blank, summary.total, items]);

  if (!snapshots.length) return null;
  const delta = (current: number, previous: number | undefined) =>
    previous == null ? '' : ` (${current >= previous ? '+' : ''}${current - previous})`;
  return (
    <div>
      <button
        type="button"
        className={styles.disclosureSummary}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <ChevronDownIcon size={16} />
        {t({ en: 'Progress journal', zh: '进步记录' })}
        <Text component="span" size="xs" c="dimmed">
          {t({
            en: `${snapshots.length} snapshots on this device`,
            zh: `本设备已记录 ${snapshots.length} 份`,
          })}
        </Text>
      </button>
      {open && (
        <Stack gap={4} pt="xs">
          {snapshots.slice(0, 5).map((snapshot, index) => {
            const previous = snapshots[index + 1];
            return (
              <Group key={snapshot.at} gap="xs" wrap="wrap">
                <Text size="sm" c="dimmed">
                  {formatDate(snapshot.at, locale)}
                </Text>
                <Badge color="teal" variant="light">
                  {status.internalized} {snapshot.internalized}
                  {delta(snapshot.internalized, previous?.internalized)}
                </Badge>
                <Badge color="yellow" variant="light">
                  {status.fuzzy} {snapshot.fuzzy}
                  {delta(snapshot.fuzzy, previous?.fuzzy)}
                </Badge>
                <Badge color="gray" variant="light">
                  {status.blank} {snapshot.blank}
                  {delta(snapshot.blank, previous?.blank)}
                </Badge>
                {snapshot.shakiest.length > 0 && (
                  <Text size="xs" c="dimmed">
                    {t({ en: 'Shakiest: ', zh: '最不稳固：' })}
                    {snapshot.shakiest.join('、')}
                  </Text>
                )}
              </Group>
            );
          })}
        </Stack>
      )}
    </div>
  );
}

/** Instant-apply confidence editor: five native radio dots. Pressing the
 *  current step clears back to 0 (the shared `nextConfidence` contract);
 *  every change saves immediately, so there is no stale dirty state. */
function ConfidenceRating({
  name,
  value,
  saving,
  onSave,
}: {
  name: string;
  value: number;
  saving: boolean;
  onSave: (confidenceScore: number) => void;
}) {
  const t = useLanguage();
  return (
    <Group gap="xs" align="center" wrap="nowrap">
      <div
        className={styles.rating}
        data-saving={saving || undefined}
        role="radiogroup"
        aria-label={t({ en: 'Confidence (0–5)', zh: '掌握程度（0–5）' })}
      >
        {[1, 2, 3, 4, 5].map((step) => (
          <label key={step} className={styles.ratingDot} data-filled={step <= value || undefined}>
            <input
              type="radio"
              name={name}
              checked={value === step}
              aria-label={t({ en: `Set confidence to ${step} of 5`, zh: `掌握程度设为 ${step}/5` })}
              onChange={() => onSave(step)}
              onClick={() => {
                if (value === step) onSave(nextConfidence(value, step));
              }}
            />
          </label>
        ))}
      </div>
      <Text size="xs" c="dimmed" style={{ fontVariantNumeric: 'tabular-nums' }}>
        {value}/5
      </Text>
    </Group>
  );
}

function KnowledgeCard({
  item,
  saving,
  onSave,
}: {
  item: KnowledgeNode;
  saving: boolean;
  onSave: (confidenceScore: number, userNote: string) => void;
}) {
  const t = useLanguage();
  const status = useStatusStrings();
  const [note, setNote] = useState(item.userNote ?? '');
  const [editorOpen, setEditorOpen] = useState(false);
  useEffect(() => {
    setNote(item.userNote ?? '');
  }, [item.userNote]);
  const noteDirty = note !== (item.userNote ?? '');
  const showEditor = editorOpen || Boolean(item.userNote) || noteDirty;
  const statusText =
    item.status === 'internalized'
      ? status.internalized
      : item.status === 'fuzzy'
        ? status.fuzzy
        : status.blank;
  return (
    <Paper className={directory.row}>
      <Stack gap="sm">
        <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
          <Stack gap={4} style={{ minWidth: 0, flex: '1 1 16rem' }}>
            <Title order={3} size="md">
              {item.nodeName ? (
                <RichText inline text={item.nodeName} />
              ) : (
                t({ en: 'Untitled topic', zh: '未命名知识点' })
              )}
            </Title>
            <Group gap="xs">
              <Badge color={statusColor(item.status)} variant="light">
                {statusText}
              </Badge>
              <Text size="xs" c="dimmed">
                {t({
                  en: `${item.verifiedCount} demonstrations · ${item.questions} observations`,
                  zh: `独立展示 ${item.verifiedCount} 次 · 观察 ${item.questions} 次`,
                })}
              </Text>
              {item.sessionId && (
                <Button
                  component={Link}
                  to={`/chat/${encodeURIComponent(item.sessionId)}`}
                  variant="subtle"
                  size="compact-xs"
                  px={0}
                >
                  {item.sessionTitle ? (
                    <RichText inline text={item.sessionTitle} />
                  ) : (
                    t({ en: 'Open conversation', zh: '打开对话' })
                  )}
                </Button>
              )}
            </Group>
          </Stack>
          <ConfidenceRating
            name={`confidence-${item.sessionId}-${item.nodeIndex}`}
            value={item.confidenceScore}
            saving={saving}
            onSave={(confidenceScore) => onSave(confidenceScore, note)}
          />
        </Group>
        {(item.definition || item.systemNote) && (
          <Text component="div" size="sm" c="dimmed">
            <RichText text={item.definition || item.systemNote || ''} />
          </Text>
        )}
        {item.lastEvidence && (
          <Text component="div" size="xs" c="dimmed">
            <strong>{t({ en: 'Recent evidence', zh: '近期依据' })}:</strong>{' '}
            <RichText inline text={item.lastEvidence} />
          </Text>
        )}
        {showEditor ? (
          <Stack gap="xs">
            <Textarea
              label={t({ en: 'Your note', zh: '个人笔记' })}
              placeholder={t({
                en: 'Add a note about this topic',
                zh: '记录这个知识点的理解或疑问',
              })}
              maxLength={20000}
              autosize
              minRows={1}
              maxRows={4}
              value={note}
              onChange={(event) => setNote(event.currentTarget.value)}
            />
            {noteDirty && (
              <Group justify="flex-end">
                <Button
                  size="compact-sm"
                  loading={saving}
                  onClick={() => onSave(item.confidenceScore, note)}
                >
                  {t({ en: 'Save note', zh: '保存笔记' })}
                </Button>
              </Group>
            )}
          </Stack>
        ) : (
          <Button
            variant="subtle"
            size="compact-xs"
            px={0}
            style={{ alignSelf: 'flex-start' }}
            onClick={() => setEditorOpen(true)}
          >
            {t({ en: 'Add a note', zh: '添加笔记' })}
          </Button>
        )}
      </Stack>
    </Paper>
  );
}

export default function LearningPage() {
  const t = useLanguage();
  const status = useStatusStrings();
  const { section } = useParams<{ section?: string }>();
  const navigate = useNavigate();
  const [explanation, setExplanation] = useState<KnowledgeGraphNode | null>(null);
  const explanationButton = useRef<HTMLButtonElement | null>(null);
  const account = useAccount();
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
    enabled: Boolean(account.data && explanation),
    retry: false,
    gcTime: 0,
  });
  const setMode = useChatOptions((state) => state.setMode);
  const queryClient = useQueryClient();
  const [round, setRound] = useState<ReviewCard[] | null>(null);
  const [scope, setScope] = useState<'open' | 'resolved' | 'favorite' | 'all'>('open');
  const [query, setQuery] = useState('');
  const [selectedMistakeIds, setSelectedMistakeIds] = useState<string[]>([]);
  const [revealedAnswerIds, setRevealedAnswerIds] = useState<string[]>([]);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<KnowledgeStatus[]>([
    'internalized',
    'fuzzy',
    'blank',
  ]);
  const activeSection: Section = section === 'knowledge' ? 'knowledge' : 'mistakes';

  useEffect(() => {
    if (section && section !== 'mistakes' && section !== 'knowledge') {
      void navigate('/learning/mistakes', { replace: true });
    }
  }, [section, navigate]);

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
  const markMistake = useMutation({
    mutationFn: ({ id, isResolved }: { id: string; isResolved: boolean }) =>
      apiLegacy<Mistake>(`/api/mistakes/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ isResolved }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: mistakeKey });
    },
  });
  const setMistakesFavorite = useMutation({
    mutationFn: ({ ids, isFavorite }: { ids: string[]; isFavorite: boolean }) =>
      apiLegacy<{ updated: number }>('/api/mistakes/bulk', {
        method: 'PATCH',
        body: JSON.stringify({ ids, isFavorite }),
      }),
    onSuccess: (_, variables) => {
      setSelectedMistakeIds((current) => current.filter((id) => !variables.ids.includes(id)));
      void queryClient.invalidateQueries({ queryKey: mistakeKey });
    },
  });
  const deleteMistakes = useMutation({
    mutationFn: (ids: string[]) =>
      apiLegacy<{ deleted: number }>('/api/mistakes/bulk', {
        method: 'DELETE',
        body: JSON.stringify({ ids }),
      }),
    onSuccess: (_, ids) => {
      setSelectedMistakeIds((current) => current.filter((id) => !ids.includes(id)));
      setDeleteDialogOpen(false);
      void queryClient.invalidateQueries({ queryKey: mistakeKey });
    },
  });
  const updateKnowledge = useMutation({
    mutationFn: ({
      item,
      confidenceScore,
      userNote,
      recordReview,
    }: {
      item: KnowledgeNode;
      confidenceScore: number;
      userNote: string;
      /* Deck grades are genuine recall events and reschedule the concept;
         manual rating edits are not, so only the deck passes this. */
      recordReview?: boolean;
    }) =>
      apiLegacy<KnowledgeNode>('/api/knowledge-boundary/node', {
        method: 'PATCH',
        body: JSON.stringify({
          sessionId: item.sessionId,
          nodeIndex: item.nodeIndex,
          confidenceScore,
          userNote,
          ...(recordReview ? { recordReview: true } : {}),
        }),
      }),
    /* Confidence dots are instant-apply controls, so the edit paints before
       the roundtrip: patch the cached node optimistically and roll back if
       the write fails. */
    onMutate: async ({ item, confidenceScore, userNote, recordReview }) => {
      await queryClient.cancelQueries({ queryKey: knowledgeKey });
      const previous = queryClient.getQueryData<KnowledgeList>(knowledgeKey);
      queryClient.setQueryData<KnowledgeList>(knowledgeKey, (current) =>
        current
          ? {
              ...current,
              items: current.items.map((entry) =>
                entry.sessionId === item.sessionId && entry.nodeIndex === item.nodeIndex
                  ? {
                      ...entry,
                      confidenceScore,
                      userNote,
                      ...(recordReview
                        ? { lastReviewedAt: new Date().toISOString() }
                        : {}),
                    }
                  : entry,
              ),
            }
          : current,
      );
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(knowledgeKey, context.previous);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: knowledgeKey });
    },
  });

  const visibleMistakes = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return (mistakes.data?.items ?? []).filter((item) => {
      if (scope === 'open' && item.isResolved) return false;
      if (scope === 'resolved' && !item.isResolved) return false;
      if (scope === 'favorite' && !item.isFavorite) return false;
      return (
        !needle ||
        `${item.nodeName ?? ''} ${item.questionContent} ${item.userAnswer ?? ''} ${item.correctAnswer ?? ''}`
          .toLocaleLowerCase()
          .includes(needle)
      );
    });
  }, [mistakes.data?.items, query, scope]);
  const mistakeGroups = useMemo(
    () =>
      groupMistakesByTopic(
        visibleMistakes.map((item) => ({ ...item, topic: item.nodeName ?? '' })),
      ),
    [visibleMistakes],
  );
  const selectedMistakes = visibleMistakes.filter((item) => selectedMistakeIds.includes(item.id));
  const allVisibleSelected =
    visibleMistakes.length > 0 && selectedMistakes.length === visibleMistakes.length;
  const allSelectedFavorite =
    selectedMistakes.length > 0 && selectedMistakes.every((item) => item.isFavorite);
  const visibleKnowledge = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return (knowledge.data?.items ?? []).filter(
      (item) =>
        statusFilter.includes(item.status as KnowledgeStatus) &&
        (!needle ||
          `${item.nodeName ?? ''} ${item.sessionTitle ?? ''} ${item.definition ?? ''} ${item.systemNote ?? ''} ${item.userNote ?? ''}`
            .toLocaleLowerCase()
            .includes(needle)),
    );
  }, [knowledge.data?.items, query, statusFilter]);
  /* Attention-first banding: developing concepts, then unassessed, then
     mastered. Within a band the server order is kept — crucially the order
     never depends on the confidence score, so editing a card's rating can
     not pull it out from under the user's pointer. */
  const sortedKnowledge = useMemo(() => {
    const band = (item: KnowledgeNode) =>
      item.status === 'fuzzy' ? 0 : item.status === 'blank' ? 1 : 2;
    /* One row per topic, matching the plan and the concept map: duplicates
       tracked in separate sessions merge into their latest assessment. */
    return mergeGraphTopics(visibleKnowledge).sort((a, b) => band(a) - band(b));
  }, [visibleKnowledge]);

  /* Plan and deck work on merged topics: one row per concept even when
     the tutor tracked it in several sessions. */
  const studyTopics = useMemo(
    () => mergeGraphTopics(knowledge.data?.items ?? []),
    [knowledge.data?.items],
  );

  useEffect(() => {
    setSelectedMistakeIds([]);
  }, [activeSection, query, scope]);

  // Freeze the queue on launch so refetches cannot move or remove the active card.
  const concepts = visibleKnowledge
    .filter(
      (item) =>
        item.nodeName?.trim() &&
        (item.definition?.trim() || item.systemNote?.trim()) &&
        item.status !== 'internalized',
    )
    .sort((a, b) => a.confidenceScore - b.confidenceScore);
  const exercises = (selectedMistakes.length ? selectedMistakes : visibleMistakes).filter((item) =>
    item.correctAnswer?.trim(),
  );
  const today =
    activeSection === 'mistakes' && scope === 'open' && !query.trim() && !selectedMistakes.length;
  // Reserve room for recall when both types are available. Never mix in filtered or selected rounds.
  const practice = exercises.slice(0, Math.max(3, 5 - concepts.length));
  const batch = (
    activeSection === 'knowledge' ? concepts : today ? [...practice, ...concepts] : exercises
  ).slice(0, 5);
  const newLearner = today && mistakes.data?.total === 0 && knowledge.data?.summary.total === 0;
  const startRound = (cards: (KnowledgeNode | Mistake)[]) =>
    setRound(
      cards.map((item) =>
        'questionContent' in item
          ? {
              question: item.questionContent,
              answer: item.correctAnswer!,
              context: item.nodeName || t({ en: 'Exercise', zh: '习题' }),
              save: async (score: number) => {
                if (score === 5 && !item.isResolved)
                  await markMistake.mutateAsync({ id: item.id, isResolved: true });
              },
            }
          : {
              question: item.nodeName!,
              answer: item.definition?.trim() || item.systemNote!,
              context: item.sessionTitle || t({ en: 'Knowledge', zh: '知识点' }),
              graded: true,
              save: (confidenceScore: number) =>
                updateKnowledge.mutateAsync({
                  item,
                  confidenceScore,
                  userNote: item.userNote ?? '',
                  recordReview: true,
                }),
            },
      ),
    );

  const startTutor = () => {
    setMode('tutor');
    void navigate('/');
  };

  const practiceKnowledgeNode = (node: KnowledgeGraphNode) => {
    const concept = node.nodeName || t({ en: 'this concept', zh: '这个知识点' });
    const nodeStatus =
      node.status === 'internalized'
        ? status.internalized
        : node.status === 'fuzzy'
          ? status.fuzzy
          : status.blank;
    const relations = node.links.map(
      (link) => `${concept} — ${link.relation} — ${link.target}${link.why ? `: ${link.why}` : ''}`,
    );
    const prompt = [
      t({
        en: 'Give me a focused practice round on the concept below. Choose a suitable difficulty based on my current understanding. Ask one question at a time and wait for my response. Do not reveal the answer or full solution before I try. After each response, assess it, give a hint or explanation when useful, and update the knowledge network with any new evidence.',
        zh: '请围绕下面的知识点带我进行一轮针对性练习。根据我目前的掌握情况选择难度，每次只问一个问题并等待我作答，不要在我尝试前透露答案或完整解法。收到回答后判断掌握情况，必要时给提示或讲解，并把新证据补充到知识网络。',
      }),
      `${t({ en: 'Concept', zh: '知识点' })}: ${concept}`,
      `${t({ en: 'Current mastery', zh: '当前掌握情况' })}: ${nodeStatus} (${node.confidenceScore}/5)`,
      node.definition
        ? `${t({ en: 'Working definition', zh: '当前定义' })}: ${node.definition}`
        : '',
      node.systemNote && node.systemNote !== node.definition
        ? `${t({ en: 'Tutor note', zh: '导师记录' })}: ${node.systemNote}`
        : '',
      node.lastEvidence
        ? `${t({ en: 'Recent evidence', zh: '近期依据' })}: ${node.lastEvidence}`
        : '',
      node.userNote ? `${t({ en: 'My note', zh: '我的笔记' })}: ${node.userNote}` : '',
      relations.length
        ? `${t({ en: 'Related concepts', zh: '相关概念' })}: ${relations.join('; ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    setMode('tutor');
    void navigate('/', { state: { composePrompt: prompt } });
  };

  const startDiagnosis = (topic: string) => {
    const prompt = [
      t({
        en: 'Diagnose my understanding of the topic below. Ask one question at a time, starting from the foundations and increasing in depth only as I answer correctly. After each answer, tell me briefly what it shows, then continue. When you have enough evidence, summarize what is solid, what is shaky, and what is missing, and update the knowledge network with the concepts and evidence you found.',
        zh: '请诊断我对下面主题的理解。每次只问一个问题，从基础开始，我答对了再逐步加深。每答完一题，先简要说明这说明了什么，再继续追问。证据足够后，总结哪些已掌握、哪些不稳固、哪些还缺失，并把发现的概念与依据写入知识网络。',
      }),
      `${t({ en: 'Topic', zh: '主题' })}: ${topic}`,
    ].join('\n\n');
    setMode('tutor');
    void navigate('/', { state: { composePrompt: prompt } });
  };

  const redoExercise = (item: Mistake) => {
    const prompt = [
      t({
        en: 'Help me retry this exercise. Show the problem first and wait for my answer. Do not reveal the answer or solution steps before I try. Then check my new answer and explain.',
        zh: '请带我重新练习这道题。先展示题目并等待我作答，不要提前透露答案或解题步骤。收到我的新回答后，再判定并讲解。',
      }),
      `${t({ en: 'Problem', zh: '题目' })}:\n${item.questionContent}`,
      item.userAnswer
        ? `${t({ en: 'My previous answer', zh: '上次作答' })}:\n${item.userAnswer}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    setMode('tutor');
    void navigate('/', { state: { composePrompt: prompt, redoMistakeId: item.id } });
  };

  const inspectKnowledgeTopic = (nodeName: string) => {
    setQuery(nodeName);
    setStatusFilter(['internalized', 'fuzzy', 'blank']);
    void navigate('/learning/knowledge');
  };

  const toggleSelectedMistake = (id: string) => {
    setSelectedMistakeIds((current) =>
      current.includes(id) ? current.filter((itemId) => itemId !== id) : [...current, id],
    );
  };

  const toggleVisibleMistakes = () => {
    const visibleIds = new Set(visibleMistakes.map((item) => item.id));
    setSelectedMistakeIds((current) =>
      allVisibleSelected
        ? current.filter((id) => !visibleIds.has(id))
        : [...new Set([...current, ...visibleIds])],
    );
  };

  const toggleGroup = (topic: string) => {
    setCollapsedGroups((current) =>
      current.includes(topic) ? current.filter((entry) => entry !== topic) : [...current, topic],
    );
  };

  const toggleStatusFilter = (value: KnowledgeStatus) => {
    setStatusFilter((current) =>
      current.includes(value) ? current.filter((entry) => entry !== value) : [...current, value],
    );
  };

  if (!account.data && !account.isPending)
    return (
      <div className={directory.page}>
        <Stack gap="lg">
          <DirectoryHeader title={t({ en: 'Learning', zh: '学习中心' })} />
          <DirectoryEmpty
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
        </Stack>
      </div>
    );

  const loadError = activeSection === 'mistakes' ? mistakes.error : knowledge.error;
  const loading = activeSection === 'mistakes' ? mistakes.isPending : knowledge.isPending;
  const actionError = markMistake.error || setMistakesFavorite.error || deleteMistakes.error;

  const mistakeCount = mistakes.data?.total ?? 0;
  const knowledgeTotal = knowledge.data?.summary.total ?? 0;

  return (
    <div className={directory.page} data-phone-directory>
      <Modal
        opened={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        centered
        title={t({ en: 'Delete selected exercises?', zh: '删除所选习题？' })}
      >
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            {t({
              en: `${selectedMistakes.length} exercises will be permanently removed from your mistake book.`,
              zh: `将从错题本永久删除 ${selectedMistakes.length} 道习题。`,
            })}
          </Text>
          <Group justify="flex-end">
            <Button variant="subtle" color="gray" onClick={() => setDeleteDialogOpen(false)}>
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button
              color="red"
              leftSection={<TrashIcon size={16} />}
              loading={deleteMistakes.isPending}
              disabled={!selectedMistakes.length}
              onClick={() => deleteMistakes.mutate(selectedMistakes.map((item) => item.id))}
            >
              {t({ en: 'Delete', zh: '删除' })}
            </Button>
          </Group>
        </Stack>
      </Modal>
      <Stack gap="lg">
        <DirectoryHeader
          title={t({ en: 'Learning', zh: '学习中心' })}
          action={
            <Button
              variant="default"
              radius="xl"
              leftSection={<LearningIcon size={16} />}
              onClick={startTutor}
            >
              {t({ en: 'Start tutoring', zh: '开始辅导' })}
            </Button>
          }
        />
        <div className={directory.phoneSheet}>
          {round && (
            <FocusRound
              cards={round}
              onClose={() => {
                setRound(null);
                updateKnowledge.reset();
                markMistake.reset();
              }}
            />
          )}
          <Text c="dimmed" size="sm">
            {activeSection === 'mistakes'
              ? t({
                  en: 'Incorrect quiz answers collect here. Retry them, star frequent ones, and clear what you no longer need.',
                  zh: '测验中答错的题会自动收录在这里。重新练习、收藏或清理不再需要的内容。',
                })
              : t({
                  en: 'Your knowledge network across tutor sessions — what is solid, what is developing, and the evidence behind it.',
                  zh: '跨导师对话累积的知识网络：哪些已掌握、哪些待巩固，以及背后的依据。',
                })}
          </Text>
          {newLearner && <DiagnoseStarter onStart={startDiagnosis} />}
          {!loading && !loadError && batch.length > 0 && (
            <div className={styles.focus}>
              <div>
                <Title order={2} size="lg">
                  {today
                    ? t({ en: 'Today’s review', zh: '今日复习' })
                    : activeSection === 'knowledge'
                      ? t({ en: 'Recall your weakest concepts', zh: '先巩固薄弱知识点' })
                      : selectedMistakes.length
                        ? t({ en: 'Review selection', zh: '复习所选习题' })
                        : t({ en: 'Try without hints', zh: '不看提示，重新作答' })}
                </Title>
                <Text size="sm" c="dimmed">
                  {today
                    ? [
                        practice.length > 0 &&
                          t({
                            en:
                              practice.length === 1 ? '1 exercise' : practice.length + ' exercises',
                            zh: practice.length + ' 道待练习题',
                          }),
                        batch.length > practice.length &&
                          t({
                            en:
                              batch.length - practice.length === 1
                                ? '1 concept'
                                : batch.length - practice.length + ' concepts',
                            zh: batch.length - practice.length + ' 个薄弱知识点',
                          }),
                        t({
                          en: 'Try from memory, then check your answer.',
                          zh: '先凭记忆作答，再对照答案。',
                        }),
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : activeSection === 'knowledge'
                      ? t({
                          en: 'Explain each concept from memory, then compare and rate it.',
                          zh: '按信心从低到高，先凭记忆解释，再对照定义自评。',
                        })
                      : t({
                          en: 'Only exercises with answers. Got it marks an exercise reviewed.',
                          zh: '仅练有答案的题，掌握后自动标为已复习。',
                        })}
                </Text>
              </div>
              <Button
                onClick={() => startRound(batch)}
                disabled={updateKnowledge.isPending || markMistake.isPending}
              >
                {t({ en: `Start review (${batch.length})`, zh: `开始复习（${batch.length}）` })}
              </Button>
            </div>
          )}
          <Group justify="space-between" align="center" wrap="wrap">
            <DirectorySegments
              value={activeSection}
              onChange={(value) => {
                setQuery('');
                void navigate(`/learning/${value}`);
              }}
              aria-label={t({ en: 'Learning section', zh: '学习分区' })}
            >
              <DirectorySegments.Option value="mistakes">
                {mistakeCount > 0
                  ? t({ en: `Mistakes (${mistakeCount})`, zh: `错题本（${mistakeCount}）` })
                  : t({ en: 'Mistakes', zh: '错题本' })}
              </DirectorySegments.Option>
              <DirectorySegments.Option value="knowledge">
                {knowledgeTotal > 0
                  ? t({ en: `Knowledge (${knowledgeTotal})`, zh: `知识网络（${knowledgeTotal}）` })
                  : t({ en: 'Knowledge', zh: '知识网络' })}
              </DirectorySegments.Option>
            </DirectorySegments>
            {activeSection === 'knowledge' && knowledge.data && knowledgeTotal > 0 && (
              <Group gap="xs">
                <Badge color="teal" variant="light">
                  {status.internalized} {knowledge.data.summary.internalized}
                </Badge>
                <Badge color="yellow" variant="light">
                  {status.fuzzy} {knowledge.data.summary.fuzzy}
                </Badge>
                <Badge color="gray" variant="light">
                  {status.blank} {knowledge.data.summary.blank}
                </Badge>
              </Group>
            )}
          </Group>

          {activeSection === 'knowledge' && knowledge.data && (
            <StudyPlan items={studyTopics} onPractice={practiceKnowledgeNode} />
          )}
          {activeSection === 'knowledge' && knowledge.data && (
            <RecallDeck
              items={studyTopics}
              onGrade={(item, confidenceScore) =>
                updateKnowledge.mutate({
                  item,
                  confidenceScore,
                  userNote: item.userNote ?? '',
                  recordReview: true,
                })
              }
            />
          )}
          {activeSection === 'knowledge' && account.data && (
            <DiagnoseStarter onStart={startDiagnosis} />
          )}
          <StudyTools
            key={account.data?.id}
            nodes={knowledge.data?.items ?? []}
            exercises={mistakes.data?.items ?? []}
            partial={(mistakes.data?.total ?? 0) > (mistakes.data?.items.length ?? 0)}
            loading={knowledge.isPending || mistakes.isPending}
            failed={knowledge.isError || mistakes.isError}
            reload={() => {
              void knowledge.refetch();
              void mistakes.refetch();
            }}
            onReview={(item) => startRound([item])}
            onRedo={redoExercise}
            onTeach={(prompt) => {
              setMode('tutor');
              void navigate('/', { state: { composePrompt: prompt } });
            }}
          />
          {activeSection === 'knowledge' && updateKnowledge.isError && !round && (
            <Alert color="red">
              {t({
                en: 'Save failed. Try saving your changes again.',
                zh: '保存失败，请重新保存修改。',
              })}
            </Alert>
          )}

          {loadError && (
            <Alert color="red" variant="light" icon={<AlertIcon size={18} />}>
              <Stack gap="xs" align="flex-start">
                <Text size="sm">
                  {loadError instanceof Error
                    ? loadError.message
                    : t({ en: 'Could not load learning data.', zh: '无法加载学习数据。' })}
                </Text>
                <Button
                  variant="light"
                  size="compact-sm"
                  onClick={() =>
                    void (activeSection === 'mistakes' ? mistakes.refetch() : knowledge.refetch())
                  }
                >
                  {t({ en: 'Retry', zh: '重试' })}
                </Button>
              </Stack>
            </Alert>
          )}
          {activeSection === 'mistakes' && actionError && (
            <Alert color="red" variant="light" icon={<AlertIcon size={18} />}>
              {actionError instanceof Error
                ? actionError.message
                : t({ en: 'Could not update exercises.', zh: '无法更新习题。' })}
            </Alert>
          )}
          {loading && (
            <DirectoryRowsSkeleton
              rows={5}
              label={t({ en: 'Loading learning data', zh: '正在加载学习数据' })}
            />
          )}

          {!loading && !loadError && activeSection === 'mistakes' && (
            <>
              {mistakeCount > 0 && (
                <Group className={directory.toolbar}>
                  <DirectorySearch
                    label={t({ en: 'Search exercises', zh: '搜索习题' })}
                    value={query}
                    onChange={setQuery}
                  />
                  <DirectorySegments
                    value={scope}
                    onChange={(value) => setScope(value)}
                    aria-label={t({ en: 'Exercise filter', zh: '习题筛选' })}
                  >
                    <DirectorySegments.Option value="open">
                      {t({ en: 'To practice', zh: '待练习' })}
                    </DirectorySegments.Option>
                    <DirectorySegments.Option value="favorite">
                      {t({ en: 'Favorites', zh: '收藏' })}
                    </DirectorySegments.Option>
                    <DirectorySegments.Option value="resolved">
                      {t({ en: 'Reviewed', zh: '已复习' })}
                    </DirectorySegments.Option>
                    <DirectorySegments.Option value="all">
                      {t({ en: 'All', zh: '全部' })}
                    </DirectorySegments.Option>
                  </DirectorySegments>
                </Group>
              )}
              {visibleMistakes.length > 0 && (
                <Stack gap="sm">
                  <Group justify="space-between" align="center" wrap="wrap">
                    <Checkbox
                      checked={allVisibleSelected}
                      indeterminate={selectedMistakes.length > 0 && !allVisibleSelected}
                      onChange={toggleVisibleMistakes}
                      label={t({ en: 'Select all', zh: '全选' })}
                    />
                    {selectedMistakes.length > 0 && (
                      <Group gap="xs">
                        <Text size="sm" c="dimmed">
                          {t({
                            en: `${selectedMistakes.length} selected`,
                            zh: `已选择 ${selectedMistakes.length} 道`,
                          })}
                        </Text>
                        <Button
                          size="compact-sm"
                          variant="subtle"
                          color="gray"
                          leftSection={
                            allSelectedFavorite ? (
                              <StarFilledIcon size={16} />
                            ) : (
                              <StarIcon size={16} />
                            )
                          }
                          loading={setMistakesFavorite.isPending}
                          onClick={() =>
                            setMistakesFavorite.mutate({
                              ids: selectedMistakes.map((item) => item.id),
                              isFavorite: !allSelectedFavorite,
                            })
                          }
                        >
                          {allSelectedFavorite
                            ? t({ en: 'Unstar', zh: '取消收藏' })
                            : t({ en: 'Star', zh: '收藏' })}
                        </Button>
                        <Button
                          size="compact-sm"
                          variant="subtle"
                          color="red"
                          leftSection={<TrashIcon size={16} />}
                          onClick={() => setDeleteDialogOpen(true)}
                        >
                          {t({ en: 'Delete', zh: '删除' })}
                        </Button>
                      </Group>
                    )}
                  </Group>
                </Stack>
              )}
              {visibleMistakes.length ? (
                <Stack gap="md">
                  {mistakeGroups.map((group) => {
                    const collapsed = collapsedGroups.includes(group.topic);
                    const groupKey = group.topic || '∅';
                    return (
                      <div key={groupKey}>
                        <Group gap="xs" wrap="nowrap">
                          <button
                            type="button"
                            className={styles.groupHeader}
                            aria-expanded={!collapsed}
                            onClick={() => toggleGroup(group.topic)}
                          >
                            <ChevronDownIcon size={16} />
                            <span className={styles.groupTitle}>
                              {group.topic ? (
                                <RichText inline text={group.topic} />
                              ) : (
                                t({ en: 'Other exercises', zh: '其他习题' })
                              )}
                            </span>
                            <span className={styles.groupCount}>
                              {t({
                                en: `${group.items.length}`,
                                zh: `${group.items.length} 道`,
                              })}
                            </span>
                          </button>
                          {group.topic && (
                            <Button
                              variant="subtle"
                              size="compact-xs"
                              px={4}
                              style={{ flex: 'none' }}
                              onClick={() => inspectKnowledgeTopic(group.topic)}
                            >
                              {t({ en: 'View in network', zh: '查看知识点' })}
                            </Button>
                          )}
                        </Group>
                        {!collapsed && (
                          <Stack gap={0}>
                            {group.items.map((item) => (
                              <Paper key={item.id} className={directory.row}>
                                <Stack gap="xs">
                                  <Group gap="xs" wrap="wrap" align="center">
                                    <Checkbox
                                      checked={selectedMistakeIds.includes(item.id)}
                                      aria-label={t({
                                        en: `Select exercise: ${item.questionContent.slice(0, 80)}`,
                                        zh: `选择习题：${item.questionContent.slice(0, 40)}`,
                                      })}
                                      onChange={() => toggleSelectedMistake(item.id)}
                                    />
                                    <Badge
                                      color={item.isResolved ? 'teal' : 'orange'}
                                      variant="light"
                                    >
                                      {item.isResolved
                                        ? t({ en: 'Reviewed', zh: '已复习' })
                                        : t({ en: 'To practice', zh: '待练习' })}
                                    </Badge>
                                    {item.isFavorite && (
                                      <Badge
                                        color="yellow"
                                        variant="light"
                                        leftSection={<StarFilledIcon size={12} />}
                                      >
                                        {t({ en: 'Starred', zh: '已收藏' })}
                                      </Badge>
                                    )}
                                    <Text
                                      size="xs"
                                      c="dimmed"
                                      style={{ marginInlineStart: 'auto' }}
                                    >
                                      {formatDate(
                                        item.collectedAt,
                                        t({ en: 'en-US', zh: 'zh-CN' }),
                                      )}
                                    </Text>
                                  </Group>
                                  <Text component="div" fw={500}>
                                    <RichText text={item.questionContent} />
                                  </Text>
                                  {revealedAnswerIds.includes(item.id) ? (
                                    <Stack gap={4}>
                                      {item.userAnswer && (
                                        <Text component="div" size="sm" c="dimmed">
                                          <strong>
                                            {t({ en: 'Your answer', zh: '你的作答' })}:
                                          </strong>{' '}
                                          <RichText inline text={item.userAnswer} />
                                        </Text>
                                      )}
                                      {item.correctAnswer && (
                                        <Text component="div" size="sm">
                                          <strong>
                                            {t({ en: 'Correct answer', zh: '正确答案' })}:
                                          </strong>{' '}
                                          <RichText inline text={item.correctAnswer} />
                                        </Text>
                                      )}
                                      <Button
                                        variant="subtle"
                                        size="compact-xs"
                                        px={0}
                                        style={{ alignSelf: 'flex-start' }}
                                        onClick={() =>
                                          setRevealedAnswerIds((current) =>
                                            current.filter((entry) => entry !== item.id),
                                          )
                                        }
                                      >
                                        {t({ en: 'Hide answer', zh: '隐藏答案' })}
                                      </Button>
                                    </Stack>
                                  ) : (
                                    <Button
                                      variant="subtle"
                                      size="compact-xs"
                                      px={0}
                                      style={{ alignSelf: 'flex-start' }}
                                      onClick={() =>
                                        setRevealedAnswerIds((current) => [...current, item.id])
                                      }
                                    >
                                      {t({ en: 'Show answer', zh: '查看答案' })}
                                    </Button>
                                  )}
                                  <Group justify="space-between" wrap="wrap" gap="xs">
                                    <Group gap="xs" align="center">
                                      {item.sessionId && (
                                        <Button
                                          component={Link}
                                          to={`/chat/${encodeURIComponent(item.sessionId)}`}
                                          variant="subtle"
                                          size="compact-xs"
                                          px={0}
                                        >
                                          {t({ en: 'Open conversation', zh: '打开对话' })}
                                        </Button>
                                      )}
                                      {item.source && (
                                        <Text size="xs" c="dimmed">
                                          {t({ en: 'Source', zh: '来源' })}:{' '}
                                          {item.source === 'quiz'
                                            ? t({ en: 'Quiz', zh: '测验' })
                                            : item.source}
                                        </Text>
                                      )}
                                    </Group>
                                    <Group gap="xs" align="center">
                                      <IconButton
                                        compact
                                        color={item.isFavorite ? 'yellow' : undefined}
                                        aria-label={
                                          item.isFavorite
                                            ? t({ en: 'Remove from favorites', zh: '取消收藏' })
                                            : t({ en: 'Add to favorites', zh: '加入收藏' })
                                        }
                                        loading={
                                          setMistakesFavorite.isPending &&
                                          setMistakesFavorite.variables?.ids.includes(item.id)
                                        }
                                        onClick={() =>
                                          setMistakesFavorite.mutate({
                                            ids: [item.id],
                                            isFavorite: !item.isFavorite,
                                          })
                                        }
                                      >
                                        {item.isFavorite ? (
                                          <StarFilledIcon size={18} />
                                        ) : (
                                          <StarIcon size={18} />
                                        )}
                                      </IconButton>
                                      <Button
                                        variant="light"
                                        size="compact-sm"
                                        leftSection={<UndoIcon size={16} />}
                                        onClick={() => redoExercise(item)}
                                      >
                                        {t({ en: 'Redo', zh: '重做' })}
                                      </Button>
                                      <Button
                                        variant="subtle"
                                        color="gray"
                                        size="compact-sm"
                                        leftSection={
                                          item.isResolved ? (
                                            <UndoIcon size={16} />
                                          ) : (
                                            <CheckCircleIcon size={16} />
                                          )
                                        }
                                        loading={
                                          markMistake.isPending &&
                                          markMistake.variables?.id === item.id
                                        }
                                        onClick={() =>
                                          markMistake.mutate({
                                            id: item.id,
                                            isResolved: !item.isResolved,
                                          })
                                        }
                                      >
                                        {item.isResolved
                                          ? t({ en: 'Reopen', zh: '重新练习' })
                                          : t({ en: 'Mark reviewed', zh: '标记已复习' })}
                                      </Button>
                                    </Group>
                                  </Group>
                                </Stack>
                              </Paper>
                            ))}
                          </Stack>
                        )}
                      </div>
                    );
                  })}
                </Stack>
              ) : newLearner || (today && batch.length > 0 && !visibleMistakes.length) ? null : (
                <DirectoryEmpty
                  action={
                    !query &&
                    scope === 'open' && (
                      <Button variant="default" component={Link} to="/learning/knowledge">
                        {knowledge.data?.summary.total
                          ? t({ en: 'Review concepts', zh: '复习知识点' })
                          : t({ en: 'Diagnose a topic', zh: '诊断新主题' })}
                      </Button>
                    )
                  }
                  icon={scope === 'open' ? <CheckCircleIcon size={24} /> : <HelpIcon size={24} />}
                  title={
                    query
                      ? t({ en: 'No matching exercises', zh: '没有匹配的习题' })
                      : scope === 'resolved'
                        ? t({ en: 'No reviewed exercises yet', zh: '还没有已复习的习题' })
                        : scope === 'favorite'
                          ? t({ en: 'No starred exercises yet', zh: '还没有收藏的习题' })
                          : t({ en: 'No exercises to practice', zh: '暂无待练习的习题' })
                  }
                  description={
                    query
                      ? t({ en: 'Try another search term.', zh: '试试其他搜索词。' })
                      : scope === 'resolved'
                        ? t({
                            en: 'Mark an exercise reviewed to see it here.',
                            zh: '标记为已复习的习题会出现在这里。',
                          })
                        : scope === 'favorite'
                          ? t({
                              en: 'Star an exercise to keep it here for later.',
                              zh: '点击星标收藏习题，之后可以在这里继续练习。',
                            })
                          : t({
                              en: 'Incorrect answers in tutor quizzes will appear here automatically.',
                              zh: '导师测验中的错误答案会自动收录在这里。',
                            })
                  }
                />
              )}
            </>
          )}

          {!loading && !loadError && activeSection === 'knowledge' && (
            <>
              {knowledgeTotal > 0 && (
                <Group className={directory.toolbar}>
                  <DirectorySearch
                    label={t({ en: 'Search topics', zh: '搜索知识点' })}
                    value={query}
                    onChange={setQuery}
                  />
                  <div
                    className={styles.filters}
                    role="group"
                    aria-label={t({ en: 'Filter by status', zh: '按状态筛选' })}
                  >
                    {(['internalized', 'fuzzy', 'blank'] as const).map((value) => {
                      const count =
                        value === 'internalized'
                          ? (knowledge.data?.summary.internalized ?? 0)
                          : value === 'fuzzy'
                            ? (knowledge.data?.summary.fuzzy ?? 0)
                            : (knowledge.data?.summary.blank ?? 0);
                      const active = statusFilter.includes(value);
                      return (
                        <button
                          key={value}
                          type="button"
                          className={styles.filterChip}
                          aria-pressed={active}
                          onClick={() => toggleStatusFilter(value)}
                        >
                          <span
                            aria-hidden="true"
                            className={`${styles.swatch} ${
                              value === 'internalized'
                                ? styles.swatchInternalized
                                : value === 'fuzzy'
                                  ? styles.swatchFuzzy
                                  : styles.swatchBlank
                            }`}
                          />
                          {status[value]}
                          <span className={styles.filterCount}>{count}</span>
                        </button>
                      );
                    })}
                  </div>
                </Group>
              )}
              {visibleKnowledge.length > 0 && (
                <Paper withBorder radius="lg" p="md">
                  <Stack gap="md">
                    <div>
                      <Title order={2} size="md">
                        {t({ en: 'Concept map', zh: '概念图谱' })}
                      </Title>
                      <Text size="sm" c="dimmed">
                        {t({
                          en: 'One network across all tutor sessions, updated as your understanding develops.',
                          zh: '跨所有导师对话的同一张网络，随理解进展逐步更新。',
                        })}
                      </Text>
                    </div>
                    <KnowledgeGraph
                      nodes={visibleKnowledge}
                      onPractice={practiceKnowledgeNode}
                      onEvidence={(node, button) => {
                        explanationButton.current = button;
                        setExplanation(node);
                      }}
                    />
                  </Stack>
                </Paper>
              )}
              {sortedKnowledge.length ? (
                <Stack gap={0}>
                  {sortedKnowledge.map((item) => (
                    <KnowledgeCard
                      key={`${item.sessionId}:${item.nodeIndex}`}
                      item={item}
                      saving={
                        updateKnowledge.isPending &&
                        updateKnowledge.variables?.item.sessionId === item.sessionId &&
                        updateKnowledge.variables.item.nodeIndex === item.nodeIndex
                      }
                      onSave={(confidenceScore, userNote) =>
                        updateKnowledge.mutate({ item, confidenceScore, userNote })
                      }
                    />
                  ))}
                </Stack>
              ) : (
                <DirectoryEmpty
                  icon={<LearningIcon size={24} />}
                  title={
                    query || statusFilter.length < 3
                      ? t({ en: 'No matching topics', zh: '没有匹配的知识点' })
                      : t({ en: 'No knowledge notes yet', zh: '暂无知识网络记录' })
                  }
                  description={
                    query || statusFilter.length < 3
                      ? t({
                          en: 'Try another search term or status filter.',
                          zh: '试试其他搜索词或状态筛选。',
                        })
                      : t({
                          en: 'Knowledge notes appear as you study topics with the tutor.',
                          zh: '开始与导师学习后，知识点记录会显示在这里。',
                        })
                  }
                />
              )}
              {account.data && knowledge.data && knowledgeTotal > 0 && (
                <SnapshotJournal
                  userId={account.data.id}
                  summary={knowledge.data.summary}
                  items={knowledge.data.items}
                />
              )}
            </>
          )}
        </div>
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
            <Stack gap="sm">
              <Text>
                {t({ en: 'This explanation is no longer available.', zh: '这段原解释已不可用。' })}
              </Text>
              <Button
                component={Link}
                to={`/chat/${encodeURIComponent(explanation.sessionId!)}`}
                variant="subtle"
              >
                {t({ en: 'Open conversation', zh: '打开对话' })}
              </Button>
            </Stack>
          ) : null}
        </Modal>
      </Stack>
    </div>
  );
}
