/**
 * resolve_mistake executor — closes the mistake-redo loop. A mistake can
 * only be resolved from the tutor session it was linked to by the redo
 * flow (`redo_session_id`): the model cannot guess foreign or unlinked
 * uuids into existence, and this check makes that structural rather than
 * incidental.
 */

import { and, eq } from 'drizzle-orm';
import { getDb } from '../../../../db/index.js';
import { mistakes } from '../../../../db/schema/index.js';
import { isUuid } from '../../../../lib/validate.js';
import type { ToolExecutionResult, ToolExecutor, ToolExecutorContext } from './types.js';
import type { ToolCall, ToolResult } from '../types.js';

function fail(
  ctx: ToolExecutorContext,
  call: ToolCall,
  errorCode: string,
  retryable: boolean,
  detail?: string,
): ToolExecutionResult {
  const result: ToolResult = { status: 'failed', error: errorCode, errorCode, retryable, detail };
  ctx.emitter.event('tool_result', {
    id: call.id,
    name: 'resolve_mistake',
    ok: false,
    status: 'failed',
    output: '',
    error: errorCode,
    errorCode,
    retryable,
    userMessage: '未能更新错题状态。',
    detail,
  });
  return { result };
}

export const executeResolveMistake: ToolExecutor = async (
  args,
  call,
  ctx,
): Promise<ToolExecutionResult> => {
  const userId = ctx.req.userId;
  const sessionId = ctx.sessionIdFromQuery;
  if (!userId || !sessionId) {
    return fail(
      ctx,
      call,
      'tutor_session_required',
      false,
      'This tool requires an authenticated Tutor session.',
    );
  }
  const mistakeId = typeof args.mistakeId === 'string' ? args.mistakeId.trim() : '';
  if (!isUuid(mistakeId)) {
    return fail(ctx, call, 'invalid_mistake_id', false, 'Provide the exact mistake id.');
  }
  try {
    const db = getDb();
    const [mistake] = await db
      .select({
        id: mistakes.id,
        userId: mistakes.userId,
        isResolved: mistakes.isResolved,
        redoSessionId: mistakes.redoSessionId,
      })
      .from(mistakes)
      .where(eq(mistakes.id, mistakeId))
      .limit(1);
    if (!mistake || mistake.userId !== userId) {
      return fail(ctx, call, 'mistake_not_found', false, 'The mistake was not found.');
    }
    if (mistake.redoSessionId !== sessionId) {
      return fail(
        ctx,
        call,
        'mistake_not_in_redo',
        false,
        'This mistake is not being reworked in this session.',
      );
    }
    if (!mistake.isResolved) {
      await db
        .update(mistakes)
        .set({ isResolved: true, resolvedAt: new Date() })
        .where(and(eq(mistakes.id, mistake.id), eq(mistakes.userId, userId)));
    }
    const output = mistake.isResolved
      ? 'Mistake was already resolved.'
      : 'Mistake marked as resolved. The learner corrected it in this session.';
    ctx.emitter.event('tool_result', {
      id: call.id,
      name: 'resolve_mistake',
      ok: true,
      status: 'completed',
      output,
    });
    return { result: { status: 'completed', output } };
  } catch (error) {
    return fail(
      ctx,
      call,
      'mistake_resolution_failed',
      true,
      String((error as Error).message || error).slice(0, 500),
    );
  }
};
