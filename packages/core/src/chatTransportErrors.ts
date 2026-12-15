/* Chat transport error taxonomy.
 *
 * Extracted from transport.ts: the error class, the SSE/HTTP error-frame
 * parsers, and the retry classification rules. transport.ts keeps the
 * stream lifecycle; this module owns "what kind of failure is this and
 * may it be retried". */

/** Public projection of the server's structured SSE error frame. */
export interface ChatStreamErrorDetails {
  message: string;
  status?: number;
  code?: string;
  retryable?: boolean;
  upstreamStatus?: number;
  retryAfterMs?: number;
}

export interface ChatTransportErrorInit {
  status?: number;
  code?: string | null;
  retryable?: boolean;
  upstreamStatus?: number;
  retryAfterMs?: number;
  body?: unknown;
  reason?: unknown;
}

/**
 * Error shape shared by HTTP failures, read failures and `event: error`
 * frames. It mirrors the server's machine-readable contract so callers can
 * distinguish quota/auth failures from transient transport failures.
 */
export class ChatTransportError extends Error {
  readonly isChatTransportError = true;
  status?: number;
  code: string | null = null;
  retryable?: boolean;
  upstreamStatus?: number;
  retryAfterMs?: number;
  body?: unknown;
  reason?: unknown;

  constructor(message: string, init: ChatTransportErrorInit = {}) {
    super(message || 'stream request failed');
    this.name = 'ChatTransportError';
    if (init.status != null) this.status = init.status;
    if (init.code !== undefined) this.code = init.code;
    if (init.retryable !== undefined) this.retryable = init.retryable;
    if (init.upstreamStatus != null) this.upstreamStatus = init.upstreamStatus;
    if (init.retryAfterMs != null) this.retryAfterMs = init.retryAfterMs;
    if (init.body !== undefined) this.body = init.body;
    if (init.reason !== undefined) this.reason = init.reason;
  }

  toDetails(): ChatStreamErrorDetails {
    const details: ChatStreamErrorDetails = { message: this.message };
    if (typeof this.status === 'number' && this.status >= 100 && this.status <= 599) {
      details.status = this.status;
    }
    if (this.code) details.code = this.code;
    if (typeof this.retryable === 'boolean') details.retryable = this.retryable;
    if (typeof this.upstreamStatus === 'number') details.upstreamStatus = this.upstreamStatus;
    if (typeof this.retryAfterMs === 'number') details.retryAfterMs = this.retryAfterMs;
    return details;
  }
}

export function errorFromPayload(payload: unknown): ChatTransportError {
  const record = isRecord(payload) ? payload : {};
  let message: string;

  if (typeof record.error === 'string') message = record.error;
  else if (isRecord(record.error) && typeof record.error.message === 'string') {
    message = record.error.message;
  } else if (typeof record.message === 'string') message = record.message;
  else if (typeof payload === 'string') message = payload;
  else {
    try {
      message = JSON.stringify(payload) ?? '';
    } catch {
      message = 'stream request failed';
    }
  }

  return new ChatTransportError(message || 'stream request failed', {
    status: numberOrUndefined(record.status),
    code: typeof record.code === 'string' ? record.code : undefined,
    retryable: typeof record.retryable === 'boolean' ? record.retryable : undefined,
    upstreamStatus: numberOrUndefined(record.upstreamStatus),
    retryAfterMs: numberOrUndefined(record.retryAfterMs),
    body: isRecord(payload) ? payload : undefined,
  });
}

export async function errorFromResponse(response: Response): Promise<ChatTransportError> {
  let text = '';
  let body: unknown = null;

  try {
    text = await response.text();
  } catch {
    /* empty-catch: intentional — the status line is still a useful error */
  }
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  const record = isRecord(body) ? body : {};
  const nestedError = isRecord(record.error) ? record.error : null;
  const raw = record.message ?? record.detail ?? record.error ?? text;
  const message =
    typeof raw === 'string' && raw
      ? raw
      : nestedError && typeof nestedError.message === 'string'
        ? nestedError.message
        : response.statusText || `HTTP ${response.status}`;
  const code =
    typeof record.code === 'string'
      ? record.code
      : nestedError && typeof nestedError.code === 'string'
        ? nestedError.code
        : null;

  return new ChatTransportError(message.slice(0, 200), {
    status: response.status,
    code,
    retryable: typeof record.retryable === 'boolean' ? record.retryable : undefined,
    upstreamStatus: numberOrUndefined(record.upstreamStatus),
    retryAfterMs: numberOrUndefined(record.retryAfterMs),
    body: body ?? undefined,
  });
}

