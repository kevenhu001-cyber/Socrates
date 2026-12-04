import { isInlineSearchTool, toolCategory } from '../../render/toolCategory.ts';
import {
  basename,
  clip,
  commandOf,
  filePathOf,
  formatSeconds,
  queryOf,
  toolRunLabel,
  translate,
} from '../../chat/toolPresentation/toolPresentationModel';
import { durationOf, toolRunStateOf } from '../../chat/toolPresentation/toolPresentationState';
import type {
  SourceItem,
  ToolCallRecord,
  ToolRunState,
  ToolRunView,
} from './toolRunModel.types.ts';
import { reportSwallow as reportEmptyCatch } from '../../util/reportSwallow.ts';

/* ── per-row view ──────────────────────────────────────────────────────── */

const DETAIL_LIMIT = 12_000;
const DETAIL_HEAD_LINES = 5;
const DETAIL_TAIL_LINES = 5;
const MAX_SOURCES = 12;
const MAX_SOURCE_HOSTS = 8;
/**
 * Line-aware head/tail truncation. Mirrors the tool-call detail truncation
 * (TOOL_CALL_MAX_LINES) without the WASM hop: the mechanism library path is
 * exercised in test/wasmParity.test.mjs against the ui implementation, and
 * this keeps the model importable in plain Node.
 */
export function truncateLines(
  text: string,
  head: number = DETAIL_HEAD_LINES,
  tail: number = DETAIL_TAIL_LINES,
): { lines: string[]; omittedLines: number } {
  if (!text) return { lines: [], omittedLines: 0 };
  const lines = text.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
  if (lines[lines.length - 1] === '') lines.pop();
  const headEnd = Math.min(lines.length, head);
  const tailLen = Math.min(lines.length - headEnd, tail);
  const omittedLines = lines.length - headEnd - tailLen;
  const kept = lines.slice(0, headEnd);
  if (tailLen > 0) kept.push(...lines.slice(lines.length - tailLen));
  return { lines: kept, omittedLines };
}

/** Flattened, UNBOUNDED text for a detail block (kept for expand/copy). */
export function rawDetailText(value: unknown): string {
  if (value == null || value === '') return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch (_) {
    return String(value);
  }
}

/** Flattened, bounded text for a detail block. */
export function detailText(value: unknown): string {
  const text = rawDetailText(value);
  if (text.length <= DETAIL_LIMIT) return text;
  const { lines, omittedLines } = truncateLines(text);
  if (omittedLines <= 0) return text;
  return [...lines, `… +${omittedLines} lines`].join('\n');
}

/** Display text + the untruncated source when truncation actually fired. */
export function clippedText(value: unknown): { text: string; fullText?: string } {
  const full = rawDetailText(value);
  const shown = detailText(full);
  return shown.length < full.length
    ? { text: shown.trim(), fullText: full }
    : { text: shown.trim() };
}

interface SourceCandidate {
  key: string;
  title: string;
  url: string;
  date: string;
  source: string;
  snippet: string;
}

function sourceCandidateOf(value: unknown): SourceCandidate | null {
  const item = value as {
    title?: unknown;
    url?: unknown;
    sourceUrl?: unknown;
    date?: unknown;
    source?: unknown;
    snippet?: unknown;
  } | null;
  if (!item) return null;
  // Image results carry both the delivery URL (often our own media proxy)
  // and the original page. Use the actual result site for links and branding.
  const sourcePage = typeof item.sourceUrl === 'string' ? item.sourceUrl.trim() : '';
  const url = /^https?:\/\//i.test(sourcePage) ? sourcePage : String(item.url || '').trim();
  const title = String(item.title || url || '').trim();
  if (!title) return null;
  return {
    key: url || title,
    title,
    url,
    date: typeof item.date === 'string' ? item.date.trim() : '',
    source: typeof item.source === 'string' ? item.source.trim() : '',
    snippet: typeof item.snippet === 'string' ? item.snippet.trim() : '',
  };
}

function sourceHost(url: string): string {
  try {
    if (/^https?:\/\//i.test(url)) return new URL(url).hostname.replace(/^www\./i, '');
  } catch (_) {
    reportEmptyCatch(_, 'empty catch: react/tool-run/toolRunDetails.ts');
    /* unparseable url keeps an empty host */
  }
  return '';
}

export function normalizeSources(results: ReadonlyArray<unknown> | null | undefined): SourceItem[] {
  const list = Array.isArray(results) ? results : [];
  const out: SourceItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < list.length && out.length < MAX_SOURCE_HOSTS; i++) {
    const candidate = sourceCandidateOf(list[i]);
    if (!candidate || seen.has(candidate.key)) continue;
    seen.add(candidate.key);
    out.push({
      title: clip(candidate.title, 280),
      url: /^https?:\/\//i.test(candidate.url) ? candidate.url : '',
      host: sourceHost(candidate.url),
      ...(candidate.date ? { date: clip(candidate.date, 30) } : {}),
      ...(candidate.source ? { source: clip(candidate.source, 32) } : {}),
      ...(candidate.snippet ? { snippet: clip(candidate.snippet, 480) } : {}),
    });
  }
  return out;
}

