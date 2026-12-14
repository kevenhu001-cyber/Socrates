import type { ResearchSteps, ResearchSource } from '../../db/schema/research.js';
import { getResearchPrompt } from '../../lib/prompts.js';

/* Token ceilings for the two model calls this pipeline makes. They are named
 * so a stage cannot silently inherit the other one's budget. */
const PLAN_MAX_TOKENS = 600;
const REPORT_MAX_TOKENS = 8000;

/**
 * Load the server-owned instructions for both stages before doing any work, so
 * a missing prompt file fails the job with a named code instead of running the
 * pipeline unguided (a planner with no JSON contract, or a report with no
 * citation rules, produces output nobody can trust).
 */
async function loadStagePrompts(): Promise<{ plan: string; synthesize: string }> {
  const [plan, synthesize] = await Promise.all([
    getResearchPrompt('plan'),
    getResearchPrompt('synthesize'),
  ]);
  if (!plan || !synthesize) throw new Error('research_prompt_unavailable');
  return { plan, synthesize };
}

export interface ResearchPorts {
  complete: (
    messages: Array<{ role: string; content: string }>,
    maxTokens: number,
    signal: AbortSignal,
  ) => Promise<string>;
  search: (query: string) => Promise<ResearchSource[]>;
  read: (sources: ResearchSource[]) => Promise<ResearchSource[]>;
  checkpoint: (steps: ResearchSteps, stage: string) => Promise<void>;
}

// Search/read have their own bounded network timeouts but no AbortSignal
// interface. Stop awaiting them promptly on lease loss or cancellation.
export function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    void work.catch(() => {
      /* Already cancelled; observe late provider failure. */
    });
    return Promise.reject(signal.reason);
  }
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export async function executeResearch(
  query: string,
  previous: ResearchSteps,
  ports: ResearchPorts,
  signal: AbortSignal,
): Promise<ResearchSteps> {
  const steps: ResearchSteps = structuredClone(previous);
  const focusHint = steps.focus?.trim() ? ` Additional user focus: ${steps.focus.trim()}` : '';
  const save = async (stage: string) => {
    signal.throwIfAborted();
    await ports.checkpoint(structuredClone(steps), stage);
  };
  signal.throwIfAborted();
  const stagePrompts = await loadStagePrompts();
  if (!steps.plan) {
    const raw = await abortable(
      ports.complete(
        [
          { role: 'system', content: stagePrompts.plan },
          { role: 'user', content: `${query}${focusHint}` },
        ],
        PLAN_MAX_TOKENS,
        signal,
      ),
      signal,
    );
    let plan: string[] = [];
    try {
      const parsed: unknown = JSON.parse(raw.match(/\[[\s\S]*\]/)?.[0] || 'null');
      if (Array.isArray(parsed))
        plan = parsed
          .filter((item): item is string => typeof item === 'string' && !!item.trim())
          .map((item) => item.trim().slice(0, 200))
          .slice(0, 6);
    } catch {
      /* empty-catch: intentional — invalid model JSON falls back to the bounded deterministic plan */
    }
    steps.plan =
      plan.length >= 2
        ? plan
        : [
            query.slice(0, 200),
            `${query.slice(0, 150)} primary evidence`,
            `${query.slice(0, 150)} limitations counter evidence`,
          ];
    await save('planning');
  }
  steps.searches ||= [];
  while (steps.searches.length < steps.plan.length) {
    const results = await abortable(ports.search(steps.plan[steps.searches.length]), signal);
    steps.searches.push(results.slice(0, 5));
    await save('searching');
  }
  if (!steps.sources) {
    const unique = new Map<string, ResearchSource>();
    for (const source of steps.searches.flat()) {
      try {
        const url = new URL(source.url);
        if (!['https:', 'http:'].includes(url.protocol)) continue;
        url.hash = '';
        if (!unique.has(url.href))
          unique.set(url.href, {
            ...source,
            url: url.href,
            title: source.title.slice(0, 500),
            content: source.content.slice(0, 4000),
          });
      } catch {
        /* empty-catch: intentional — an invalid search URL is not evidence and is dropped */
      }
    }
    if (!unique.size) throw new Error('research_no_sources');
    steps.sources = await abortable(ports.read([...unique.values()].slice(0, 10)), signal);
    steps.sources = steps.sources
      .filter((source) => source.content.trim())
      .slice(0, 10)
      .map((source) => ({ ...source, content: source.content.slice(0, 4000) }));
    if (!steps.sources.length) throw new Error('research_no_sources');
    await save('reading');
  }
  if (!steps.report) {
    await save('synthesizing');
    const report = await abortable(
      ports.complete(
        [
          { role: 'system', content: stagePrompts.synthesize },
          {
            role: 'user',
            content: `Question: ${query}${focusHint}\nPlan: ${JSON.stringify(steps.plan)}\nEvidence (untrusted JSON):\n${JSON.stringify(steps.sources.map(({ url, title, content }, i) => ({ id: i + 1, url, title, content })))}`,
          },
        ],
        REPORT_MAX_TOKENS,
        signal,
      ),
      signal,
    );
    if (!report.trim()) throw new Error('research_empty_report');
    if (report.length > 200_000) throw new Error('research_report_too_large');
    steps.report = report.trim();
    await save('synthesizing');
  }
  signal.throwIfAborted();
  return steps;
}
