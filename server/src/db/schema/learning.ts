import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { mistakes, sessions } from './chat.js';

// A submitted exam is a single attempt. Keep the verdict even if the learner
// later removes its mistake; never copy their answer into a second archive.
export const examEvidence = pgTable(
  'exam_evidence',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    questionIndex: integer('question_index').notNull(),
    correct: boolean('correct').notNull(),
    mistakeId: uuid('mistake_id').references(() => mistakes.id, { onDelete: 'set null' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.sessionId, table.questionIndex] }),
    uniqueIndex('exam_evidence_mistake').on(table.mistakeId),
  ],
);

// Session-local identity avoids conflating homonyms across private projects.
export const learningConcepts = pgTable(
  'learning_concepts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    links: jsonb('links').notNull().default([]),
  },
  (table) => [uniqueIndex('learning_concepts_source').on(table.sessionId, table.name)],
);

export const recallEvidence = pgTable(
  'recall_evidence',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conceptId: uuid('concept_id')
      .notNull()
      .references(() => learningConcepts.id, { onDelete: 'cascade' }),
    grade: integer('grade').notNull(),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }).notNull(),
  },
  (table) => [index('recall_evidence_latest').on(table.conceptId, table.reviewedAt)],
);
