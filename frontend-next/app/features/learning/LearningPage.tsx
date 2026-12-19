import '@mantine/core/styles/Accordion.css';
import {
  Accordion,
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  Modal,
  NumberInput,
  Paper,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { IconButton } from '../../ui/IconButton';
import {
  AlertIcon,
  CalendarIcon,
  ScheduledIcon,
  ShareNetworkIcon,
  CheckCircleIcon,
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
import { RichText } from '../chat/RichText';
import { KnowledgeGraph, type KnowledgeGraphNode } from './KnowledgeGraph';

import { StudyTools } from './StudyTools';
import { FocusRound, type ReviewCard } from './FocusRound';
import styles from './learning.module.css';

type Section = 'mistakes' | 'knowledge';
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

function formatDate(value: string, locale: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
}

/** One knowledge-boundary snapshot. The server keeps only current node
 *  state, so the journal lives on this device per account (latest 30);
 *  each entry freezes the status counts plus the shakiest concept names
 *  so progress stays comparable over time. */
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

function DiagnoseStarter({ onStart }: { onStart: (topic: string) => void }) {
  const t = useLanguage();
  const [topic, setTopic] = useState('');
  return (
    <Paper withBorder radius="md" p="md">
      <Stack gap="sm">
        <Group gap="xs">
          <HelpIcon size={18} />
          <Text fw={600}>{t({ en: 'Diagnose a topic', zh: '诊断一个主题' })}</Text>
        </Group>
        <Text size="sm" c="dimmed">
          {t({
            en: 'Name a topic and the tutor will probe it one question at a time, then write what it finds into your knowledge network.',
            zh: '输入想弄懂的主题。导师会逐题提问，记录薄弱知识点，帮你安排复习。',
          })}
        </Text>
        <Group align="flex-end" justify="flex-end">
          <TextInput
            label={t({ en: 'Topic', zh: '主题' })}
            placeholder={t({ en: 'e.g. limits and continuity', zh: '例如：极限与连续' })}
            value={topic}
            maxLength={200}
            onChange={(e) => setTopic(e.currentTarget.value)}
            style={{ flex: '1 1 14rem' }}
            onKeyDown={(e) => {
              if (!e.nativeEvent.isComposing && e.key === 'Enter' && topic.trim())
                onStart(topic.trim());
            }}
          />
          <Button
            disabled={!topic.trim()}
            onClick={() => onStart(topic.trim())}
            style={{ flex: 'none' }}
          >
            {t({ en: 'Start diagnosis', zh: '开始诊断' })}
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}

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
  const locale = t({ en: 'en', zh: 'zh' });
  const [snapshots, setSnapshots] = useState<KnowledgeSnapshot[]>(() => readSnapshots(userId));
  const save = () => {
    const shakiest = items
      .filter((item) => item.status !== 'internalized')
      .sort((a, b) => a.confidenceScore - b.confidenceScore)
      .slice(0, 5)
      .map((item) => item.nodeName)
      .filter((name): name is string => Boolean(name));
    const next: KnowledgeSnapshot = {
      at: new Date().toISOString(),
      internalized: summary.internalized,
      fuzzy: summary.fuzzy,
      blank: summary.blank,
      total: summary.total,
      shakiest,
    };
    const updated = [next, ...snapshots].slice(0, 30);
    setSnapshots(updated);
    try {
      localStorage.setItem(snapshotKey(userId), JSON.stringify(updated));
    } catch {
      /* empty-catch: intentional — snapshot persistence is best-effort */
    }
  };
  const delta = (current: number, previous: number | undefined) =>
    previous == null ? '' : ` (${current >= previous ? '+' : ''}${current - previous})`;
  return (
    <Paper withBorder radius="md" p="md">
      <Stack gap="sm">
        <Group justify="space-between" gap="sm">
          <Text fw={600}>{t({ en: 'Progress snapshots', zh: '进步快照' })}</Text>
          <Button variant="light" size="compact-sm" onClick={save}>
            {t({ en: 'Save snapshot', zh: '保存快照' })}
          </Button>
        </Group>
        {snapshots.length === 0 ? (
          <Text size="sm" c="dimmed">
            {t({
              en: 'No snapshots yet. Save one now and compare later as concepts move between states.',
              zh: '暂无快照。先保存一份，日后即可对比各状态如何迁移。',
            })}
          </Text>
        ) : (
          <Stack gap={4}>
            {snapshots.slice(0, 5).map((snapshot, index) => {
              const previous = snapshots[index + 1];
              return (
                <Group key={snapshot.at} gap="xs" wrap="wrap">
                  <Text size="sm" c="dimmed">
                    {formatDate(snapshot.at, locale)}
                  </Text>
                  <Badge color="teal" variant="light">
                    {t({ en: 'Internalized', zh: '已掌握' })} {snapshot.internalized}
                    {delta(snapshot.internalized, previous?.internalized)}
                  </Badge>
                  <Badge color="yellow" variant="light">
                    {t({ en: 'Unclear', zh: '待巩固' })} {snapshot.fuzzy}
                    {delta(snapshot.fuzzy, previous?.fuzzy)}
                  </Badge>
                  <Badge color="gray" variant="light">
                    {t({ en: 'Not assessed', zh: '未评估' })} {snapshot.blank}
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
      </Stack>
    </Paper>
  );
}

/** Study plan derived from the knowledge network itself: the shakiest
 *  concepts first (fuzzy by ascending confidence, then unassessed),
 *  capped at five so the plan stays a today-list, not a syllabus. */
function StudyPlan({
  items,
  onPractice,
}: {
  items: KnowledgeNode[];
  onPractice: (node: KnowledgeNode) => void;
}) {
  const t = useLanguage();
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
        <Text fw={600}>{t({ en: 'Today\u2019s study plan', zh: '今日学习计划' })}</Text>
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
                        zh: `自评信心 ${node.confidenceScore}/5`,
                      })
                    : t({ en: 'Not assessed yet', zh: '尚未评估' })}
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

function statusColor(status: string): string {
  if (status === 'internalized') return 'teal';
  if (status === 'fuzzy') return 'yellow';
  return 'gray';
}

export default function LearningPage() {
  const t = useLanguage();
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
    }: {
      item: KnowledgeNode;
      confidenceScore: number;
      userNote?: string;
    }) =>
      apiLegacy<KnowledgeNode>('/api/knowledge-boundary/node', {
        method: 'PATCH',
        body: JSON.stringify({
          sessionId: item.sessionId,
          nodeIndex: item.nodeIndex,
          confidenceScore,
          userNote,
        }),
      }),
    onSuccess: () => {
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
  const selectedMistakes = visibleMistakes.filter((item) => selectedMistakeIds.includes(item.id));
  const allVisibleSelected =
    visibleMistakes.length > 0 && selectedMistakes.length === visibleMistakes.length;
  const allSelectedFavorite =
    selectedMistakes.length > 0 && selectedMistakes.every((item) => item.isFavorite);
  const visibleKnowledge = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return (knowledge.data?.items ?? []).filter(
      (item) =>
        !needle ||
        `${item.nodeName ?? ''} ${item.sessionTitle ?? ''} ${item.definition ?? ''} ${item.systemNote ?? ''} ${item.userNote ?? ''}`
          .toLocaleLowerCase()
          .includes(needle),
    );
  }, [knowledge.data?.items, query]);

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
                updateKnowledge.mutateAsync({ item, confidenceScore }),
            },
      ),
    );

  const startTutor = () => {
    setMode('tutor');
    void navigate('/');
  };

  const practiceKnowledgeNode = (node: KnowledgeGraphNode) => {
    const concept = node.nodeName || t({ en: 'this concept', zh: '这个知识点' });
    const status =
      node.status === 'internalized'
        ? t({ en: 'Able to explain or apply', zh: '已能解释或应用' })
        : node.status === 'fuzzy'
          ? t({ en: 'Still developing', zh: '正在建立' })
          : t({ en: 'Not yet familiar', zh: '尚不熟悉' });
    const relations = node.links.map(
      (link) => `${concept} — ${link.relation} — ${link.target}${link.why ? `: ${link.why}` : ''}`,
    );
    const prompt = [
      t({
        en: 'Give me a focused practice round on the concept below. Choose a suitable difficulty based on my current understanding. Ask one question at a time and wait for my response. Do not reveal the answer or full solution before I try. After each response, assess it, give a hint or explanation when useful, and update the knowledge network with any new evidence.',
        zh: '请围绕下面的知识点带我进行一轮针对性练习。根据我目前的掌握情况选择难度，每次只问一个问题并等待我作答，不要在我尝试前透露答案或完整解法。收到回答后判断掌握情况，必要时给提示或讲解，并把新证据补充到知识网络。',
      }),
      `${t({ en: 'Concept', zh: '知识点' })}: ${concept}`,
      `${t({ en: 'Current mastery', zh: '当前掌握情况' })}: ${status} (${node.confidenceScore}/5)`,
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
    void navigate('/', { state: { composePrompt: prompt } });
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
              en: `${selectedMistakes.length} exercises will be permanently removed from your practice library.`,
              zh: `将从习题中心永久删除 ${selectedMistakes.length} 道习题。`,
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
                {t({
                  en: `Exercises (${mistakes.data?.total ?? 0})`,
                  zh: `习题中心（${mistakes.data?.total ?? 0}）`,
                })}
              </DirectorySegments.Option>
              <DirectorySegments.Option value="knowledge">
                {t({
                  en: `Knowledge (${knowledge.data?.summary.total ?? 0})`,
                  zh: `知识边界（${knowledge.data?.summary.total ?? 0}）`,
                })}
              </DirectorySegments.Option>
            </DirectorySegments>
            {activeSection === 'knowledge' &&
              knowledge.data &&
              knowledge.data.summary.total > 0 && (
                <Text size="sm" c="dimmed">
                  {t({
                    en: `${knowledge.data.summary.internalized} mastered · ${knowledge.data.summary.fuzzy} developing · ${knowledge.data.summary.blank} unassessed`,
                    zh: `已掌握 ${knowledge.data.summary.internalized} · 待巩固 ${knowledge.data.summary.fuzzy} · 未评估 ${knowledge.data.summary.blank}`,
                  })}
                </Text>
              )}
          </Group>
          {activeSection === 'knowledge' &&
            account.data &&
            knowledge.data &&
            (knowledge.data.summary.total === 0 ? (
              <DiagnoseStarter onStart={startDiagnosis} />
            ) : (
              <Accordion className={styles.tools}>
                <Accordion.Item value="diagnosis">
                  <Accordion.Control icon={<HelpIcon size={18} />}>
                    {t({ en: 'Diagnose a new topic', zh: '诊断新主题' })}
                  </Accordion.Control>
                  <Accordion.Panel>
                    <DiagnoseStarter onStart={startDiagnosis} />
                  </Accordion.Panel>
                </Accordion.Item>
                {knowledge.data.items.some(
                  (item) => item.nodeName && ['fuzzy', 'blank'].includes(item.status),
                ) && (
                  <Accordion.Item value="plan">
                    <Accordion.Control icon={<CalendarIcon size={18} />}>
                      {t({ en: 'Today’s practice plan', zh: '今日练习计划' })}
                    </Accordion.Control>
                    <Accordion.Panel>
                      <StudyPlan items={knowledge.data.items} onPractice={practiceKnowledgeNode} />
                    </Accordion.Panel>
                  </Accordion.Item>
                )}
                <Accordion.Item value="journal">
                  <Accordion.Control icon={<ScheduledIcon size={18} />}>
                    {t({ en: 'Progress snapshots', zh: '进步快照' })}
                  </Accordion.Control>
                  <Accordion.Panel>
                    <SnapshotJournal
                      userId={account.data.id}
                      summary={knowledge.data.summary}
                      items={knowledge.data.items}
                    />
                  </Accordion.Panel>
                </Accordion.Item>
              </Accordion>
            ))}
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
              {(mistakes.data?.total ?? 0) > 0 && (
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
                  <Checkbox
                    checked={allVisibleSelected}
                    indeterminate={selectedMistakes.length > 0 && !allVisibleSelected}
                    onChange={toggleVisibleMistakes}
                    label={t({
                      en: `Select visible (${visibleMistakes.length})`,
                      zh: `选择当前列表（${visibleMistakes.length}）`,
                    })}
                  />
                  {selectedMistakes.length > 0 && (
                    <Paper withBorder radius="md" p="sm" bg="var(--sc-soft)">
                      <Group justify="space-between" align="center" wrap="wrap">
                        <Text size="sm" fw={500}>
                          {t({
                            en: `${selectedMistakes.length} selected`,
                            zh: `已选择 ${selectedMistakes.length} 道`,
                          })}
                        </Text>
                        <Group gap="xs">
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
                              ? t({ en: 'Remove from favorites', zh: '取消收藏' })
                              : t({ en: 'Add to favorites', zh: '收藏所选' })}
                          </Button>
                          <Button
                            size="compact-sm"
                            variant="light"
                            color="red"
                            leftSection={<TrashIcon size={16} />}
                            onClick={() => setDeleteDialogOpen(true)}
                          >
                            {t({ en: 'Delete selected', zh: '删除所选' })}
                          </Button>
                        </Group>
                      </Group>
                    </Paper>
                  )}
                </Stack>
              )}
              {visibleMistakes.length ? (
                <Stack gap={0}>
                  {visibleMistakes.map((item) => (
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
                          <Badge color={item.isResolved ? 'teal' : 'orange'} variant="light">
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
                              {t({ en: 'Favorite', zh: '已收藏' })}
                            </Badge>
                          )}
                          {item.nodeName && (
                            <Text size="sm" fw={600}>
                              <RichText inline text={item.nodeName} />
                            </Text>
                          )}
                          <Text size="xs" c="dimmed" style={{ marginInlineStart: 'auto' }}>
                            {formatDate(item.collectedAt, t({ en: 'en-US', zh: 'zh-CN' }))}
                          </Text>
                        </Group>
                        <Text component="div" fw={500}>
                          <RichText text={item.questionContent} />
                        </Text>
                        {item.userAnswer && (
                          <Text component="div" size="sm" c="dimmed">
                            <strong>{t({ en: 'Your answer', zh: '你的答案' })}:</strong>{' '}
                            <RichText inline text={item.userAnswer} />
                          </Text>
                        )}
                        {item.correctAnswer && (
                          <Stack gap={4} align="flex-start">
                            <Button
                              variant="subtle"
                              size="compact-xs"
                              px={0}
                              onClick={() =>
                                setRevealedAnswerIds((current) =>
                                  current.includes(item.id)
                                    ? current.filter((id) => id !== item.id)
                                    : [...current, item.id],
                                )
                              }
                            >
                              {revealedAnswerIds.includes(item.id)
                                ? t({ en: 'Hide answer', zh: '隐藏答案' })
                                : t({ en: 'Show answer', zh: '查看答案' })}
                            </Button>
                            {revealedAnswerIds.includes(item.id) && (
                              <Text component="div" size="sm">
                                <strong>{t({ en: 'Correct answer', zh: '正确答案' })}:</strong>{' '}
                                <RichText inline text={item.correctAnswer} />
                              </Text>
                            )}
                          </Stack>
                        )}
                        <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                          <Group gap="sm" align="center">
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
                              variant="subtle"
                              color="blue"
                              size="compact-sm"
                              leftSection={<UndoIcon size={16} />}
                              onClick={() => redoExercise(item)}
                            >
                              {t({ en: 'Redo', zh: '重做' })}
                            </Button>
                            <Button
                              variant="subtle"
                              color={item.isResolved ? 'gray' : 'teal'}
                              size="compact-sm"
                              leftSection={
                                item.isResolved ? (
                                  <UndoIcon size={16} />
                                ) : (
                                  <CheckCircleIcon size={16} />
                                )
                              }
                              loading={
                                markMistake.isPending && markMistake.variables?.id === item.id
                              }
                              onClick={() =>
                                markMistake.mutate({ id: item.id, isResolved: !item.isResolved })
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
                          ? t({ en: 'No favorite exercises yet', zh: '还没有收藏的习题' })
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
              {(knowledge.data?.summary.total ?? 0) > 0 && (
                <DirectorySearch
                  label={t({ en: 'Search knowledge topics', zh: '搜索知识点' })}
                  value={query}
                  onChange={setQuery}
                />
              )}
              {visibleKnowledge.length > 0 && (
                <Accordion className={styles.tools}>
                  <Accordion.Item value="graph">
                    <Accordion.Control icon={<ShareNetworkIcon size={18} />}>
                      {t({ en: 'Knowledge map', zh: '知识图谱' })}
                    </Accordion.Control>
                    <Accordion.Panel>
                      <KnowledgeNetwork
                        items={visibleKnowledge}
                        onPractice={practiceKnowledgeNode}
                        onEvidence={(node, button) => {
                          explanationButton.current = button;
                          setExplanation(node);
                        }}
                      />
                    </Accordion.Panel>
                  </Accordion.Item>
                </Accordion>
              )}
              {visibleKnowledge.length ? (
                <Stack gap={0}>
                  {visibleKnowledge.map((item) => (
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
              ) : knowledge.data?.summary.total ? (
                <DirectoryEmpty
                  icon={<LearningIcon size={24} />}
                  title={t({ en: 'No matching topics', zh: '没有匹配的知识点' })}
                  description={t({ en: 'Try another search term.', zh: '试试其他搜索词。' })}
                />
              ) : null}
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

function KnowledgeNetwork({
  items,
  onPractice,
  onEvidence,
}: {
  items: KnowledgeNode[];
  onPractice: (node: KnowledgeGraphNode) => void;
  onEvidence: (node: KnowledgeGraphNode, button: HTMLButtonElement) => void;
}) {
  const t = useLanguage();
  const groups = useMemo(() => {
    const bySession = new Map<string, KnowledgeNode[]>();
    for (const item of items) {
      const group = bySession.get(item.sessionId) ?? [];
      group.push(item);
      bySession.set(item.sessionId, group);
    }
    return [...bySession].map(([sessionId, nodes]) => ({ sessionId, nodes }));
  }, [items]);
  return (
    <Paper withBorder radius="lg" p="md">
      <Stack gap="md">
        <div>
          <Title order={2} size="md">
            {t({ en: 'Your evolving knowledge network', zh: '持续构建的知识网络' })}
          </Title>
          <Text size="sm" c="dimmed">
            {t({
              en: 'Concepts and relationships are updated from your tutor dialogue.',
              zh: '概念与关系会根据导师对话逐步更新。',
            })}
          </Text>
        </div>
        {groups.map(({ sessionId, nodes }) => {
          return (
            <Stack key={sessionId} gap="sm">
              <Text size="xs" c="dimmed" fw={600}>
                {nodes[0]?.sessionTitle || t({ en: 'Tutor session', zh: '导师对话' })}
              </Text>
              <KnowledgeGraph nodes={nodes} onPractice={onPractice} onEvidence={onEvidence} />
            </Stack>
          );
        })}
      </Stack>
    </Paper>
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
  const [confidence, setConfidence] = useState<number | string>(item.confidenceScore);
  const [note, setNote] = useState(item.userNote ?? '');
  useEffect(() => {
    setConfidence(item.confidenceScore);
  }, [item.confidenceScore]);
  useEffect(() => {
    setNote(item.userNote ?? '');
  }, [item.userNote]);
  const validConfidence = typeof confidence === 'number' && confidence >= 0 && confidence <= 5;
  const dirty =
    validConfidence && (confidence !== item.confidenceScore || note !== (item.userNote ?? ''));
  const statusText =
    item.status === 'internalized'
      ? t({ en: 'Able to explain/apply', zh: '已能解释或应用' })
      : item.status === 'fuzzy'
        ? t({ en: 'Unclear', zh: '尚有疑问' })
        : t({ en: 'Not assessed', zh: '未评估' });
  return (
    <Paper className={directory.row}>
      <Stack gap="sm">
        <Stack gap={4}>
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
        <details className={styles.edit}>
          <summary>
            {t({
              en: `Confidence ${item.confidenceScore}/5 · Edit note`,
              zh: `自评信心 ${item.confidenceScore}/5 · 编辑笔记`,
            })}
          </summary>
          <Stack gap="sm">
            <NumberInput
              w={180}
              label={t({ en: 'Confidence (0–5)', zh: '自评信心（0–5）' })}
              min={0}
              max={5}
              step={1}
              allowDecimal={false}
              value={confidence}
              onChange={setConfidence}
            />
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
            <Group justify="flex-end">
              <Button
                disabled={!dirty}
                loading={saving}
                onClick={() => {
                  if (typeof confidence === 'number') onSave(confidence, note);
                }}
              >
                {t({ en: 'Save', zh: '保存' })}
              </Button>
            </Group>
          </Stack>
        </details>
      </Stack>
    </Paper>
  );
}
