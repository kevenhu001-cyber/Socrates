import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';
import { DirectoryHeader } from '../workspace/DirectoryFrame';
import directory from '../workspace/directory.module.css';
import {
  examAnswerValue,
  examAnswersOf,
  examAnsweredIndices,
  examProgress,
  examResults,
  parseExamQuestions,
  type ExamAnswerValue,
} from '@socrates/core/examModel';
import type { ExamData } from '@socrates/contracts';

import { Card } from '@heroui/react/card';
import { Badge, Progress } from '../../ui/Status';
import { Alert } from '../../ui/Alert';
import { AnswerChoicePanel } from '../../ui/AnswerChoicePanel';
import { Radio } from '../../ui/ChoiceControls';
import { Textarea } from '../../ui/Fields';
import { useEffect, useRef, useState } from 'react';
import styles from './exam.module.css';
import { RichText } from '../chat/RichText';

import { useLanguage } from '../../lib/language';

export function ExamSheet({
  exam,
  onSave,
  saving,
  error,
}: Readonly<{
  exam: ExamData;
  onSave?: (exam: ExamData) => void;
  saving?: boolean;
  error?: string;
}>) {
  const t = useLanguage();
  const [answers, setAnswers] = useState(() => examAnswersOf(exam));
  const submitted = Boolean(exam.submitted);
  const readOnly = !onSave || submitted;
  const questions = parseExamQuestions(exam);
  const progress = examProgress(questions, answers);
  const answered = new Set(examAnsweredIndices(questions, answers));
  const result = submitted ? examResults(questions, answers, (en, zh) => t({ en, zh })) : null;
  const summary = useRef<HTMLDivElement>(null);
  const wasSubmitted = useRef(submitted);
  useEffect(() => {
    if (submitted && !wasSubmitted.current) summary.current?.focus();
    wasSubmitted.current = submitted;
  }, [submitted]);
  const pending = result ? result.total - result.graded : 0;
  const firstReview = result?.questions.findIndex((row) => row.isCorrect === null) ?? -1;

  function jump(index: number) {
    const target = document.getElementById(`exam-q-${questions[index].index}`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }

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
        {questions.length > 0 &&
          (result ? (
            <div className={styles.result} ref={summary} tabIndex={-1}>
              <div>
                {result.percent !== null && (
                  <strong>
                    {result.correct} / {result.graded} {result.correctLabel} · {result.percent}%
                  </strong>
                )}
                {pending > 0 && (
                  <p>
                    {t({
                      en: `${pending} awaiting review. Not included in the score.`,
                      zh: `${pending} 题待复核，不计入自动评分。`,
                    })}
                  </p>
                )}
              </div>
              {firstReview >= 0 && (
                <HeroButton variant="secondary" onPress={() => jump(firstReview)}>
                  {t({ en: 'Review answers', zh: '核对答案' })}
                </HeroButton>
              )}
            </div>
          ) : (
            <Progress
              value={progress.total ? (progress.answered / progress.total) * 100 : 0}
              aria-label={t({ en: 'Questions answered', zh: '答题进度' })}
            />
          ))}
        {questions.length > 1 && (
          <fieldset
            className="flex items-center flex-wrap"
            style={{ gap: 4, margin: 0, padding: 0, border: 0 }}
            aria-label={t({ en: 'Jump to question', zh: '跳转到题目' })}
          >
            {questions.map((question, index) => {
              const row = result?.questions[index];
              let variant: 'danger' | 'tertiary' | 'ghost' | 'outline' = 'ghost';
              if (row?.isCorrect === false) variant = 'danger';
              else if (row?.isCorrect === null) variant = 'outline';
              else if (answered.has(question.index) || row) variant = 'tertiary';
              const label = t({ en: `Question ${index + 1}`, zh: `第 ${index + 1} 题` });
              return (
                <HeroButton
                  key={question.index}
                  size="sm"
                  variant={variant}
                  aria-label={row ? `${label}: ${row.statusLabel}` : label}
                  onPress={() => jump(index)}
                >
                  {index + 1}
                </HeroButton>
              );
            })}
          </fieldset>
        )}
        {questions.map((question, index) => {
          const row = result?.questions[index];
          const answer = answers[question.index];
          const selection = examAnswerValue(question, answer);
          const heading = t({ en: `Question ${index + 1}`, zh: `第 ${index + 1} 题` });
          return (
            <Card
              className={`${directory.sheet} ${styles.question}`}
              key={question.index}
              id={`exam-q-${question.index}`}
              tabIndex={-1}
              aria-label={heading}
            >
              <div className="flex flex-col" style={{ gap: '0.75rem' }}>
                <div
                  className="flex items-center flex-wrap gap-4"
                  style={{ justifyContent: 'space-between' }}
                >
                  <Typography.Heading level={2}>{heading}</Typography.Heading>
                  {row && (
                    <Badge color={row.isCorrect === null ? 'gray' : row.isCorrect ? 'teal' : 'red'}>
                      {row.statusLabel}
                    </Badge>
                  )}
                </div>
                <ExamText block text={question.prompt} />
                {question.type === 'multiple-choice' ? (
                  <Radio.Group
                    aria-label={heading}
                    value={String(selection ?? '')}
                    onChange={(selected) => put(question.index, Number(selected))}
                  >
                    <AnswerChoicePanel
                      selectedKey={selection === undefined || submitted ? undefined : String(selection)}
                    >
                      {question.options.map((option, i) => (
                        <Radio
                          key={option.letter}
                          value={String(i)}
                          data-study-choice={String(i)}
                          data-study-selected={!submitted && selection === i ? 'true' : undefined}
                          data-mark={
                            row && row.isCorrect !== null && row.options[i]?.isCorrect
                              ? 'correct'
                              : row?.isCorrect === false && selection === i
                                ? 'incorrect'
                                : undefined
                          }
                          className={styles.choice}
                          disabled={readOnly || saving}
                          label={<ExamText text={`${option.letter}. ${option.text}`} />}
                        />
                      ))}
                    </AnswerChoicePanel>
                  </Radio.Group>
                ) : (
                  <Textarea
                    aria-label={heading}
                    value={String(answer ?? '')}
                    disabled={readOnly || saving}
                    onChange={(event) => put(question.index, event.currentTarget.value)}
                    autosize
                    minRows={question.type === 'fill-blank' ? 1 : 2}
                    className={styles.answerField}
                    placeholder={readOnly ? undefined : t({ en: 'Enter your answer', zh: '输入答案' })}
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
          <div className={styles.actions}>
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

function ExamText({ text, block = false }: Readonly<{ text: string; block?: boolean }>) {
  return <RichText text={text} inline={!block} />;
}
