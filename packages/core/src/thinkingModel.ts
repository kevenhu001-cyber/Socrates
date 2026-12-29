/**
 * thinkingModel — DOM-free view model for the thinking line (RN-2).
 *
 * Display only explicit public summaries and outlines of visible answers.
 * Raw reasoning (`kind: 'reasoning'`, `<think>` ranges, `reasoningContent`)
 * is never an input here — `publicSummariesOf` filters by kind, so a caller
 * that hands in the whole activity list still cannot leak it.
 */

export interface ActivityLike {
  id: string;
  kind: string;
  phase?: string;
  startedAt?: number;
  endedAt?: number;
  text?: string;
}

export interface ThinkingStep {
  id: string;
  title: string;
  summary: string;
  phase?: string;
  startedAt?: number;
}

export interface TimedTool<T> {
  id: string;
  startedAt?: number;
  item: T;
}

export type ActivityTimelineEntry<T> =
  { kind: 'step'; step: ThinkingStep } | { kind: 'tools'; id: string; tools: T[] };

const MAX_STEPS = 12;
const TITLE_MAX = 40;

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Split one public summary into a short title and its body. Providers send
 * either `**Title**\n\nbody`, a heading line plus body, or one sentence.
 */
export function splitSummary(raw: string): { title: string; summary: string } {
  const text = String(raw || '').trim();
  if (!text) return { title: '', summary: '' };
  const bold = /^\*\*([^*\n]{1,80})\*\*\s*([\s\S]*)$/.exec(text);
  if (bold) return { title: bold[1].trim(), summary: stripInlineMarkdown(bold[2]) };
  const heading = /^#{1,6}\s+([^\n]{1,80})\n+([\s\S]*)$/.exec(text);
  if (heading) return { title: heading[1].trim(), summary: stripInlineMarkdown(heading[2]) };
  const plain = stripInlineMarkdown(text);
  const newline = plain.indexOf('\n');
  if (newline > 0 && newline <= TITLE_MAX) {
    return { title: plain.slice(0, newline).trim(), summary: plain.slice(newline + 1).trim() };
  }
  if (plain.length <= 24) return { title: plain, summary: '' };
  const sentence = /^(.{2,40}?(?:[。！？!?]|\.(?!\d)))\s*([\s\S]+)$/.exec(plain);
  if (sentence)
    return { title: sentence[1].replace(/[。.]$/, '').trim(), summary: sentence[2].trim() };
  if (plain.length <= TITLE_MAX) return { title: plain, summary: '' };
  return { title: '', summary: plain };
}

/** Session forks accept at most 200 UTF-16 units. Runtime steps retain
 * longer public summaries without splitting a surrogate pair here. */
export function summaryLine(text: string, limit = 180) {
  const line = text.trim();
  if (line.length <= limit) return line;
  return (
    line
      .slice(0, limit - 1)
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd() + '…'
  );
}

/** An extractive outline of the *published answer*, also usable on replay
 * of older turns. This function deliberately accepts no provider trace,
 * messages, tool arguments or system prompt. Keep the source label in the UI. */