/** Deduped cross-call source list for a group, capped at MAX_SOURCES. */
export function groupSources(members: ToolCallRecord[]): SourceItem[] {
  const out: SourceItem[] = [];
  const seen = new Set<string>();
  for (const member of members) {
    for (const src of normalizeSources(member.results)) {
      const key = src.url || src.title;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(src);
      if (out.length >= MAX_SOURCES) return out;
    }
  }
  return out;
}

/**
 * A tool result echo carries no information the row label does not already
 * have ("Result: 3 results"), and burying the real payload under it is what
 * made the old detail panel read as noise. Drop those.
 */
function isEchoOutput(output: string): boolean {
  const text = output.trim();
  if (!text) return true;
  /* A bare count line is an echo whether or not results[] survived the save:
     the row label already carries the count when we have it, and the payload
     itself is never literally "3 results". Restricted to count-shaped lines
     so a real first line ("3 passed", "4 files changed") is never dropped. */
  if (
    /^\d[\d,.]*\s+(results?|hits?|matches|sources?|findings|records|items|rows|pages|files|docs?)\s*[.!]?$/i.test(
      text,
    )
  )
    return true;
  if (/^(ok|done|success|completed|successf(ul|ully))\.?$/i.test(text)) return true;
  return false;
}

function appendFailedDetails(view: ToolRunView, call: ToolCallRecord, output: string): void {
  const errorMessage = [call.userMessage, call.error].filter(Boolean).join('\n');
  const errorText = errorMessage || output || clippedText(call.detail).text;
  if (errorText) {
    view.sections.push({
      kind: 'error',
      title: translate('tool.errorDetails', 'Error details'),
      text: errorText,
    });
  }
  if (call.stderr) {
    const stderr = clippedText(call.stderr);
    view.sections.push({
      kind: 'error',
      title: 'stderr',
      text: stderr.text,
      fullText: stderr.fullText,
    });
  }
  if (call.errorCode) {
    view.tech.push({
      kind: 'fact',
      title: translate('tool.errorCode', 'Error code'),
      text: String(call.errorCode),
    });
  }
  if (typeof call.retryable === 'boolean') {
    view.tech.push({
      kind: 'fact',
      title: translate('tool.retryable', 'Retryable'),
      text: call.retryable
        ? translate('tool.retryableYes', 'Retryable — safe to run again')
        : translate('tool.retryableNo', 'Not retryable — change the arguments first'),
      retryable: call.retryable ? '1' : '0',
    });
  }
  if (call.retryable !== false && toolCategory(call.name) === 'search') {
    view.retry = {
      toolId: call.id,
      tool: call.name,
      query: queryOf(call.input),
      errorCode: call.errorCode ?? null,
    };
  }
}

function appendSettledDetails(
  view: ToolRunView,
  call: ToolCallRecord,
  sources: SourceItem[],
  output: ReturnType<typeof clippedText>,
): void {
  if (sources.length) {
    view.sections.push({
      kind: 'sources',
      title: translate('tool.sources', 'Sources'),
      items: sources,
    });
  }
  if (output.text && !isEchoOutput(output.text)) {
    view.sections.push({
      kind: 'output',
      title: translate('tool.result', 'Result'),
      text: output.text,
      fullText: output.fullText,
    });
  }
  if (call.stderr) {
    const stderr = clippedText(call.stderr);
    view.sections.push({
      kind: 'error',
      title: 'stderr',
      text: stderr.text,
      fullText: stderr.fullText,
    });
  }
}

function appendArgumentsAndLiveDetails(
  view: ToolRunView,
  call: ToolCallRecord,
  state: ToolRunState,
  failed: boolean,
): void {
  /* Arguments always live behind the toggle: for a single-file row they
     duplicate the label, and the label is what the collapsed row shows. */
  const args = detailText(call.input).trim();
  if (args && args !== '{}') {
    view.tech.push({ kind: 'args', title: translate('tool.arguments', 'Arguments'), text: args });
  }
  if (state !== 'running' && failed && call.detail != null) {
    const detail = detailText(call.detail).trim();
    if (detail)
      view.tech.push({ kind: 'fact', title: translate('tool.details', 'Details'), text: detail });
  }
  if (state === 'running') {
    const preview = livePreviewOf(call);
    if (preview) view.livePreview = preview;
    const output = typeof call._liveOutput === 'string' ? call._liveOutput.trim() : '';
    if (output) view.liveOutput = output;
  }
}

function appendSupplementalDetails(view: ToolRunView, call: ToolCallRecord): void {
  const summary = fileSummaryOf([call]);
  if (summary) view.fileSummary = summary;
}

