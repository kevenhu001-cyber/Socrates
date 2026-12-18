/**
 * telemetry — opt-in OpenTelemetry tracing + request metrics.
 *
 * Why
 * ---
 * A chat turn crosses browser → nginx → Express → LLM provider → tool
 * executors → Postgres, and until now none of it was traced. "The answer was
 * slow" could mean the provider's first token was slow, or webSearch burned
 * its 12s budget, or the Pyodide worker cold-started, and there was no way to
 * tell them apart after the fact. `/api/health` plus a single-file logger
 * answers "is it up", not "why was that turn slow".
 *
 * Metrics ride the same switch: when the OTLP endpoint is set, a
 * PeriodicExportingMetricReader pushes `http.server.request.duration`
 * (histogram, seconds, attrs: method / route template / status code) every
 * 30 s alongside the traces. Unmatched paths collapse to 'unmatched' so
 * scanner traffic cannot explode label cardinality.
 *
 * Design constraints
 * ------------------
 * 1. DEFAULT NO-OP. With `OTEL_EXPORTER_OTLP_ENDPOINT` unset nothing is
 *    imported, no exporter is created and no background timer runs. The
 *    `@opentelemetry/api` package ships a no-op tracer, so the span helpers
 *    below stay valid without any SDK — the application code does not need to
 *    branch on whether tracing is on.
 * 2. NEVER A NEW FAILURE MODE. Initialisation is wrapped: a bad endpoint, a
 *    missing peer dependency or a version mismatch logs a warning and leaves
 *    the server running untraced. Observability that can take production down
 *    is a worse trade than no observability.
 * 3. The SDK is imported dynamically. That keeps ~49 MB of exporter and
 *    instrumentation code off the startup path of a deployment that does not
 *    use it.
 *
 * Enabling
 * --------
 *   OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4318   # required, turns it on
 *   OTEL_SERVICE_NAME=socrates-api                      # optional
 *   OTEL_TRACES_SAMPLER_ARG=0.1                         # optional, default 1.0
 *
 * The endpoint is the OTLP/HTTP base URL; the trace path is appended by the
 * exporter. HTTP (not gRPC) is deliberate: one fewer transport dependency, and
 * it traverses ordinary proxies.
 */
import { metrics, SpanStatusCode, trace, type Span } from '@opentelemetry/api';

const TRACER_NAME = 'socrates-api';

let started = false;
let shutdownHook: (() => Promise<void>) | null = null;

export function tracingEnabled(): boolean {
  return Boolean(process.env.OTEL_EXPORTER_OTLP_ENDPOINT);
}

/**
 * Initialise tracing if an endpoint is configured. Idempotent, and safe to
 * call before anything else in the process — instrumentation has to be
 * registered before the modules it patches are required, which is why
 * index.runtime.ts awaits this first.
 */
export async function startTracing(): Promise<void> {
  if (started || !tracingEnabled()) return;
  started = true;

  try {
    const [
      { NodeSDK },
      { OTLPTraceExporter },
      { OTLPMetricExporter },
      { PeriodicExportingMetricReader },
      { HttpInstrumentation },
      { ExpressInstrumentation },
      { PgInstrumentation },
      { resourceFromAttributes },
    ] = await Promise.all([
      import('@opentelemetry/sdk-node'),
      import('@opentelemetry/exporter-trace-otlp-http'),
      import('@opentelemetry/exporter-metrics-otlp-http'),
      import('@opentelemetry/sdk-metrics'),
      import('@opentelemetry/instrumentation-http'),
      import('@opentelemetry/instrumentation-express'),
      import('@opentelemetry/instrumentation-pg'),
      import('@opentelemetry/resources'),
    ]);

    const otlpBase = process.env.OTEL_EXPORTER_OTLP_ENDPOINT!.replace(/\/$/, '');
    const sdk = new NodeSDK({
      resource: resourceFromAttributes({
        'service.name': process.env.OTEL_SERVICE_NAME || TRACER_NAME,
        'service.version': process.env.npm_package_version || '0.0.0',
        'deployment.environment': process.env.NODE_ENV || 'development',
      }),
      traceExporter: new OTLPTraceExporter({
        url: `${otlpBase}/v1/traces`,
      }),
      /* Traces answer "why was THIS turn slow"; metrics answer "is the
         service degrading". Push interval is deliberately coarse — this
         exporter feeds a collector, not a per-request scrape. */
      metricReaders: [
        new PeriodicExportingMetricReader({
          exporter: new OTLPMetricExporter({ url: `${otlpBase}/v1/metrics` }),
          exportIntervalMillis: 30_000,
        }),
      ],
      instrumentations: [
        /* Ignore the endpoints that would otherwise dominate the trace volume
           without telling us anything: the health probe fires every few
           seconds and the status feed is polled by the public status page. */
        new HttpInstrumentation({
          ignoreIncomingRequestHook: (req) => {
            const url = req.url || '';
            return (
              url.startsWith('/api/health') ||
              url.startsWith('/api/status') ||
              url.startsWith('/api/_internal/metrics') ||
              url.startsWith('/api/v2/_internal/metrics')
            );
          },
        }),
        new ExpressInstrumentation(),
        /* Query text is recorded but parameter VALUES are not — bound
           parameters carry user content and encrypted API keys. */
        new PgInstrumentation({ enhancedDatabaseReporting: false }),
      ],
    });

    sdk.start();
    shutdownHook = () => sdk.shutdown();
    console.log('[otel] tracing enabled');
  } catch (_) {
    started = false;
    console.warn('[otel] tracing failed to start, continuing untraced');
  }
}