export function normalizeError(error: unknown, signal?: AbortSignal | null): ChatTransportError {
  if (error instanceof ChatTransportError) return error;
  if (signal?.aborted) return abortedError(signal.reason);

  const record = isRecord(error) ? error : {};
  const body = isRecord(record.body) ? record.body : undefined;
  const status = numberOrUndefined(record.status) ?? numberOrUndefined(record.statusCode);
  const rawMessage = record.message ?? body?.message ?? error;
  const message =
    typeof rawMessage === 'string' && rawMessage ? rawMessage : 'model request failed';

  if (record.name === 'AbortError') {
    return new ChatTransportError(message || 'request was interrupted', {
      status: 0,
      code: 'ABORTED',
      reason: signal?.reason,
      body,
    });
  }

  return new ChatTransportError(message, {
    status: status ?? 0,
    code: typeof record.code === 'string' ? record.code : undefined,
    retryable:
      typeof record.retryable === 'boolean'
        ? record.retryable
        : typeof body?.retryable === 'boolean'
          ? body.retryable
          : undefined,
    body,
  });
}

export function abortedError(reason?: unknown): ChatTransportError {
  return new ChatTransportError('request was interrupted', {
    status: 0,
    code: 'ABORTED',
    reason,
  });
}

const NON_RETRYABLE_CODE =
  /MONTHLY_LIMIT|QUOTA|INVALID[_ -]?API[_ -]?KEY|AUTH|UNAUTHORIZED|FORBIDDEN|INVALID[_ -]?REQUEST|MODEL_MODE_UNSUPPORTED|CONTENT[_ -]?POLICY|BAD[_ -]?REQUEST/;

const NON_RETRYABLE_MESSAGE =
  /monthly limit|quota exhausted|invalid api key|authentication failed|unauthorized|forbidden|invalid request|content policy/;

const RETRYABLE_STATUS = new Set([408, 425, 429]);

export function isRetryable(
  error: ChatTransportError,
  semanticActivity: boolean,
  signal?: AbortSignal | null,
): boolean {
  if (semanticActivity || isCancellation(error, signal)) return false;
  if (error.retryable === false) return false;

  const code = String(error.code ?? '').toUpperCase();
  if (NON_RETRYABLE_CODE.test(code)) return false;

  if (typeof error.status === 'number' && error.status > 0) {
    if (RETRYABLE_STATUS.has(error.status)) return true;
    if (error.status >= 500 && error.status <= 599) return true;
    return false;
  }

  if (NON_RETRYABLE_MESSAGE.test(error.message.toLowerCase())) return false;
  return true;
}

export function isCancellation(error: unknown, signal?: AbortSignal | null): boolean {
  if (signal?.aborted) return true;
  const record = isRecord(error) ? error : {};
  return record.code === 'ABORTED' && record.name === 'AbortError';
}

export function isClaimConflict(error: ChatTransportError): boolean {
  const body = isRecord(error.body) ? error.body : {};
  const status = error.status ?? numberOrUndefined(body.status);
  const code = String(error.code ?? body.code ?? '').toUpperCase();
  const message = String(error.message ?? body.message ?? body.error ?? '').toLowerCase();
  return (
    status === 409 ||
    code === 'CONFLICT' ||
    message.includes('already been claimed') ||
    message.includes('already bound')
  );
}

export function retryReason(error: ChatTransportError): string {
  const status = error.status && error.status > 0 ? `${error.status} ` : '';
  return `${status}${error.message}`.replace(/\s+/g, ' ').trim().slice(0, 240);
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function numberOrUndefined(value: unknown): number | undefined {
  if (value == null || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}