export function publicAnswerOutline(answer: string, limit = 180): string {
  if (!answer.trim()) return '';
  // Some compatible endpoints wrap a private preamble in the content field.
  // Reject ambiguous/nested markers rather than guessing where prose resumes.
  const text = answer
    .slice(0, 12000)
    .replace(/<(think|thinking|reasoning|analysis)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  if (/<\/?(?:think|thinking|reasoning|analysis)\b|<\|(?:channel|start)\|>/i.test(text)) return '';
  const headings: string[] = [];
  const sentences: string[] = [];
  let fence = '';
  let mathEnd = '';
  for (const line of text.split(/\r?\n/)) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence)) fence = '';
      continue;
    }
    if (fence) continue;
    if (mathEnd) {
      if (line.includes(mathEnd)) mathEnd = '';
      continue;
    }
    const display = /^\s*(\$\$|\\\[)/.exec(line);
    if (display) {
      const close = display[1] === '$$' ? '$$' : '\\]';
      if (!line.slice(display[0].length).includes(close)) mathEnd = close;
      continue;
    }
    if (/^\s*(?:<|\{|\[\{|\\begin\{|\|.*\|)/.test(line)) continue;
    const plain = stripInlineMarkdown(line)
      .replace(/^\s*(?:[-*+>]|\d+[.)、])\s+/, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!plain || /<[^>]+>|(?:reasoning_content|reasoning_details|tool_calls)\b/i.test(plain))
      continue;
    if (/^\s*#{1,6}\s/.test(line)) headings.push(plain);
    else sentences.push(...plain.split(/(?<=[。！？])|(?<=[.!?])\s+/u).filter(Boolean));
  }
  const steps = [...new Set(headings)].slice(0, 4);
  const method =
    /根据|通过|先将|先把|代入|利用|对比|比较|因为|因此|由此|换算|计算|\b(?:using|because|by comparing|substitut\w*|convert\w*|therefore|first)\b/i;
  const useful = sentences.filter((sentence) => method.test(sentence));
  const outline =
    steps.length > 1
      ? steps.join(' → ')
      : (useful.length ? useful : sentences.length ? sentences : steps).slice(0, 2).join(' ');
  return summaryLine(outline, limit);
}

/** Public summaries only, de-duplicated by text, oldest first. */
export function publicSummariesOf(
  activities: ReadonlyArray<ActivityLike> | null | undefined,
): ThinkingStep[] {
  const seen = new Set<string>();
  const steps: ThinkingStep[] = [];
  for (const entry of activities || []) {
    if (!entry || entry.kind !== 'reasoning_summary') continue;
    const text = typeof entry.text === 'string' ? entry.text.trim() : '';
    if (!text || seen.has(text)) continue;
    seen.add(text);
    const { title, summary } = splitSummary(text);
    steps.push({ id: entry.id, title, summary, phase: entry.phase, startedAt: entry.startedAt });
  }
  return steps.slice(-MAX_STEPS);
}

/** Fallback when only the transport's latest public summary is known. */
export function stepsWithFallback(
  steps: ThinkingStep[],
  publicSummary: string | undefined,
): ThinkingStep[] {
  if (steps.length) return steps;
  const text = String(publicSummary || '').trim();
  if (!text) return [];
  const { title, summary } = splitSummary(text);
  return [{ id: 'public-summary', title, summary, phase: 'done' }];
}

/**
 * Interleave summary steps with tool calls by start time. Consecutive tools
 * (no summary between them) merge into one `tools` entry — the
 * 「使用了 N 个工具」 group. Entries without a time keep their input order
 * after the timed ones, so history (which often lacks tool start times)
 * still reads summary-first.
 */
export function activityTimeline<T>(
  steps: ThinkingStep[],
  tools: ReadonlyArray<TimedTool<T>>,
): ActivityTimelineEntry<T>[] {
  type Raw = { at: number; order: number; step?: ThinkingStep; tool?: TimedTool<T> };
  const raw: Raw[] = [];
  steps.forEach((step, order) => raw.push({ at: finiteOr(step.startedAt), order, step }));
  tools.forEach((tool, index) =>
    raw.push({ at: finiteOr(tool.startedAt), order: steps.length + index, tool }),
  );
  raw.sort((a, b) => a.at - b.at || a.order - b.order);
  const out: ActivityTimelineEntry<T>[] = [];
  for (const entry of raw) {
    if (entry.step) {
      out.push({ kind: 'step', step: entry.step });
      continue;
    }
    const last = out[out.length - 1];
    if (last && last.kind === 'tools') last.tools.push(entry.tool!.item);
    else out.push({ kind: 'tools', id: 'tools-' + entry.tool!.id, tools: [entry.tool!.item] });
  }
  return out;
}

function finiteOr(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
}

export interface ThinkingHeader {
  live: boolean;
  /** Whole seconds, at least 1, or null when the run duration is unknown. */
  durationSec: number | null;
  /** Actual tool calls, never an inferred reasoning-step count. */
  toolCount: number;
  statusLabel: string;
}

/** The current action is the headline; elapsed time is separate metadata.
 * Keeping the ticking duration out of the label also keeps a live region
 * from announcing a new status every second. */
export function thinkingHeaderOf(input: {
  live: boolean;
  durationSec?: number | null;
  toolCount?: number;
  statusLabel?: string;
}): ThinkingHeader {
  const duration =
    typeof input.durationSec === 'number' &&
    Number.isFinite(input.durationSec) &&
    input.durationSec > 0
      ? Math.max(1, Math.round(input.durationSec))
      : null;
  const toolCount =
    typeof input.toolCount === 'number' && Number.isFinite(input.toolCount)
      ? Math.max(0, Math.floor(input.toolCount))
      : 0;
  return {
    live: Boolean(input.live),
    durationSec: duration,
    toolCount,
    statusLabel: input.statusLabel?.trim() || '',
  };
}

export interface ThinkingLabels {
  runningNoTime: string;
  doneNoTime: string;
  usedTool: string;
  usedTools: string;
}

function fill(template: string, values: Record<string, number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );
}

export function thinkingLabelOf(header: ThinkingHeader, labels: ThinkingLabels): string {
  if (header.live) return header.statusLabel || labels.runningNoTime;
  if (header.toolCount > 0)
    return fill(header.toolCount === 1 ? labels.usedTool : labels.usedTools, {
      n: header.toolCount,
    });
  return labels.doneNoTime;
}