/** Flush pending spans on shutdown. No-op when tracing never started. */
export async function stopTracing(): Promise<void> {
  if (!shutdownHook) return;
  try {
    await shutdownHook();
  } catch (_) {
    console.warn('[otel] shutdown error');
  } finally {
    shutdownHook = null;
    started = false;
  }
}

/**
 * Run `fn` inside a span. When tracing is disabled this is the OTel API's
 * no-op tracer: the callback still runs, the span object is inert, and there
 * is no measurable overhead — so call sites never need an `if (enabled)`.
 *
 * Exceptions are recorded and the span is marked ERROR before rethrowing, so a
 * failed turn is visible as a failed span rather than a gap.
 */
export async function withSpan<T>(
  name: string,
  attributes: Record<string, string | number | boolean>,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  const tracer = trace.getTracer(TRACER_NAME);
  return tracer.startActiveSpan(name, { attributes }, async (span) => {
    try {
      const result = await fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (err) {
      span.recordException(err as Error);
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: err instanceof Error ? err.message : String(err),
      });
      throw err;
    } finally {
      span.end();
    }
  });
}

/** Attach an attribute to the active span, if any. Safe when untraced. */
export function annotateSpan(attributes: Record<string, string | number | boolean>): void {
  const span = trace.getActiveSpan();
  if (!span) return;
  for (const [k, v] of Object.entries(attributes)) span.setAttribute(k, v);
}

/* Instruments are created through the API's delegating meter: before the SDK
   registers a MeterProvider these are inert proxies, so call sites never
   branch on whether telemetry is on. */
const meter = metrics.getMeter(TRACER_NAME);
const requestDuration = meter.createHistogram('http.server.request.duration', {
  unit: 's',
  description: 'Duration of inbound HTTP requests, by method/route/status.',
});

/**
 * Record one completed request. Called from the requestTiming middleware in
 * app.ts (the same hook that feeds the status-page sampler), so streaming
 * responses are timed end-to-end rather than to first byte. `route` must be
 * the Express route template (req.baseUrl + req.route.path) — never the raw
 * URL — or user-supplied path segments would explode label cardinality.
 */
export function recordHttpMetrics(
  durationMs: number,
  route: string,
  method: string,
  statusCode: number,
): void {
  requestDuration.record(durationMs / 1000, {
    'http.request.method': method,
    'http.route': route || 'unmatched',
    'http.response.status_code': statusCode,
  });
}

/* One model call can require several POSTs; neither is a count of chat turns.
   Keep the two denominators separate and never label by endpoint or model. */
const providerCalls = meter.createCounter('socrates.llm.calls', {
  description: 'Completed model calls by mode, outcome and recovery path.',
});
const providerAttempts = meter.createCounter('socrates.llm.attempts', {
  description: 'Provider POST attempts by mode and attempt kind.',
});
const callTally = new Map<string, number>();
const attemptTally = new Map<string, number>();

export type ProviderReply = 'output' | 'empty' | 'filtered';
export type ProviderOutcome =
  | ProviderReply
  | 'cancelled'
  | 'quota'
  | 'rate_limit'
  | 'auth'
  | 'rejected'
  | 'upstream'
  | 'transport'
  | 'response'
  | 'local';

export function observeProviderCall(stream: boolean) {
  const mode = stream ? 'stream' : 'buffered';
  let retried = false;
  let adapted = false;
  return {
    attempt(kind: 'initial' | 'retry' | 'compatibility') {
      if (kind === 'retry') retried = true;
      if (kind === 'compatibility') adapted = true;
      const key = `${mode}|${kind}`;
      attemptTally.set(key, (attemptTally.get(key) ?? 0) + 1);
      providerAttempts.add(1, { 'llm.mode': mode, 'llm.attempt': kind });
    },
    finish(outcome: ProviderOutcome) {
      const path = adapted ? (retried ? 'mixed' : 'compatibility') : retried ? 'retry' : 'initial';
      const key = `${mode}|${outcome}|${path}`;
      callTally.set(key, (callTally.get(key) ?? 0) + 1);
      providerCalls.add(1, { 'llm.mode': mode, 'llm.outcome': outcome, 'llm.path': path });
    },
  };
}

export function providerTallySnapshot() {
  return { calls: Object.fromEntries(callTally), attempts: Object.fromEntries(attemptTally) };
}

