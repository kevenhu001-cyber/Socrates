/** Public web photos are proxied raster previews with original-page attribution. */
import { queryText, searchUiImages } from '../../../../services/intelligentUiMedia.js';
import type { ToolExecutor, ToolExecutionResult } from './types.js';
import type { ToolResult } from '../types.js';

export function createImageSearchExecutor(search = searchUiImages): ToolExecutor {
  return async (args, call, ctx): Promise<ToolExecutionResult> => {
    const { emitter } = ctx;
    let query: string;
    try {
      query = queryText(args.query || args.q || args.search_query || args.keyword);
    } catch {
      // Invalid input must not call any public search provider.
      const result: ToolResult = {
        status: 'failed',
        error: 'invalid_query',
        errorCode: 'invalid_query',
        retryable: true,
      };
      emitter.event('tool_result', { id: call.id, ok: false, ...result });
      return { result };
    }

    const requested = Number(args.count);
    const count = Number.isFinite(requested) ? Math.max(1, Math.min(8, Math.trunc(requested))) : 4;
    emitter.event('tool_progress', { id: call.id, phase: 'searching', elapsedMs: 0 });

    try {
      const results = (await search(query)).slice(0, count);
      // The UI renders these results at the call's paragraph automatically. The model
      // only needs the titles and sources to describe them, not thumbnail/CDN URLs.
      const output = results.length
        ? results
            .map((image, index) => `${index + 1}. ${image.title} — ${image.sourceUrl}`)
            .join('\n') +
          '\nThe selected web images are displayed inline with the answer automatically.'
        : 'No suitable web images were found; do not invent or embed a URL.';
      const result: ToolResult = { status: 'completed', output, results, retryable: false };
      emitter.event('tool_result', { id: call.id, ok: true, ...result });
      return { result };
    } catch {
      // Separate upstream unavailability from a completed result with no suitable images.
      const result: ToolResult = {
        status: 'failed',
        error: 'image_search_unavailable',
        errorCode: 'image_search_unavailable',
        output:
          'Web image search is temporarily unavailable; continue with prose and do not invent images.',
        retryable: true,
      };
      emitter.event('tool_result', { id: call.id, ok: false, ...result });
      return { result };
    }
  };
}

export const executeImageSearch = createImageSearchExecutor();
