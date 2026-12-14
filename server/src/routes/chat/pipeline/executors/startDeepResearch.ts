import {
  createResearchFromChat,
  ResearchCreationError,
} from '../../../../services/core/researchCreation.js';
import { TOOL_NAMES } from '../../../../services/tools/toolNames.js';
import type { ToolExecutor } from './types.js';

export const executeStartDeepResearch: ToolExecutor = async (args, call, ctx) => {
  const fail = (error: string, correction?: string) => {
    const result = {
      status: 'failed' as const,
      error,
      errorCode: error,
      correction,
      retryable: Boolean(correction),
    };
    ctx.emitter.event('tool_result', {
      id: call.id,
      name: TOOL_NAMES.startDeepResearch,
      ok: false,
      ...result,
    });
    return { result };
  };
  if (!ctx.req.userId || !ctx.turnId || !ctx.sessionIdFromQuery) {
    return fail('research_requires_saved_chat');
  }
  try {
    const job = await createResearchFromChat(args, {
      userId: ctx.req.userId,
      turnId: ctx.turnId,
      sessionId: ctx.sessionIdFromQuery,
      projectId: ctx.projectIdFromBody ?? null,
    });
    const output = JSON.stringify({
      id: job.id,
      status: job.status,
      query: job.query,
    });
    ctx.emitter.event('tool_result', {
      id: call.id,
      name: TOOL_NAMES.startDeepResearch,
      ok: true,
      status: 'completed',
      output,
    });
    return { result: { status: 'completed', output } };
  } catch (error) {
    if (error instanceof ResearchCreationError) {
      return fail('research_invalid_arguments', error.message);
    }
    console.warn('[start_deep_research] could not start research', { turnId: ctx.turnId });
    return fail('research_start_failed');
  }
};