export function toolRunView(call: ToolCallRecord): ToolRunView {
  const state = toolRunStateOf(call);
  const label = toolRunLabel(call, state);
  const meta = label.meta ? label.meta.slice() : [];
  const seconds = state === 'running' ? '' : formatSeconds(durationOf(call));
  if (seconds) meta.push(seconds);

  const view: ToolRunView = {
    id: call.id,
    name: call.name,
    category: toolCategory(call.name),
    state,
    label: label.text,
    mono: !!label.mono,
    meta,
    /* Only a settled row names its sources: a running row has nothing
       confirmed yet, and a half-read host list would name a source the
       answer may end up discarding. */
    hosts: state === 'running' ? undefined : label.hosts,
    sections: [],
    tech: [],
  };

  const sources = normalizeSources(call.results);
  const output = clippedText(call.output);
  const failed = state === 'error';
  if (failed) appendFailedDetails(view, call, output.text);
  else if (state !== 'running') appendSettledDetails(view, call, sources, output);

  appendArgumentsAndLiveDetails(view, call, state, failed);
  appendSupplementalDetails(view, call);
  return view;
}

function extractFieldFromJson(argsJson: string, ...keys: string[]): string {
  const raw = String(argsJson || '').trim();
  if (!raw) return '';
  for (const candidate of [raw, raw + '"}', raw + '}', raw + '"}}', raw + '"}']) {
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        for (const k of keys) {
          const v = parsed[k];
          if (typeof v === 'string' && v.trim()) return v.trim();
        }
      }
    } catch (_) {
      reportEmptyCatch(_, 'empty catch: react/tool-run/toolRunDetails.ts');
      /* keep trying */
    }
  }
  return '';
}

export function extractQueryPreview(argsJson: string): string {
  return extractFieldFromJson(argsJson, 'query', 'q', 'search_query', 'pattern');
}

export function extractAttachmentPreview(argsJson: string, input?: unknown): string {
  const rec = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const file =
    String(rec.fileName || rec.filename || rec.name || rec.file_name || '') ||
    extractFieldFromJson(argsJson, 'fileName', 'filename', 'name', 'file_name');
  const q = String(rec.question || '') || extractFieldFromJson(argsJson, 'question');
  if (file) {
    return q ? `附件: ${clip(file, 40)}\n分析目标: ${clip(q, 80)}` : `附件: ${clip(file, 60)}`;
  }
  return q ? `分析目标: ${clip(q, 80)}` : '';
}

/** Commands, code, visualization specs, and searches are worth watching while streaming in. */
function livePreviewOf(call: ToolCallRecord): string {
  const streamed = typeof call.argumentsText === 'string' ? call.argumentsText : '';
  const category = toolCategory(call.name);
  if (call.name === 'Bash') {
    const cmd = commandOf(call.input);
    if (cmd) return cmd;
  }
  if (category === 'code' || call.name === 'Bash') {
    if (!streamed.trim()) return '';
    return extractCodePreview(streamed);
  }
  if (isInlineSearchTool(call.name)) {
    const q = queryOf(call.input) || extractQueryPreview(streamed);
    if (q) return `搜索关键词: ${clip(q, 80)}`;
  }
  if (call.name === 'read_attachment') {
    return extractAttachmentPreview(streamed, call.input);
  }
  return '';
}

/**
 * Arguments arrive as a cumulative JSON fragment (`{"code":"import os\npri`),
 * so parse what we can and fall back to the raw tail. Never show a lone brace.
 */
export function extractCodePreview(argsJson: string): string {
  const raw = String(argsJson || '');
  if (!raw.trim()) return '';
  for (const candidate of [raw, raw + '"}', raw + '}', raw + '"}']) {
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;
      const code = parsed && (parsed.code ?? parsed.script ?? parsed.source);
      if (typeof code === 'string' && code.trim()) return code;
    } catch (_) {
      reportEmptyCatch(_, 'empty catch: react/tool-run/toolRunDetails.ts');
      /* keep trying */
    }
  }
  const stripped = raw.replace(/^\s*\{?\s*"[a-z_]+?"\s*:\s*"?/i, '');
  return stripped.length >= 3 ? stripped : '';
}

export function filePathSummaries(calls: ToolCallRecord[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const call of calls) {
    if (toolCategory(call.name) !== 'write' && call.name !== 'Read') continue;
    const path = filePathOf(call.input);
    if (!path || seen.has(path)) continue;
    seen.add(path);
    out.push(path);
  }
  return out;
}

/** The "Edited N files" card: only for a genuine multi-file write run. */
export function fileSummaryOf(calls: ToolCallRecord[]): { count: number; paths: string[] } | null {
  const paths: string[] = [];
  const seen = new Set<string>();
  for (const call of calls) {
    if (call.name !== 'Write' && call.name !== 'Edit') continue;
    const path = filePathOf(call.input);
    if (!path || seen.has(path)) continue;
    seen.add(path);
    paths.push(basename(path) || path);
  }
  if (paths.length < 2) return null;
  return { count: paths.length, paths };
}