/* ── Visual tool validation ────────────────────────────────────────────
   One counter for render_intelligent_ui outcomes, so
   a dashboard can show rejection rate by stage and template. Labels are
   closed sets (stage names, the 28 template ids, "none"/"other") to keep
   cardinality bounded. A process-local tally mirrors the counter for the
   status page and tests, since the OTLP exporter is optional. */
const visualizationValidations = meter.createCounter('socrates.viz.validation', {
  description: 'Visual tool validation outcomes, by tool, outcome, stage and template.',
});
const visualizationTally = new Map<string, number>();

export interface VisualizationValidationRecord {
  tool: string;
  outcome: 'accepted' | 'rejected';
  stage: string;
  template: string;
}

export function recordVisualizationValidation(record: VisualizationValidationRecord): void {
  const attributes = {
    'socrates.tool': record.tool,
    'socrates.viz.outcome': record.outcome,
    'socrates.viz.stage': record.stage,
    'socrates.viz.template': record.template,
  };
  visualizationValidations.add(1, attributes);
  const key = `${record.tool}|${record.outcome}|${record.stage}|${record.template}`;
  visualizationTally.set(key, (visualizationTally.get(key) || 0) + 1);
}

/** Process-local copy of the validation counter (`tool|outcome|stage|template` → count). */
export function visualizationValidationTally(): Record<string, number> {
  return Object.fromEntries(visualizationTally);
}

/* ── Tool call outcomes ────────────────────────────────────────────────
   One counter for every tool call, including pre-execution rejections and
   connector discovery. `stage` separates a rejected call from an executor
   failure and from a completed call, so a dashboard can show both the
   model's argument quality and the upstream failure rate. The label sets
   are bounded by the registry's tool names and the error-code vocabulary. */
const toolOutcomes = meter.createCounter('socrates.tool.outcome', {
  description: 'Tool call outcomes by tool, outcome, error code, retryability and stage.',
});
const toolOutcomeTally = new Map<string, number>();

export type ToolOutcome = 'completed' | 'failed' | 'cancelled';

export interface ToolOutcomeRecord {
  tool: string;
  outcome: ToolOutcome;
  errorCode?: string | null;
  retryable?: boolean | null;
  /** rejected | executed | threw | missing_executor | cancelled */
  stage?: string;
}

export function recordToolOutcome(record: ToolOutcomeRecord): void {
  /* A model can invent a tool name; keep the metric label bounded and
     low-cardinality instead of turning every hallucination into a series. */
  const tool =
    String(record.tool || 'unknown')
      .replace(/[^a-zA-Z0-9_.:-]/g, '_')
      .slice(0, 80) || 'unknown';
  const errorCode = String(record.errorCode || 'none').slice(0, 80);
  const retryable = record.retryable ? 'yes' : 'no';
  const stage = record.stage || 'executed';
  toolOutcomes.add(1, {
    'socrates.tool': tool,
    'socrates.tool.outcome': record.outcome,
    'socrates.tool.error_code': errorCode,
    'socrates.tool.retryable': retryable,
    'socrates.tool.stage': stage,
  });
  const key = `${tool}|${record.outcome}|${errorCode}|${retryable}|${stage}`;
  toolOutcomeTally.set(key, (toolOutcomeTally.get(key) || 0) + 1);
}

/** Process-local copy of the tool outcome counter
 * (`tool|outcome|errorCode|retryable|stage` → count). */
export function toolOutcomeTallySnapshot(): Record<string, number> {
  return Object.fromEntries(toolOutcomeTally);
}

/* ── Connector discovery searches ──────────────────────────────────────
   A separate counter for the retrieval step: hit/miss, match-count bucket,
   and the top result's family/service. This is the signal for "is the
   connector catalog finding the right app?" without parsing the model's
   tool output. */
const connectorSearches = meter.createCounter('socrates.connector.search', {
  description: 'Connector discovery searches by hit/miss, match-count bucket and top result.',
});
const connectorSearchTally = new Map<string, number>();

export interface ConnectorSearchRecord {
  matches: number;
  topFamily?: string | null;
  topService?: string | null;
}

export function recordConnectorSearch(record: ConnectorSearchRecord): void {
  const hit = record.matches > 0 ? 'yes' : 'no';
  const bucket =
    record.matches === 0 ? '0' : record.matches <= 2 ? '1-2' : record.matches <= 5 ? '3-5' : '6+';
  const topFamily = record.topFamily || 'none';
  const topService = record.topService || 'none';
  connectorSearches.add(1, {
    'socrates.connector.hit': hit,
    'socrates.connector.matches': bucket,
    'socrates.connector.top_family': topFamily,
    'socrates.connector.top_service': topService,
  });
  const key = `${hit}|${bucket}|${topFamily}|${topService}`;
  connectorSearchTally.set(key, (connectorSearchTally.get(key) || 0) + 1);
}

/** Process-local copy of the connector search counter
 * (`hit|bucket|topFamily|topService` → count). */
export function connectorSearchTallySnapshot(): Record<string, number> {
  return Object.fromEntries(connectorSearchTally);
}
