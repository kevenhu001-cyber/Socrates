/**
 * Shared types for the chat stream pipeline (M2 of the LobeHub-alignment
 * plan). Extracted verbatim from `routes/chat/stream.ts` so each pipeline
 * stage can import them without depending on the route file.
 */

import type { Request } from 'express';

/** A fully-streamed tool call as delivered by streamChatCompletion's onToolUse. */
export type ToolCall = {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
};

/** A partial tool_call delta delivered by streamChatCompletion's onToolCallDelta. */
export type ToolCallDelta = {
  index: number;
  id?: string | null;
  name?: string | null;
  argumentsDelta?: string;
  arguments?: string;
  final?: boolean;
};

/** Structured result bag shared by every tool executor in the dispatch loop. */
export type ToolResult = {
  status?: string;
  error?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  retryable?: boolean;
  userMessage?: string | null;
  detail?: unknown;
  /** Schema + example text handed to the model when a call was rejected. */
  correction?: string | null;
  output?: string;
  stdout?: string;
  stderr?: string;
  exitCode?: number | null;
  durationMs?: number;
  diagnostics?: { stage?: string; template?: string | null; issuePaths?: string[] } | null;
  artifactFileIds?: Array<{ id?: string; name?: string; mimeType?: string | null }>;
  executionId?: string | null;
  visualization?: { template?: string; title?: string } | null;
  /** Validated Visualization v1 snapshots extracted from OpenUI source for clients without an OpenUI runtime. */
  visualizations?: Array<Record<string, unknown>>;
  plan?: { title?: string; steps?: unknown[] } | null;
  spec?: { title?: string; requirements?: unknown[] } | null;
  results?: unknown;
  [key: string]: unknown;
};

/** A single web-search result row. */
export type SearchResult = {
  title?: string;
  url?: string;
  snippet?: string;
  date?: string;
  source?: string | null;
  matchedQuery?: string;
};

/** The error shape thrown by the webSearch service. */
export type WebSearchError = {
  code?: string;
  message?: string;
  diagnostics?: unknown;
  retryable?: boolean;
};

/**
 * Messages flowing through the tool-calling loop: the prepared request
 * messages plus the assistant/tool messages the loop appends between hops.
 * Kept structurally loose to match the legacy `finalMessages` shape.
 */
export type StreamMessage = { role: string; content?: unknown; [key: string]: unknown };

/** A call after canonical-name resolution + argument repair. */
export interface PreparedCall {
  summary?: string;
  call: ToolCall;
  /** Canonical registry name when resolved, else the requested name. */
  toolName: string;
  registryEntry: ReturnType<
    ReturnType<
      typeof import('../../../services/tools/toolCapabilityCatalog.js').createToolRegistry
    >['get']
  > | null;
  args: Record<string, unknown>;
  /** Only set when this call owns a duplicate-guard registration. */
  registeredArgumentsHash?: string | null;
  rejection: {
    code: string;
    retryable: boolean;
    hint?: string;
    fieldErrors?: string;
    userMessage?: string;
  } | null;
}

/** Per-request pipeline context handed to every stage. */
export interface ChatStreamPipelineContext {
  req: Request & { userId?: string; user?: { tier?: string } | null };
  res: import('express').Response;
  /** The successful prepareChatRequest result. */
  prep: Exclude<
    Awaited<ReturnType<typeof import('../prepare/request.js').prepareChatRequest>>,
    { ok: false }
  >;
  sessionIdFromQuery: string | null;
  projectIdFromBody: string | null;
  /**
   * M1 async — detached turn binding. When set, the pipeline mirrors
   * content/reasoning/tool lifecycle frames into chat_turn_events,
   * checkpoints fullText/fullReasoning onto the turn row, and keeps
   * running detached when the SSE socket closes (the client re-attaches
   * with GET /api/chat-turns/:id/events?after=). Ownership is validated
   * in the route before the pipeline starts.
   */
  turnId?: string | null;
  executionSignal?: AbortSignal;
  /** Server-internal: the route has already claimed the prelude and execution. */
  executionClaimed?: boolean;
  /** Server-local milestones, starting before route authentication. */
  timing?: import('../../../lib/chatTiming.js').ChatTiming;
  /**
   * the tool context promise started by the route
   * shell alongside ownership/turn/prep, so the connector snapshot
   * reads overlap the RAG embedding round-trip instead of queueing
   * behind the whole prelude. The pipeline awaits it before the first
   * tool-loop hop (the tool definitions ship inside the first upstream
   * request); rejection propagates exactly as if it had been created
   * inside the pipeline. Optional so direct pipeline callers (tests)
   * keep working — when absent the pipeline creates it inline, giving
   * up only the overlap.
   */
  toolCtxPromise?: Promise<import('./toolContext.js').StreamToolContext>;
  /**
   * set when the route shell has already
   * written the SSE status line + headers + 32 KB prime comment
   * (helpers.writeSsePrime) before awaiting ownership/prep. The
   * pipeline skips its own writeHead + SSE_PRIME write when this is
   * true so the response is not committed twice. Undefined / false
   * keeps the legacy self-contained path so direct pipeline callers
   * (tests) still work.
   */
  ssePrimed?: boolean;
}
