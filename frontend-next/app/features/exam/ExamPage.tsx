import { DirectoryEmpty, DirectoryHeader } from '../workspace/DirectoryFrame';
import { Button as SdkButton, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import directory from '../workspace/directory.module.css';
import {
  detectExamLanguage,
  EXAM_DIFFICULTIES,
  EXAM_QUESTION_TYPES,
  examGenerationPrompt,
  examPromptTypes,
  parseExamQuestionResponse,
  type ExamQuestion,
  type ExamQuestionType,
} from '@socrates/core/examModel';
import type { ExamData } from '@socrates/contracts';
import {
  Alert,
  Button,
  Center,
  Checkbox,
  Group,
  NumberInput,
  Progress,
  Select,
  Stack,
  Text,
  TextInput,
  Textarea,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ApiError, api, apiResponse } from '../../lib/api';
import { useLanguage, type Localized } from '../../lib/language';
import { useAccount } from '../auth/session';
import { ModelSelector, useModels } from '../chat/models';
import { createChatStream, type ChatStreamController } from '../chat/transport';
import { ExamSheet } from './ExamSheet';
import { readExamContext, type ExamContext } from './examContext';
import { AlertIcon, ExamsIcon } from '../../ui/icons';
import { Spinner } from '../../ui/Spinner';
import styles from './exam.module.css';

type ExamRun = { abort: AbortController; stream?: ChatStreamController };

const labels = {
  'multiple-choice': { en: 'Multiple choice', zh: '选择题' },
  'fill-blank': { en: 'Fill in the blank', zh: '填空题' },
  'short-answer': { en: 'Short answer', zh: '简答题' },
  beginner: { en: 'Beginner', zh: '入门' },
  intermediate: { en: 'Intermediate', zh: '中级' },
  hard: { en: 'Advanced', zh: '进阶' },
  expert: { en: 'Expert', zh: '专家' },
} satisfies Record<string, Localized>;

export default function ExamPage() {
  const { examId } = useParams();
  const location = useLocation();
  const t = useLanguage();
  const account = useAccount();
  if (account.isPending)
    return (
      <Center p="xl">
        <Spinner size={28} label={t({ en: 'Loading account', zh: '正在加载账户' })} delayed={false} />
      </Center>
    );
  if (!account.data)
    return (
      <Center p="xl">
        <Button
          component={Link}
          to={`/sign-in?next=${encodeURIComponent(examId ? `/exam/${examId}` : '/exam')}`}
        >
          {t({ en: 'Sign in to open exams', zh: '登录后访问考试' })}
        </Button>
      </Center>
    );
  return examId ? (
    <SavedExam key={examId} id={examId} userId={account.data.id} />
  ) : (
    <ExamSetup
      key={location.key}
      userId={account.data.id}
      context={readExamContext(location.state)}
    />
  );
}

function saveExam(
  examData: ExamData,
  signal?: AbortSignal,
  existing?: { id: string; mode: string },
) {
  return api<{ id: string }>('/api/v2/sessions', {
    method: 'POST',
    signal,
    body: JSON.stringify({
      id: existing?.id,
      kind: 'exam',
      mode: existing?.mode ?? 'chat',
      phase: 'chat',
      topic: examData.topic,
      title: examData.topic,
      domain: examData.topic,
      examData,
    }),
  });
}

function SavedExam({ id, userId }: { id: string; userId: string }) {
  const t = useLanguage();
  const client = useQueryClient();
  const queryKey = ['exam', userId, id];
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      api<{ examData?: ExamData; mode: string }>(
        `/api/v2/sessions/${encodeURIComponent(id)}?tail=1`,
        { signal },
      ),
  });
  const save = useMutation({
    mutationFn: (data: ExamData) =>
      saveExam(data, undefined, { id, mode: query.data?.mode ?? 'chat' }),
    onSuccess: (_response, examData) => {
      client.setQueryData<typeof query.data>(queryKey, (previous) =>
        previous ? { ...previous, examData } : previous,
      );
      void client.invalidateQueries({ queryKey: ['sessions', userId] });
    },
  });
  if (query.isPending)
    return (
      <Center p="xl">
        <Spinner size={28} label={t({ en: 'Loading exam', zh: '正在加载考试' })} delayed={false} />
      </Center>
    );
  if (!query.data?.examData) {
    const failed =
      query.isError && !(query.error instanceof ApiError && query.error.status === 404);
    return (
      <div className={directory.page}>
        <DirectoryHeader title={t({ en: 'Exam', zh: '考试' })} />
        {failed ? (
          <Alert
            color="red"
            role="alert"
            icon={<AlertIcon size={18} />}
            title={t({ en: 'Could not load the exam', zh: '无法加载考试' })}
          >
            <Stack gap="xs" align="flex-start">
              <Text size="sm">
                {t({ en: 'Please try loading the exam again.', zh: '请重新加载考试。' })}
              </Text>
              <SdkButton
                size="sm"
                color="secondary"
                variant="soft"
                loading={query.isFetching}
                onClick={() => void query.refetch()}
              >
                {t({ en: 'Retry', zh: '重试' })}
              </SdkButton>
            </Stack>
          </Alert>
        ) : (
          <DirectoryEmpty
            icon={<ExamsIcon size={24} />}
            title={t({ en: 'Exam not found', zh: '未找到考试' })}
            description={t({
              en: 'This exam may have been deleted, or the link may no longer work.',
              zh: '考试可能已删除，或链接已失效。',
            })}
            action={
              <ButtonLink as={Link} to="/exam" color="secondary" variant="soft" size="lg">
                {t({ en: 'Back to exams', zh: '返回考试' })}
              </ButtonLink>
            }
          />
        )}
      </div>
    );
  }
  return (
    <ExamSheet
      exam={query.data.examData}
      onSave={save.mutate}
      saving={save.isPending}
      error={save.error?.message}
    />
  );
}

