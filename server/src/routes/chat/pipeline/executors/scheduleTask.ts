import {
  createScheduledTaskFromChat,
  ScheduleTaskError,
} from '../../../../services/core/scheduledTaskCreation.js';
import type { ToolExecutor } from './types.js';

export const executeScheduleTask: ToolExecutor = async (args, call, ctx) => {
  const fail = (error: string, correction?: string) => {
    const result = {
      status: 'failed' as const,
      error,
      errorCode: error,
      correction,
      retryable: Boolean(correction),
    };
    ctx.emitter.event('tool_result', { id: call.id, name: 'schedule_task', ok: false, ...result });
    return { result };
  };
  if (!ctx.req.userId || !ctx.turnId || !ctx.sessionIdFromQuery) {
    return fail('schedule_requires_saved_chat');
  }
  try {
    const task = await createScheduledTaskFromChat(args, {
      userId: ctx.req.userId,
      turnId: ctx.turnId,
      sessionId: ctx.sessionIdFromQuery,
      projectId: ctx.projectIdFromBody,
    });
    const output = JSON.stringify({
      id: task.id,
      title: task.title,
      frequency: task.frequency,
      nextRunAt: task.nextRunAt,
      status: task.status,
    });
    ctx.emitter.event('tool_result', {
      id: call.id,
      name: 'schedule_task',
      ok: true,
      status: 'completed',
      output,
    });
    return { result: { status: 'completed', output } };
  } catch (error) {
    if (error instanceof ScheduleTaskError)
      return fail('schedule_invalid_arguments', error.message);
    console.warn('[schedule_task] could not save task', { turnId: ctx.turnId });
    return fail('schedule_save_failed');
  }
};
