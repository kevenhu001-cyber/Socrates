import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { ExamData } from '@socrates/contracts';
import {
  examAnswersOf,
  examAnswerValue,
  gradeExam,
  parseExamQuestions,
} from '@socrates/core/examModel';
import type { Database } from '../db/index.js';
import { examEvidence, mistakes, type sessions } from '../db/schema/index.js';
import { BadRequest, Conflict } from '../lib/errors.js';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Source = Pick<
  typeof sessions.$inferSelect,
  'id' | 'kind' | 'examData' | 'projectId' | 'topic' | 'userId'
>;

function exam(value: unknown): ExamData | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as ExamData;
}

// Called with the original session locked. Never ingest imported scores or a
// re-save of a historical exam. Only the saved question set defines the key.
export async function archiveSubmission(tx: Transaction, before: Source, after: Source) {
  if (before.kind !== 'exam') return;
  const draft = exam(before.examData);
  const submitted = exam(after.examData);
  if (!draft) return;
  if (draft.submitted === true) {
    if (
      after.kind !== 'exam' ||
      submitted?.submitted !== true ||
      !isDeepStrictEqual(draft.questions, submitted.questions) ||
      !isDeepStrictEqual(draft.answers, submitted.answers)
    ) {
      throw new Conflict('Exam already submitted');
    }
    return;
  }
  if (after.kind !== 'exam' || submitted?.submitted !== true) return;
  if (!isDeepStrictEqual(draft.questions, submitted.questions)) {
    throw new Conflict('Exam questions changed; reload before submitting');
  }
  const questions = parseExamQuestions(draft);
  const answers = examAnswersOf(submitted);
  const grade = gradeExam(questions, answers);
  const evidence: (typeof examEvidence.$inferInsert)[] = [];
  const missed: (typeof mistakes.$inferInsert)[] = [];
  for (const question of questions) {
    const correct = grade.results[question.index];
    const raw = draft.questions?.[question.index];
    if (
      correct === null ||
      !raw ||
      typeof raw !== 'object' ||
      Array.isArray(raw) ||
      raw.type !== question.type ||
      !question.prompt.trim()
    )
      continue;
    const value = examAnswerValue(question, answers[question.index]);
    if (value === undefined || !String(value).trim()) continue;
    const choice = question.type === 'multiple-choice';
    const options = question.options.map((option) => `${option.letter}. ${option.text}`);
    const selected = choice ? options[Number(value)] : String(value);
    if (!selected) throw new BadRequest('Invalid exam selection');
    let mistakeId: string | null = null;
    // Project material must not enter the account-wide Tutor mistake context.
    if (!correct && !before.projectId && !after.projectId) {
      mistakeId = randomUUID();
      missed.push({
        id: mistakeId,
        sessionId: before.id,
        userId: before.userId,
        source: 'exam',
        nodeName: before.topic.trim().slice(0, 500) || null,
        questionContent: choice ? [question.prompt, ...options].join('\n\n') : question.prompt,
        userAnswer: selected,
        correctAnswer: choice
          ? options[question.options.findIndex((option) => option.letter === question.answer)]
          : question.answers.join(' / '),
      });
    }
    evidence.push({ sessionId: before.id, questionIndex: question.index, correct, mistakeId });
  }
  if (missed.length) await tx.insert(mistakes).values(missed);
  if (evidence.length) await tx.insert(examEvidence).values(evidence);
}
