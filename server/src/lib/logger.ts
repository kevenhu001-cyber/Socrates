/**
 * Structured JSON logger.
 *
 * Output format (one line per call, parseable by Loki / Vector / journald):
 *
 *   {"t":"2026-07-13T00:00:00.123Z","level":"info","msg":"chat_stream_open",
 *    "rid":"7aa94806-...","uid":"5c9c18...","module":"chat",
 *    "extra":{"model":"gpt-4o","sessionId":"..."}}
 *
 * Design choices:
 *   - JSON-line output is universally greppable AND parseable, so the
 *     same stream works for `grep rid=foo /var/log/socrates.log` and
 *     for shipping into a real aggregator. We deliberately don't pull
 *     in winston/pino — the extra dep isn't worth the lines we'd save.
 *   - `req.log` is a thin facade over a child() that pins rid + uid +
 *     path. Calling `req.log.info(msg, extra)` on a route handler is
 *     cheaper than reading req.id manually.
 *   - The serializer redacts sensitive fields throughout the record.
 *     Callers should pass identifiers and metadata and keep credentials out
 *     of free-form messages.
 *   - Levels: debug / info / warn / error. `debug` is suppressed in
 *     production unless `LOG_LEVEL=debug` is set; `error` is never
 *     suppressed. The thresholds are computed once at module load so
 *     there's no per-call parse cost.
 */

// Field names are matched case-insensitively and without separators.
const SENSITIVE_KEYS = new Set([
  'authorization',
  'proxyauthorization',
  'cookie',
  'setcookie',
  'sid', // session cookie value (rare in extra, defensive)
  'csrf', // csrf token
  'password',
  'passwordhash',
  'key',
  'keyciphertext',
  'keyplaintext',
  'sessiontoken',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'xfigmatoken',
  'clientsecret',
  'argv',
  'cmdline',
  'commandline',
  'env',
  'environment',
  'email', // PII — callers should mask before passing
  'phone',
  'phonenumber',
]);

function serializeLog(value: unknown): string {
  return JSON.stringify(value, (key, entry: unknown) => {
    const field = key.replace(/[-_\s]/g, '').toLowerCase();
    return SENSITIVE_KEYS.has(field) || field.endsWith('apikey') ? '[REDACTED]' : entry;
  });
}

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

const envLevel = (
  process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug')
).toLowerCase();
const threshold = LEVELS[envLevel as keyof typeof LEVELS] || LEVELS.info;

/* Pick the underlying stream method — console.log writes to stdout
 * and is line-buffered in production; console.error goes to stderr,
 * which we want for warn/error so operators can split the streams. */
interface LogPayload {
  t: string;
  level: string;
  msg: string;
  extra?: Record<string, unknown>;
  [key: string]: unknown;
}

function emit(level: string, payload: Record<string, unknown>) {
  const line = serializeLog(payload);
  if (level === 'error' || level === 'warn') {
    process.stderr.write(line + '\n');
  } else {
    process.stdout.write(line + '\n');
  }
}

/**
 * Module-level (background-task) logger. Used by services that run
 * outside any HTTP request — startup, scheduled refresh, the Pyodide
 * pool warm-up. Pin a `module` label via `child({ module: 'chat' })`
 * so logs are filterable by source.
 *
 *   import { logger } from '../lib/logger.js';
 *   logger.info('pool_ready', { poolSize: 2 });
 */
function makeLogger(bindings: Record<string, unknown> = {}) {
  function log(level: keyof typeof LEVELS, msg: string, extra?: Record<string, unknown>) {
    if (LEVELS[level] < threshold) return;
    try {
      const payload: LogPayload = {
        t: new Date().toISOString(),
        level,
        msg: typeof msg === 'string' ? msg : serializeLog(msg),
        ...bindings,
      };
      if (extra !== undefined) payload.extra = extra;
      emit(level, payload);
    } catch {
      // Serialization errors can themselves contain sensitive input.
      process.stderr.write(`[logger-fallback] ${level} log record could not be emitted\n`);
    }
  }
  return {
    debug: (msg: string, extra?: Record<string, unknown>) => log('debug', msg, extra),
    info: (msg: string, extra?: Record<string, unknown>) => log('info', msg, extra),
    warn: (msg: string, extra?: Record<string, unknown>) => log('warn', msg, extra),
    error: (msg: string, extra?: Record<string, unknown>) => log('error', msg, extra),
    child(extraBindings: Record<string, unknown>) {
      return makeLogger({ ...bindings, ...extraBindings });
    },
  };
}

export const logger = makeLogger();

/**
 * Build a request-scoped logger. Pass it to route handlers as
 * `req.log` so every log line carries rid + uid + path automatically.
 *
 *   app.use((req, _res, next) => { req.log = createReqLogger(req); next(); });
 *
 *   router.post('/foo', (req, res) => {
 *     req.log.info('foo_start', { bar: 1 });
 *     ...
 *   });
 */
interface ReqLike {
  id?: string;
  method?: string;
  path?: string;
  userId?: string;
  log?: ReturnType<typeof makeLogger>;
}

export function createReqLogger(req: ReqLike) {
  const bindings: Record<string, unknown> = {
    rid: req.id || 'no-id',
    method: req.method,
    path: req.path,
  };
  if (req.userId) bindings.uid = req.userId;
  return makeLogger(bindings);
}

/**
 * Convenience: get-or-create `req.log`. Some middleware runs before
 * the request-id middleware (e.g. helmet) and won't have a logger
 * pre-attached. This helper ensures we never crash on `req.log.info`.
 */
export function reqLog(req: ReqLike) {
  if (req && req.log) return req.log;
  return createReqLogger(req || {});
}
