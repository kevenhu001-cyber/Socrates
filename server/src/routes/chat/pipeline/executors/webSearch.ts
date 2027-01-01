/**
 * web_search executor.
 *
 * results are formatted as a numbered list with
 * source IDs for structured claim annotations and source previews.
 * Searches are idempotent and provider/network failures are often
 * transient, so it retries once; code execution deliberately does not
 * use this path because repeating it may have side effects.
 */

import {
  webSearch,
  WebSearchUnavailableError,
  WEB_SEARCH_CITATION_GUIDANCE,
} from '../../../../services/webSearch.js';
import type { ToolExecutor, ToolExecutionResult } from './types.js';
import type { ToolResult, WebSearchError } from '../types.js';

export const executeWebSearch: ToolExecutor = async (
  args,
  call,
  ctx,
): Promise<ToolExecutionResult> => {
  const { emitter, req } = ctx;
  let result: ToolResult;

  const searchQuery = String(
    args.query || args.q || args.search_query || args.keyword || '',
  ).trim();
  /* Schema declares minimum:1, but argument validation is best-effort —
     don't fan out an empty query across every engine. */
  if (!searchQuery) {
    result = {
      status: 'failed',
      error: 'missing_query',
      errorCode: 'invalid_query',
      retryable: true,
    };
    emitter.event('tool_result', {
      id: call.id,
      ok: false,
      status: 'failed',
      output: '',
      error: 'missing_query',
      errorCode: 'invalid_query',
      retryable: true,
      userMessage: '搜索关键词为空。',
      detail: 'Provide a non-empty `query` string.',
    });
    return { result };
  }
  const requestedCount = Number(args.count);
  const searchCount = Number.isFinite(requestedCount)
    ? Math.min(12, Math.max(1, Math.trunc(requestedCount)))
    : 6;
  let searchResults: Awaited<ReturnType<typeof webSearch>> | null = null;
  let searchError: WebSearchError | null = null;
  emitter.event('tool_progress', { id: call.id, phase: 'searching', elapsedMs: 0 });
  for (let attempt = 0; attempt < 2; attempt++) {
    if (ctx.abortSignal.aborted) return { result: { status: 'cancelled', retryable: false } };
    if (attempt > 0) emitter.event('tool_progress', { id: call.id, phase: 'retrying' });
    try {
      searchResults = await webSearch(searchQuery, searchCount, {
        userId: req.userId ?? undefined,
        locale:
          ((req.headers['accept-language'] || '') as string).split(',')[0].trim() || undefined,
      });
      searchError = null;
      break;
    } catch (err) {
      searchError = err as WebSearchError;
      /* Retry only a first-attempt error the engine marked transient.
         Falling through without `break` used to retry `retryable:false`
         failures too — doubling the cost of hard failures. Don't repeat a
         successful first page just because its optional page failed. */
      if (err instanceof WebSearchUnavailableError && err.scope === 'optional_page') break;
      if (attempt === 0 && !ctx.abortSignal.aborted && searchError?.retryable === true) continue;
      break;
    }
  }

  if (ctx.abortSignal.aborted) return { result: { status: 'cancelled', retryable: false } };

  if (searchError) {
    const detail =
      searchError.diagnostics || String((searchError && searchError.message) || searchError);
    const diagnostic = typeof detail === 'string' ? detail : '';
    result = {
      status: 'failed',
      error: searchError.code || String((searchError && searchError.message) || searchError),
      errorCode: searchError.code || 'web_search_failed',
      retryable: searchError.retryable === true,
      userMessage: diagnostic.startsWith('missing_tinyfish_api_key')
        ? '服务器尚未配置 TinyFish API Key，暂时无法搜索。'
        : diagnostic.startsWith('tinyfish_unauthorized')
          ? 'TinyFish API Key 无效，请检查服务器配置。'
          : diagnostic.startsWith('tinyfish_quota_exceeded')
            ? 'TinyFish 搜索额度不足，请稍后或充值后再试。'
            : diagnostic.startsWith('tinyfish_rate_limited')
              ? 'TinyFish 搜索请求过于频繁，请稍后再试。'
              : diagnostic.startsWith('tinyfish_timeout')
                ? 'TinyFish 搜索超时，请稍后再试。'
                : '搜索暂时无法完成，请稍后重试。',
      detail,
    };
    emitter.event('tool_result', {
      id: call.id,
      ok: false,
      status: 'failed',
      output: '',
      results: [],
      error: result.error,
      errorCode: result.errorCode,
      retryable: result.retryable,
      userMessage: result.userMessage,
      detail,
    });
    return { result };
  }

  if (searchResults && searchResults.length > 0) {
    const sources = ctx.publicRuntime?.registerSources(searchResults) || [];
    const blocks = searchResults.map((r, i) => {
      const idx = i + 1;
      const title = String(r.title || '').slice(0, 240);
      const url = String(r.url || '');
      const snippet = String(r.snippet || '').slice(0, 400);
      const date = r.date ? `    Date: ${String(r.date).slice(0, 30)}\n` : '';
      const source = r.source ? `    Source: ${r.source}\n` : '';
      let normalizedUrl = '';
      try {
        normalizedUrl = new URL(url).href;
      } catch {
        /* empty-catch: intentional — an invalid search URL never receives a source ID */
      }
      const registered = sources.find((entry) => entry.url === normalizedUrl);
      return `[${idx}] ${title}${registered ? `\n    Source ID: ${registered.id}` : ''}\n    URL: ${url}\n${date}${source}    Snippet: ${snippet}`;
    });
    const footer = `\n\n${WEB_SEARCH_CITATION_GUIDANCE}`;
    const output = blocks.join('\n\n') + footer;
    const partial = searchResults.diagnostics[0]?.status === 'partial';
    result = {
      status: 'completed',
      output: partial
        ? output + '\n\nThis is a partial set of results; do not assume the search was exhaustive.'
        : output,
      results: searchResults,
      retryable: false,
    };
    emitter.event('tool_result', {
      id: call.id,
      ok: true,
      status: 'completed',
      output,
      retryable: false,
      results: searchResults.map((r) => ({
        title: r.title,
        url: r.url,
        snippet: r.snippet,
        date: r.date,
        source: r.source || null,
        matchedQuery: r.matchedQuery || searchQuery,
      })),
    });
    return { result };
  }

  result = {
    status: 'completed',
    output:
      'No search results found. Try a shorter, more specific query, or wait a few minutes if you just queried the same topic.',
    results: [],
    retryable: false,
  };
  emitter.event('tool_result', {
    id: call.id,
    ok: true,
    status: 'completed',
    output: result.output,
    results: [],
    retryable: false,
  });
  return { result };
};
