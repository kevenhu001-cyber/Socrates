import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../../db/index.js';
import { projects, scheduledTasks, sessions } from '../../db/schema/index.js';
import { isUuid } from '../../lib/validate.js';
import { TOOL_NAMES } from '../tools/toolNames.js';

const FREQUENCIES = ['once', 'hourly', 'daily', 'weekly', 'monthly'] as const;
const scheduledTaskArguments = z.object({
  title: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(8000),
  frequency: z.enum(FREQUENCIES),
  nextRunAt: z.string().datetime({ offset: true }),
});

export const SCHEDULE_TASK_TOOL = {
  type: 'function',
  function: {
    name: TOOL_NAMES.scheduleTask,
    description:
      'Create a real background task only when the user asks to schedule future work. Convert their request into a short title and self-contained instructions. Ask in chat if the task or schedule is unclear. The background runner can generate text and reminders using the instructions. It has no live web, inbox, connected apps or file access. If the requested task needs these, explain the limitation and ask about a supported alternative before scheduling. Return the saved first run and frequency to the user. Never claim success before this tool succeeds.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 120 },
        prompt: {
          type: 'string',
          minLength: 1,
          maxLength: 8000,
          description:
            'Standalone instructions in the user’s language, including necessary context.',
        },
        frequency: { type: 'string', enum: [...FREQUENCIES] },
        nextRunAt: {
          type: 'string',
          description:
            'The first future run as an ISO 8601 timestamp with an explicit offset or Z.',
        },
      },
      required: ['title', 'prompt', 'frequency', 'nextRunAt'],
      additionalProperties: false,
    },
  },
};

export class ScheduleTaskError extends Error {}

export async function createScheduledTaskFromChat(
  args: unknown,
  context: { userId: string; turnId: string; sessionId: string; projectId: string | null },
) {
  const parsed = scheduledTaskArguments.safeParse(args);
  if (!parsed.success) {
    throw new ScheduleTaskError(
      'Provide a title, instructions, frequency, and an ISO timestamp with an offset.',
    );
  }
  const { title, prompt, frequency, nextRunAt } = parsed.data;
  const firstRun = new Date(nextRunAt);
  const { userId, turnId, sessionId, projectId } = context;
  if (projectId && !isUuid(projectId))
    throw new ScheduleTaskError('The current project is unavailable.');
  // An identical call can be replayed after a connection loss. The UUID is
  // scoped to the durable turn and canonical arguments and doubles as the insert key.
  const key = createHash('sha256')
    .update(JSON.stringify([userId, turnId, title, prompt, frequency, firstRun.toISOString()]))
    .digest()
    .subarray(0, 16);
  key[6] = (key[6] & 0x0f) | 0x80;
  key[8] = (key[8] & 0x3f) | 0x80;
  const hex = key.toString('hex');
  const id = [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');

  return getDb().transaction(async (tx) => {
    const readTask = () =>
      tx
        .select()
        .from(scheduledTasks)
        .where(and(eq(scheduledTasks.id, id), eq(scheduledTasks.userId, userId)))
        .limit(1);
    const [existing] = await readTask();
    if (existing) return existing;
    if (firstRun.getTime() <= Date.now()) {
      throw new ScheduleTaskError('Choose a first run in the future.');
    }
    const [session] = await tx
      .select({ id: sessions.id, projectId: sessions.projectId })
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
      .limit(1);
    if (!session) throw new ScheduleTaskError('The current conversation is unavailable.');
    const boundProjectId = projectId ?? session.projectId;
    if (boundProjectId) {
      const [owned] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, boundProjectId), eq(projects.userId, userId)))
        .limit(1);
      if (!owned) throw new ScheduleTaskError('The current project is unavailable.');
    }
    const [inserted] = await tx
      .insert(scheduledTasks)
      .values({
        id,
        userId,
        title,
        prompt,
        frequency,
        sessionId,
        projectId: boundProjectId,
        agentKind: 'native',
        status: 'active',
        nextRunAt: firstRun,
        notificationConfig: { enabled: true, channels: [] },
      })
      .onConflictDoNothing({ target: scheduledTasks.id })
      .returning();
    const row = inserted ?? (await readTask())[0];
    if (!row) throw new Error('Scheduled task insert could not be confirmed');
    return row;
  });
}
