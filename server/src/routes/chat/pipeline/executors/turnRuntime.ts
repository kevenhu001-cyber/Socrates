import type { ToolExecutor } from './types.js';

function executor(
  name: 'cite_sources' | 'patch_intelligent_ui',
  method: 'citeSources' | 'patchUi',
): ToolExecutor {
  return async (args, call, ctx) => {
    const outcome = ctx.abortSignal.aborted
      ? { ok: false, error: 'Turn stopped' }
      : ctx.publicRuntime?.[method](args) || {
          ok: false,
          error: 'Public turn runtime unavailable',
        };
    // The dispatcher charges this failure after execution. Invite a new,
    // corrected patch only while there will still be a retry slot.
    const patchRetryable =
      name === 'patch_intelligent_ui' &&
      !ctx.abortSignal.aborted &&
      'retryable' in outcome &&
      outcome.retryable === true &&
      ctx.toolPolicy.remainingRetries(name) > 1;
    const result = outcome.ok
      ? { status: 'completed', output: outcome.output || '' }
      : {
          status: 'failed',
          errorCode: 'invalid_tool_arguments',
          error: outcome.error,
          output: '',
          retryable: patchRetryable || (name === 'cite_sources' && !ctx.abortSignal.aborted),
          ...(patchRetryable
            ? {
                correction: `${outcome.error}\nReview the current surface revision and node IDs. Send one corrected atomic patch, not the same failed call. Keep diagnostics internal.`,
              }
            : {}),
        };
    ctx.emitter.event('tool_result', { id: call.id, name, ok: outcome.ok, ...result });
    return { result };
  };
}
export const executeCiteSources = executor('cite_sources', 'citeSources');
export const executePatchIntelligentUi = executor('patch_intelligent_ui', 'patchUi');
