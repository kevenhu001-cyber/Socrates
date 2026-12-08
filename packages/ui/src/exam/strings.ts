/**
 * Exam surface copy. Hosts translate; the English table keeps native builds
 * and tests readable. Function entries take the numbers the surface knows.
 */
import type { ExamQuestionType } from '@socrates/core';

export interface ExamSetupStrings {
  heroTitle: string;
  heroDescription: string;
  topic: string;
  topicPlaceholder: string;
  model: string;
  modelPlaceholder: string;
  noModels: string;
  difficulty: string;
  count: string;
  fewer: string;
  more: string;
  types: string;
  typesHelp: string;
  typeLabels: Record<'mc' | 'fb' | 'sa', string>;
  instructions: string;
  instructionsPlaceholder: string;
  difficulties: Record<string, string>;
}

export interface ExamQuestionStrings {
  number(n: number, total: number): string;
  type: Record<ExamQuestionType, string>;
  answerLabel(n: number): string;
  answerPlaceholder: string;
  missing: string;
}

export interface ExamNavStrings {
  previous: string;
  next: string;
  answered: string;
}

export interface ExamStrings {
  setup: ExamSetupStrings;
  questions: ExamQuestionStrings;
  nav: ExamNavStrings;
}

export const defaultExamStrings: ExamStrings = {
  setup: {
    heroTitle: 'Create a practice exam',
    heroDescription:
      'Choose a topic, difficulty, and question types.',
    topic: 'Topic',
    topicPlaceholder: 'e.g. Linear Algebra, World War II...',
    model: 'Model',
    modelPlaceholder: 'Select a model',
    noModels: 'No models available',
    difficulty: 'Difficulty',
    count: 'Questions',
    fewer: 'Fewer',
    more: 'More',
    types: 'Question types',
    typesHelp: 'Select at least one type.',
    typeLabels: { mc: 'Multiple choice', fb: 'Fill in the blank', sa: 'Short answer' },
    instructions: 'Instructions (optional)',
    instructionsPlaceholder: 'Specific topics to cover, or leave blank...',
    difficulties: {
      beginner: 'Beginner',
      intermediate: 'Intermediate',
      hard: 'Hard',
      expert: 'Expert',
    },
  },
  questions: {
    number: (n, total) => `Question ${n} / ${total}`,
    type: {
      'multiple-choice': 'Multiple choice',
      'fill-blank': 'Fill blank',
      'short-answer': 'Short answer',
    },
    answerLabel: (n) => `Answer for question ${n}`,
    answerPlaceholder: 'Type your answer…',
    missing: 'Answer every question before submitting.',
  },
  nav: {
    previous: 'Previous question',
    next: 'Next question',
    answered: 'answered',
  },
};