function ExamSetup({ userId, context }: { userId: string; context?: ExamContext }) {
  const t = useLanguage();
  const { model } = useModels();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [topic, setTopic] = useState(context?.topic ?? '');
  const [instructions, setInstructions] = useState(context?.instructions ?? '');
  const [showContext, setShowContext] = useState(Boolean(context));
  const [count, setCount] = useState<number | string>(5);
  const [difficulty, setDifficulty] = useState('intermediate');
  const [types, setTypes] = useState<string[]>(['multiple-choice', 'fill-blank']);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const run = useRef<ExamRun | null>(null);
  const [generating, setGenerating] = useState(false);
  /* Questions generated before a stop/failure stay available as a draft
     exam instead of being thrown away with the rest of the run. */
  const [partial, setPartial] = useState<ExamQuestion[] | null>(null);
  const [savingPartial, setSavingPartial] = useState(false);

  useEffect(() => () => run.current?.abort.abort(), []);

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!model || !topic.trim() || run.current || typeof count !== 'number' || !types.length)
      return;
    const operation: ExamRun = { abort: new AbortController() };
    run.current = operation;
    setGenerating(true);
    setProgress(0);
    setError('');
    setPartial(null);
    const enabled = examPromptTypes(
      types.filter((type): type is ExamQuestionType =>
        EXAM_QUESTION_TYPES.some((known) => known === type),
      ),
    );
    const questions: ExamQuestion[] = [];
    const lang = detectExamLanguage(topic);
    try {
      for (let index = 0; index < count; index++) {
        if (operation.abort.signal.aborted) return;
        const prompt = examGenerationPrompt({
          topic: topic.trim(),
          difficulty,
          index,
          count,
          type: enabled[index % enabled.length],
          lang,
          instructions,
          previousPrompts: questions.map((question) => question.prompt),
        });
        operation.stream = createChatStream(
          {
            providerId: model.id,
            messages: [
              { role: 'system', content: `[Assistant mode instructions]\n${prompt}` },
              { role: 'user', content: `Generate question ${index + 1} now.` },
            ],
          },
          { fetch: apiResponse, signal: operation.abort.signal },
        );
        const response = await operation.stream.result;
        if (operation.abort.signal.aborted) return;
        if (response.error) throw response.error;
        const question = parseExamQuestionResponse(response.text, index);
        if (!question)
          throw new Error(
            t({
              en: `Question ${index + 1} could not be read.`,
              zh: `无法解析第 ${index + 1} 道题。`,
            }),
          );
        questions.push(question);
        setPartial([...questions]);
        setProgress(((index + 1) / count) * 100);
      }
      const saved = await saveExam(
        {
          topic: topic.trim(),
          difficulty,
          count,
          lang,
          types: enabled,
          answers: {},
          submitted: false,
          generatedAt: Date.now(),
          questions: questions.map((question) => ({
            q: question.prompt,
            type: question.type,
            opts: question.options.map(({ letter, text }) => ({ letter, text })),
            answer: question.answer,
            answers: question.answers,
            explanation: question.explanation,
          })),
        },
        operation.abort.signal,
      );
      if (operation.abort.signal.aborted) return;
      void client.invalidateQueries({ queryKey: ['sessions', userId] });
      void navigate(`/exam/${encodeURIComponent(saved.id)}`);
    } catch (err) {
      if (!operation.abort.signal.aborted)
        setError(err instanceof Error ? err.message : String(err));
      /* partial[] already holds whatever was generated; the form offers
         to save it as a draft exam below. */
    } finally {
      if (run.current === operation) {
        run.current = null;
        setGenerating(false);
      }
    }
  }

  async function savePartialExam() {
    if (!partial?.length || savingPartial) return;
    setSavingPartial(true);
    try {
      const enabled = types.filter((type): type is ExamQuestionType =>
        EXAM_QUESTION_TYPES.some((known) => known === type),
      );
      const saved = await saveExam({
        topic: topic.trim(),
        difficulty,
        count: partial.length,
        lang: detectExamLanguage(topic),
        types: enabled,
        answers: {},
        submitted: false,
        generatedAt: Date.now(),
        questions: partial.map((question) => ({
          q: question.prompt,
          type: question.type,
          opts: question.options.map(({ letter, text }) => ({ letter, text })),
          answer: question.answer,
          answers: question.answers,
          explanation: question.explanation,
        })),
      });
      void client.invalidateQueries({ queryKey: ['sessions', userId] });
      void navigate(`/exam/${encodeURIComponent(saved.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingPartial(false);
    }
  }

  return (
    <div className={directory.page}>
      <Stack gap="lg">
        <DirectoryHeader title={t({ en: 'Create an exam', zh: '创建考试' })} />
        <div className={styles.setup}>
          <p className={styles.intro}>
            {t({
              en: 'Choose a topic and format. Completed exams are saved automatically.',
              zh: '选择主题和题型，生成完成后自动保存考卷。',
            })}
          </p>
          {showContext && context && (
            <div className={styles.context}>
              <div>
                <Text size="sm" fw={600}>
                  {context.source === 'review'
                    ? t({ en: 'From your focused review', zh: '来自专注复习的薄弱项' })
                    : context.source === 'draft'
                      ? t({ en: 'From your chat draft', zh: '已带入对话草稿' })
                      : t({ en: 'From the latest reply', zh: '已带入最近的回答' })}
                </Text>
                <Text size="xs" c="dimmed">
                  {context.shortened
                    ? t({
                        en: 'Only the first 2,000 characters were copied. Review before generating.',
                        zh: '仅带入前 2,000 字符。可编辑，确认后再生成。',
                      })
                    : t({ en: 'Review and edit before generating.', zh: '可先编辑，再生成考卷。' })}
                </Text>
              </div>
              <SdkButton
                type="button"
                color="secondary"
                variant="ghost"
                size="sm"
                disabled={generating}
                onClick={() => {
                  if (topic === context.topic) setTopic('');
                  if (instructions === context.instructions) setInstructions('');
                  setShowContext(false);
                }}
              >
                {t({ en: 'Clear imported text', zh: '清除带入内容' })}
              </SdkButton>
            </div>
          )}
          {error && (
            <Alert color="red" role="alert">
              {error}
            </Alert>
          )}
          {!generating && partial && partial.length > 0 && (
            <Alert
              color="yellow"
              variant="light"
              role="status"
              title={t({ en: 'Partial exam ready', zh: '已有部分题目' })}
            >
              <Stack gap="xs" align="flex-start">
                <Text size="sm">
                  {t({
                    en: `${partial.length} question${partial.length === 1 ? '' : 's'} were generated before generation stopped.`,
                    zh: `生成停止前已生成 ${partial.length} 道题。`,
                  })}
                </Text>
                <Group>
                  <Button
                    size="compact-sm"
                    loading={savingPartial}
                    onClick={() => void savePartialExam()}
                  >
                    {t({ en: 'Save as draft exam', zh: '保存为草稿考卷' })}
                  </Button>
                  <Button size="compact-sm" variant="subtle" onClick={() => setPartial(null)}>
                    {t({ en: 'Discard', zh: '放弃' })}
                  </Button>
                </Group>
              </Stack>
            </Alert>
          )}
          <form className={styles.form} onSubmit={generate}>
            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>{t({ en: 'Exam content', zh: '考试内容' })}</h2>
              <TextInput
                placeholder={t({ en: 'For example, Fourier series', zh: '例如：傅里叶级数' })}
                label={t({ en: 'Topic', zh: '主题' })}
                required
                value={topic}
                maxLength={500}
                disabled={generating}
                onChange={(event) => setTopic(event.currentTarget.value)}
              />
              <Textarea
                label={t({ en: 'Instructions', zh: '要求' })}
                placeholder={t({ en: 'Optional · Topics to cover or skills to test', zh: '选填，例如重点考查的知识点或解题方法' })}
                value={instructions}
                autosize
                minRows={2}
                maxRows={6}
                maxLength={2000}
                disabled={generating}
                onChange={(event) => setInstructions(event.currentTarget.value)}
              />
            </section>
            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>{t({ en: 'Format', zh: '考卷格式' })}</h2>
              <Group grow>
                <NumberInput
                  label={t({ en: 'Questions', zh: '题目数量' })}
                  min={1}
                  max={20}
                  allowDecimal={false}
                  value={count}
                  onChange={setCount}
                  disabled={generating}
                />
                <Select
                  label={t({ en: 'Difficulty', zh: '难度' })}
                  data={EXAM_DIFFICULTIES.map((id) => ({ value: id, label: t(labels[id]) }))}
                  value={difficulty}
                  allowDeselect={false}
                  onChange={(value) => value && setDifficulty(value)}
                  disabled={generating}
                />
              </Group>
              <Checkbox.Group
                label={t({ en: 'Question types', zh: '题型' })}
                value={types}
                onChange={setTypes}
              >
                <Group gap="md">
                  {EXAM_QUESTION_TYPES.map((type) => (
                    <Checkbox
                      key={type}
                      value={type}
                      label={t(labels[type])}
                      disabled={generating}
                    />
                  ))}
                </Group>
              </Checkbox.Group>
              <div className={styles.modelField}>
                <span className={styles.modelLabel}>{t({ en: 'Model', zh: '模型' })}</span>
                <ModelSelector />
              </div>
            </section>
            {generating && (
              <div className={styles.progress}>
                <Progress
                  value={progress}
                  aria-label={t({ en: 'Generation progress', zh: '生成进度' })}
                />
                <Text size="sm" c="dimmed" role="status">
                  {typeof count === 'number'
                    ? t({
                        en: `Generating question ${Math.min(count, Math.floor((progress / 100) * count) + 1)} of ${count}…`,
                        zh: `正在生成第 ${Math.min(count, Math.floor((progress / 100) * count) + 1)} 道题，共 ${count} 道…`,
                      })
                    : t({ en: 'Generating questions…', zh: '正在生成题目…' })}
                </Text>
              </div>
            )}
            {!model && (
              <Text className={styles.modelHint} size="sm" c="dimmed" pt="sm">
                {t({
                  en: 'Choose a model to generate questions.',
                  zh: '请选择用于生成题目的模型。',
                })}
              </Text>
            )}
            <div className={styles.actions}>
              {generating && (
                <SdkButton
                  type="button"
                  color="secondary"
                  variant="soft"
                  size="lg"
                  pill
                  onClick={() => {
                    run.current?.stream?.stop();
                    run.current?.abort.abort();
                  }}
                >
                  {t({ en: 'Stop', zh: '停止' })}
                </SdkButton>
              )}
              <SdkButton
                type="submit"
                color="primary"
                size="lg"
                pill
                loading={generating}
                disabled={
                  !model ||
                  !topic.trim() ||
                  !types.length ||
                  typeof count !== 'number' ||
                  count < 1 ||
                  count > 20
                }
              >
                {t({ en: 'Generate exam', zh: '生成考卷' })}
              </SdkButton>
            </div>
          </form>
        </div>
      </Stack>
    </div>
  );
}
