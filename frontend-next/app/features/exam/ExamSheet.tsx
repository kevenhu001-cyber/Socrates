import { DirectoryHeader } from '../workspace/DirectoryFrame';
import directory from '../workspace/directory.module.css';
import {
  examAnswerValue,
  examAnswersOf,
  examProgress,
  examResults,
  parseExamQuestions,
  type ExamAnswerValue,
} from '@socrates/core/examModel';
import type { ExamData } from '@socrates/contracts';
import {
  Alert,
  Badge,
  Button,
  Group,
  Paper,
  Progress,
  Radio,
  Stack,
  Text,
  Textarea,
  Title,
} from '@mantine/core';
import { useState } from 'react';
import { RichText } from '../chat/RichText';

import { useLanguage } from '../../lib/language';

export function ExamSheet({
  exam,
  onSave,
  saving,
  error,
}: {
  exam: ExamData;
  onSave?: (exam: ExamData) => void;
  saving?: boolean;
  error?: string;
}) {
  const t = useLanguage();
  const [answers, setAnswers] = useState(() => examAnswersOf(exam));
  const submitted = Boolean(exam.submitted);
  const readOnly = !onSave || submitted;
  const questions = parseExamQuestions(exam);
  const progress = examProgress(questions, answers);
  const result = submitted ? examResults(questions, answers, (en, zh) => t({ en, zh })) : null;

  function put(index: number, answer: ExamAnswerValue | undefined) {
    if (answer !== undefined) setAnswers((current) => ({ ...current, [index]: answer }));
  }

  return (
    <div className={directory.page}>
      <Stack gap="lg">
        <DirectoryHeader title={exam.topic || t({ en: 'Exam', zh: '考试' })} />
        {error && (
          <Alert color="red" role="alert">
            {error}
          </Alert>
        )}
        {!questions.length && (
          <Alert>
            {t({ en: 'There are no questions in this exam.', zh: '这份考试没有题目。' })}
          </Alert>
        )}
        {result ? (
          <Badge color="dark" size="lg">
            {result.correct} / {result.total} {result.correctLabel} · {result.percent}%
          </Badge>
        ) : (
          <Progress
            value={progress.total ? (progress.answered / progress.total) * 100 : 0}
            aria-label={t({ en: 'Questions answered', zh: '答题进度' })}
          />
        )}
        {questions.length > 1 && (
          <Group gap={4} role="group" aria-label={t({ en: 'Jump to question', zh: '跳转到题目' })}>
            {questions.map((question, index) => {
              const answered =
                examAnswerValue(question, answers[question.index]) !== undefined &&
                String(examAnswerValue(question, answers[question.index]) ?? '') !== '';
              const row = result?.questions[index];
              return (
                <Button
                  key={question.index}
                  size="compact-xs"
                  radius="xl"
                  variant={row ? 'filled' : answered ? 'light' : 'default'}
                  color={row ? (row.isCorrect ? 'teal' : 'red') : undefined}
                  aria-label={t({ en: `Question ${index + 1}`, zh: `第 ${index + 1} 题` })}
                  onClick={() =>
                    document
                      .getElementById(`exam-q-${question.index}`)
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                >
                  {index + 1}
                </Button>
              );
            })}
          </Group>
        )}
        {questions.map((question, index) => {
          const row = result?.questions[index];
          const answer = answers[question.index];
          const heading = t({ en: `Question ${index + 1}`, zh: `第 ${index + 1} 题` });
          return (
            <Paper className={directory.sheet} key={question.index} id={`exam-q-${question.index}`}>
              <Stack gap="sm">
                <Group justify="space-between">
                  <Title order={2} size="h5">
                    {heading}
                  </Title>
                  {row && <Badge color={row.isCorrect ? 'teal' : 'red'}>{row.statusLabel}</Badge>}
                </Group>
                <ExamText block text={question.prompt} />
                {question.type === 'multiple-choice' ? (
                  <Radio.Group
                    aria-label={heading}
                    value={String(examAnswerValue(question, answer) ?? '')}
                    onChange={(selected) => put(question.index, Number(selected))}
                  >
                    <Stack gap="sm">
                      {question.options.map((option, i) => (
                        <Radio
                          key={option.letter}
                          value={String(i)}
                          disabled={readOnly || saving}
                          label={<ExamText text={`${option.letter}. ${option.text}`} />}
                        />
                      ))}
                    </Stack>
                  </Radio.Group>
                ) : (
                  <Textarea
                    aria-label={heading}
                    value={String(answer ?? '')}
                    disabled={readOnly || saving}
                    onChange={(event) => put(question.index, event.currentTarget.value)}
                    autosize
                    minRows={2}
                  />
                )}
                {row && (
                  <Stack gap="xs">
                    {row.expectedAnswer && (
                      <>
                        <Text size="sm" fw={600}>
                          {row.expectedLabel}
                        </Text>
                        <ExamText block text={row.expectedAnswer} />
                      </>
                    )}
                    {row.explanationText && (
                      <>
                        <Text size="sm" fw={600}>
                          {row.explanationLabel}
                        </Text>
                        <ExamText block text={row.explanationText} />
                      </>
                    )}
                  </Stack>
                )}
              </Stack>
            </Paper>
          );
        })}
        {onSave && !submitted && questions.length > 0 && (
          <Group justify="flex-end">
            <Button variant="default" loading={saving} onClick={() => onSave({ ...exam, answers })}>
              {t({ en: 'Save answers', zh: '保存答案' })}
            </Button>
            <Button
              loading={saving}
              disabled={progress.answered !== progress.total}
              onClick={() => onSave({ ...exam, answers, submitted: true })}
            >
              {t({ en: 'Submit exam', zh: '提交考试' })}
            </Button>
          </Group>
        )}
      </Stack>
    </div>
  );
}

function ExamText({ text, block = false }: { text: string; block?: boolean }) {
  return <RichText text={text} inline={!block} />;
}
