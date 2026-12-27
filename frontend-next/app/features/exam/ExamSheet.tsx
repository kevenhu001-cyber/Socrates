import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';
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

import { Card } from '@heroui/react/card';
import { Badge, Progress } from '../../ui/Status';
import { Alert } from '../../ui/Alert';
import { Button } from '@heroui/react/button';
import { Radio } from '../../ui/ChoiceControls';
import { Textarea } from '../../ui/Fields';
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
      <div className="flex flex-col" style={{ gap: '1.25rem' }}>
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
          <div
            className="flex items-center flex-wrap"
            style={{ gap: 4 }}
            role="group"
            aria-label={t({ en: 'Jump to question', zh: '跳转到题目' })}
          >
            {questions.map((question, index) => {
              const answered =
                examAnswerValue(question, answers[question.index]) !== undefined &&
                String(examAnswerValue(question, answers[question.index]) ?? '') !== '';
              const row = result?.questions[index];
              return (
                <Button
                  key={question.index}
                  size="sm"
                  variant={
                    (row ? (row.isCorrect ? 'teal' : 'red') : undefined) === 'red'
                      ? 'danger'
                      : row
                        ? 'primary'
                        : answered
                          ? 'tertiary'
                          : 'ghost'
                  }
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
          </div>
        )}
        {questions.map((question, index) => {
          const row = result?.questions[index];
          const answer = answers[question.index];
          const heading = t({ en: `Question ${index + 1}`, zh: `第 ${index + 1} 题` });
          return (
            <Card className={directory.sheet} key={question.index} id={`exam-q-${question.index}`}>
              <div className="flex flex-col" style={{ gap: '0.75rem' }}>
                <div
                  className="flex items-center flex-wrap gap-4"
                  style={{ justifyContent: 'space-between' }}
                >
                  <Typography.Heading level={2}>{heading}</Typography.Heading>
                  {row && <Badge color={row.isCorrect ? 'teal' : 'red'}>{row.statusLabel}</Badge>}
                </div>
                <ExamText block text={question.prompt} />
                {question.type === 'multiple-choice' ? (
                  <Radio.Group
                    aria-label={heading}
                    value={String(examAnswerValue(question, answer) ?? '')}
                    onChange={(selected) => put(question.index, Number(selected))}
                  >
                    <div className="flex flex-col" style={{ gap: '0.75rem' }}>
                      {question.options.map((option, i) => (
                        <Radio
                          key={option.letter}
                          value={String(i)}
                          disabled={readOnly || saving}
                          label={<ExamText text={`${option.letter}. ${option.text}`} />}
                        />
                      ))}
                    </div>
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
                  <div className="flex flex-col" style={{ gap: '0.5rem' }}>
                    {row.expectedAnswer && (
                      <>
                        <Typography.Paragraph size="sm" style={{ fontWeight: 600 }}>
                          {row.expectedLabel}
                        </Typography.Paragraph>
                        <ExamText block text={row.expectedAnswer} />
                      </>
                    )}
                    {row.explanationText && (
                      <>
                        <Typography.Paragraph size="sm" style={{ fontWeight: 600 }}>
                          {row.explanationLabel}
                        </Typography.Paragraph>
                        <ExamText block text={row.explanationText} />
                      </>
                    )}
                  </div>
                )}
              </div>
            </Card>
          );
        })}
        {onSave && !submitted && questions.length > 0 && (
          <div className="flex items-center flex-wrap gap-4" style={{ justifyContent: 'flex-end' }}>
            <HeroButton
              variant="secondary"
              isPending={saving}
              onPress={() => onSave({ ...exam, answers })}
            >
              {saving ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Save answers', zh: '保存答案' })}
            </HeroButton>
            <HeroButton
              isPending={saving}
              isDisabled={progress.answered !== progress.total}
              onPress={() => onSave({ ...exam, answers, submitted: true })}
            >
              {saving ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Submit exam', zh: '提交考试' })}
            </HeroButton>
          </div>
        )}
      </div>
    </div>
  );
}

function ExamText({ text, block = false }: { text: string; block?: boolean }) {
  return <RichText text={text} inline={!block} />;
}
