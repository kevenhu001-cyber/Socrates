/**
 * Shared tool presentation model for React and the degraded DOM renderer.
 *
 * The previous labels were per-tool verbs with no object ("Read the page",
 * "Updated files"), which meant two different calls rendered identically and
 * the row carried no information unless you expanded it. Every label here is
 * derived from the call's own `input` / `output`, so a collapsed row answers
 * "what did you touch" on its own.
 *
 * Pure functions + English fallbacks: `translate()` degrades to the fallback
 * when `window.t` is absent, so Node unit tests can assert copy without a DOM.
 */

import { isInlineSearchTool, toolCategory } from '../../render/toolCategory.ts';
import { connectorActivityOf } from './toolActivity';
import { reportSwallow as reportEmptyCatch } from '../../util/reportSwallow.ts';

export interface ToolCallLike {
  id?: string;
  name?: string;
  input?: unknown;
  output?: string | null;
  isError?: boolean;
  results?: ReadonlyArray<Record<string, unknown>> | unknown[];
  status?: string;
  durationMs?: number;
  argumentsText?: string;
  errorCode?: string | null;
  retryable?: boolean;
  /** Last `tool_progress` phase — upgrades the running verb (see runningLabel). */
  _progressPhase?: string;
}

export interface RunLabel {
  /** Primary row text. Always carries an object when one is available. */
  text: string;
  /** True when `text` is user-facing command text and should set monospace. */
  mono?: boolean;
  /** Trailing facts (result counts, test summary) rendered dim after the label. */
  meta?: string[];
  /**
   * Hosts this call read, rendered as dim chips between the label and the
   * meta. A row that says "已搜索「x」" tells you what was asked; the chips
   * tell you where the answer came from, which is the part worth checking.
   */
  hosts?: string[];
}

export function translate(key: string, fallback: string): string {
  try {
    const w = globalThis as unknown as Record<string, unknown>;
    const fn = w.t;
    if (typeof fn === 'function') {
      const s = (fn as (k: string) => string)(key);
      if (s && s !== key) return s;
    }
  } catch (_) {
    reportEmptyCatch(_, 'empty catch: chat/toolPresentation/toolPresentationModel.ts');
    /* non-browser harness */
  }
  return fallback;
}

/** `t()` with optional `{name}` interpolation — legacy `t()` takes no args. */
export function tf(key: string, fallback: string, vars?: Record<string, string | number>): string {
  let out = translate(key, fallback);
  for (const name of Object.keys(vars || {})) {
    out = out.split('{' + name + '}').join(String((vars as Record<string, string | number>)[name]));
  }
  return out;
}

const LABEL_TARGET_MAX = 48;

/** Collapse whitespace and clip a query/command to one readable line. */
export function clip(text: string, max: number = LABEL_TARGET_MAX): string {
  const one = String(text || '')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (one.length <= max) return one;
  return one.slice(0, Math.max(1, max - 1)).trimEnd() + '…';
}

/** Last path segment, tolerating both separators. */
export function basename(path: string): string {
  const p = String(path || '')
    .trim()
    .replace(/[\\/]+$/, '');
  if (!p) return '';
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return i >= 0 ? p.slice(i + 1) : p;
}

function strField(input: unknown, ...keys: string[]): string {
  if (!input || typeof input !== 'object') return '';
  const rec = input as Record<string, unknown>;
  for (const key of keys) {
    const v = rec[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

export function filePathOf(input: unknown): string {
  return strField(input, 'file_path', 'path', 'filePath');
}

export function commandOf(input: unknown): string {
  return strField(input, 'command', 'cmd');
}

export function queryOf(input: unknown): string {
  return strField(input, 'query', 'q', 'search_query', 'pattern');
}

export function urlOf(input: unknown): string {
  return strField(input, 'url', 'uri', 'link');
}

/** Hostname without `www.`, or the URL's first segment when unparseable. */
export function hostOf(url: string): string {
  const raw = String(url || '').trim();
  if (!raw) return '';
  try {
    if (/^https?:\/\//i.test(raw)) return new URL(raw).hostname.replace(/^www\./i, '');
  } catch (_) {
    reportEmptyCatch(_, 'empty catch: chat/toolPresentation/toolPresentationModel.ts');
    /* fall through */
  }
  const noProto = raw.replace(/^[a-z]+:\/\//i, '');
  return clip(noProto.split('/')[0], 32);
}

const SECOND_LEVEL_SUFFIXES = new Set(['co', 'com', 'org', 'net', 'edu', 'gov', 'ac', 'mil']);

/** Registrable second-level domain (e.g. `docs.openai.com` -> `openai.com`). */
export function secondLevelDomainOf(urlOrHost: string): string {
  const host = hostOf(urlOrHost).toLowerCase().split(':')[0].replace(/\.+$/, '');
  if (!host) return '';
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(':')) return host;
  const parts = host.split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const last = parts[parts.length - 1];
  const secondLast = parts[parts.length - 2];
  if (SECOND_LEVEL_SUFFIXES.has(secondLast) && /^[a-z]{2}$/.test(last)) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}

export interface LiveToolCaptionParts {
  verb: string;
  target?: string;
}

const LIVE_PART_HANDLERS = new Map<string, (call: ToolCallLike) => LiveToolCaptionParts>([
  [
    'image_search',
    (call) => ({
      verb: translate('tool.liveVerb.imageSearch', 'Searching images'),
      target: queryOf(call.input) || undefined,
    }),
  ],
  [
    'web_fetch',
    (call) => ({
      verb: translate('tool.liveVerb.fetch', 'Reading'),
      target: secondLevelDomainOf(urlOf(call.input)) || hostOf(urlOf(call.input)) || undefined,
    }),
  ],
  [
    'WebFetch',
    (call) => ({
      verb: translate('tool.liveVerb.fetch', 'Reading'),
      target: secondLevelDomainOf(urlOf(call.input)) || hostOf(urlOf(call.input)) || undefined,
    }),
  ],
  [
    'Write',
    (call) => ({
      verb: translate('tool.liveVerb.write', 'Creating'),
      target: basename(filePathOf(call.input)) || undefined,
    }),
  ],
  [
    'Edit',
    (call) => ({
      verb: translate('tool.liveVerb.edit', 'Editing'),
      target: basename(filePathOf(call.input)) || undefined,
    }),
  ],
  [
    'read_attachment',
    (call) => {
      const { fileName } = attachmentInfo(call);
      return {
        verb: translate('tool.liveVerb.read', 'Reading'),
        target: fileName ? clip(fileName, 40) : undefined,
      };
    },
  ],
]);

function liveReadFileParts(call: ToolCallLike): LiveToolCaptionParts {
  return {
    verb: translate('tool.liveVerb.read', 'Reading'),
    target: basename(filePathOf(call.input)) || clip(queryOf(call.input), 40) || undefined,
  };
}

LIVE_PART_HANDLERS.set('Read', liveReadFileParts);
LIVE_PART_HANDLERS.set('Glob', liveReadFileParts);
LIVE_PART_HANDLERS.set('Grep', liveReadFileParts);

/** Two-tone live activity parts (muted verb + primary target, without quotes or ellipsis). */
export function liveToolParts(call: ToolCallLike | null | undefined): LiveToolCaptionParts | null {
  if (!call?.name) return null;
  const name = String(call.name);
  const direct = LIVE_PART_HANDLERS.get(name);
  if (direct) return direct(call);
  if (isInlineSearchTool(name)) {
    return {
      verb: translate('tool.liveVerb.search', 'Searching'),
      target: queryOf(call.input) || undefined,
    };
  }
  return null;
}

export function resultCount(call: ToolCallLike | null | undefined): number {
  if (!call) return 0;
  return Array.isArray(call.results) ? call.results.length : 0;
}

/**
 * Distinct hosts a search actually read, in first-seen order.
 *
 * The row's headline names the query ("已搜索「x」"), which says what was
 * asked but not where the answer came from — and for a sourced answer the
 * provenance is the part a reader wants to check. Search results carry their
 * source host, so the row can name them without asking the server for
 * anything it does not already send.
 *
 * Counted by host, not by result: two results from one domain are one site
 * the answer leaned on, and saying "已搜索 2 个网站" when only one domain was
 * read would overstate the work.
 */
export function resultHosts(call: ToolCallLike | null | undefined): string[] {
  if (!call || !Array.isArray(call.results)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const row of call.results) {
    if (!row || typeof row !== 'object') continue;
    const record = row as Record<string, unknown>;
    const host = hostOf(String(record.url || record.link || record.href || ''));
    if (!host || seen.has(host)) continue;
    seen.add(host);
    out.push(host);
    /* One or two hosts is a fact, five is a list — beyond that the row is
       narrating, and the sources section already holds the full set. */
    if (out.length >= 2) break;
  }
  return out;
}

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|svg|bmp|ico)$/i;

export function isImageAttachment(fileName?: string, mimeType?: string): boolean {
  if (mimeType && mimeType.startsWith('image/')) return true;
  if (!fileName) return false;
  return IMAGE_EXTENSIONS.test(fileName);
}

export function attachmentInfo(call: ToolCallLike): { fileName: string; isImage: boolean } {
  const input = (call && call.input && typeof call.input === 'object' ? call.input : {}) as Record<
    string,
    unknown
  >;
  const rawFile =
    strField(input, 'fileName', 'filename', 'name', 'file_name') ||
    (typeof (call as Record<string, unknown>).fileName === 'string'
      ? ((call as Record<string, unknown>).fileName as string)
      : '') ||
    '';
  const mimeType =
    strField(input, 'mimeType', 'mime_type') ||
    (typeof (call as Record<string, unknown>).mimeType === 'string'
      ? ((call as Record<string, unknown>).mimeType as string)
      : '');
  const base = basename(rawFile) || rawFile;
  return {
    fileName: base,
    isImage: isImageAttachment(base, mimeType),
  };
}

/* A test/build one-liner is worth surfacing in the row; a page dump isn't.
   Match only summary shapes so we never promote an arbitrary first line. */
const PASSED_RE = /(\d+)\s+passed/i;
const FAILED_RE = /(\d+)\s+failed/i;

/** Short outcome summary for command/code runs, e.g. "8 passed" or "1 failed". */
export function outcomeOf(output: unknown): string {
  const text = typeof output === 'string' ? output : '';
  if (!text) return '';
  const failed = FAILED_RE.exec(text);
  const passed = PASSED_RE.exec(text);
  if (failed && passed) return `${failed[1]} failed · ${passed[1]} passed`;
  if (failed) return `${failed[1]} failed`;
  if (passed) return `${passed[1]} passed`;
  if (/^[\s[{]*$/u.test(text)) return '';
  return '';
}

export function formatSeconds(ms: number | null | undefined): string {
  const value = Number(ms);
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value < 1000) return `${Math.round(value)}ms`;
  if (value < 60_000) return `${(value / 1000).toFixed(1)}s`;
  const mins = Math.floor(value / 60_000);
  const secs = Math.floor((value % 60_000) / 1000);
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

/* ── Running-state copy ───────────────────────────────────────────────────
   Same objects as the settled labels: the row never changes shape between
   running and done, only its verb tense. */

function connectorLabel(call: ToolCallLike): RunLabel | null {
  const activity = connectorActivityOf(String(call.name || ''), call.input);
  if (!activity) return null;
  const { service, action } = activity;
  if (service === 'GitHub') {
    if (
      /^(?:get_job_logs|download_(?:job|workflow_run)_logs|get_workflow_run_logs)$/.test(action)
    ) {
      return {
        text: tf('tool.connectorWorkflowLogs', 'Read {service} Actions workflow logs', { service }),
      };
    }
    if (/^(?:list_workflow_run_jobs|get_workflow_run_jobs|get_job)$/.test(action)) {
      return {
        text: tf('tool.connectorWorkflowJobs', 'Check {service} Actions workflow steps', {
          service,
        }),
      };
    }
    if (/^(?:list_workflow_runs|get_workflow_run|list_repo_workflows)$/.test(action)) {
      return {
        text: tf('tool.connectorWorkflowRuns', 'Check {service} Actions workflow runs', {
          service,
        }),
      };
    }
  }
  const description = action
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
  return {
    text: description
      ? tf('tool.connectorNamedAction', '{service} · {action}', { service, action: description })
      : service,
  };
}

function runningCommandLabel(call: ToolCallLike, name: string): RunLabel | null {
  if (name !== 'Bash' && !(toolCategory(name) === 'write' && commandOf(call.input))) return null;
  return { text: translate('tool.actionDefault', 'Using a tool') };
}

function runningCodeLabel(call: ToolCallLike): RunLabel {
  /* Once the sandbox has printed something, "executing" is stale: the wait
     is on the analysis, and the reader sees that. */
  const phase = String(call._progressPhase || '');
  if (phase === 'stdout' || phase === 'stderr')
    return { text: translate('tool.actionAnalyze', 'Analyzing data…') };
  const run = (call as Record<string, unknown>)._run as Record<string, unknown> | undefined;
  if (run?.phase === 'running') return { text: translate('tool.actionCode', 'Executing code…') };
  if (call.argumentsText && !call.output && !phase) {
    return { text: translate('tool.actionDraftPython', 'Drafting Python code…') };
  }
  return { text: translate('tool.actionCode', 'Executing code…') };
}

function runningAttachmentLabel(call: ToolCallLike): RunLabel {
  const { fileName, isImage } = attachmentInfo(call);
  if (isImage) {
    return fileName
      ? {
          text: tf('tool.recognizingImage', 'Recognizing image {file}…', {
            file: clip(fileName, 32),
          }),
        }
      : { text: translate('tool.actionRecognizeImage', 'Recognizing image…') };
  }
  return fileName
    ? {
        text: tf('tool.readingAttachment', 'Reading attachment {file}…', {
          file: clip(fileName, 32),
        }),
      }
    : { text: translate('tool.actionRead', 'Reading files') };
}

function runningFileLabel(call: ToolCallLike, name: string): RunLabel {
  const path = basename(filePathOf(call.input));
  if (name === 'Read' || name === 'Glob' || name === 'Grep') {
    const file = path || clip(queryOf(call.input), 32);
    return file
      ? { text: tf('tool.readingFile', 'Reading {file}…', { file }) }
      : { text: translate('tool.actionRead', 'Reading files') };
  }
  if (name === 'Write' && path)
    return { text: tf('tool.creatingFile', 'Creating {file}…', { file: path }) };
  if (name === 'Edit' && path)
    return { text: tf('tool.editingFile', 'Editing {file}…', { file: path }) };
  return { text: translate('tool.actionWrite', 'Updating files') };
}

const RUNNING_STATIC_LABELS = new Map<string, () => RunLabel>([
  ['cite_sources', () => ({ text: translate('tool.actionCite', 'Checking references…') })],
  [
    'patch_intelligent_ui',
    () => ({ text: translate('tool.actionPatchUi', 'Updating the visual…') }),
  ],
  ['render_intelligent_ui', () => ({ text: translate('tool.actionVisual', 'Creating a visual') })],
  ['workspace_agent', () => ({ text: translate('tool.actionCodex', 'Working in the workspace…') })],
  [
    'initialize_workspace',
    () => ({ text: translate('tool.actionInitWorkspace', 'Initializing the workspace…') }),
  ],
  ['create_document', () => ({ text: translate('tool.actionDocument', 'Drafting a document…') })],
  [
    'create_site',
    () => ({ text: translate('tool.actionSite', 'Building and publishing the site…') }),
  ],
]);

function runningSearchLabel(call: ToolCallLike): RunLabel {
  const query = queryOf(call.input);
  if (call.name === 'image_search') {
    return query
      ? { text: tf('tool.searchingImagesFor', 'Searching images for "{query}"…', { query }) }
      : { text: translate('tool.actionImageSearch', 'Searching images…') };
  }
  return query
    ? { text: tf('tool.searchingFor', 'Searching "{query}"…', { query }) }
    : { text: translate('tool.actionSearch', 'Searching the web…') };
}

const RUNNING_LABEL_HANDLERS = new Map<string, (call: ToolCallLike) => RunLabel>([
  ['web_fetch', runningFetchLabel],
  ['WebFetch', runningFetchLabel],
  ['code_interpreter', runningCodeLabel],
  ['Code', runningCodeLabel],
  ['read_attachment', runningAttachmentLabel],
  ['Read', (call) => runningFileLabel(call, 'Read')],
  ['Glob', (call) => runningFileLabel(call, 'Glob')],
  ['Grep', (call) => runningFileLabel(call, 'Grep')],
  ['Write', (call) => runningFileLabel(call, 'Write')],
  ['Edit', (call) => runningFileLabel(call, 'Edit')],
]);

function runningFetchLabel(call: ToolCallLike): RunLabel {
  const host = hostOf(urlOf(call.input));
  return host
    ? { text: tf('tool.readingHost', 'Reading {host}…', { host }) }
    : { text: translate('tool.actionFetch', 'Reading the page…') };
}

function runningLabel(call: ToolCallLike): RunLabel {
  const name = String(call.name || '');
  const dynamicLabel = isInlineSearchTool(name)
    ? runningSearchLabel(call)
    : RUNNING_LABEL_HANDLERS.get(name)?.(call);
  return (
    runningCommandLabel(call, name) ||
    dynamicLabel ||
    RUNNING_STATIC_LABELS.get(name)?.() ||
    connectorLabel(call) || { text: translate('tool.actionDefault', 'Using a tool') }
  );
}

/* ── Settled copy ──────────────────────────────────────────────────────── */

function doneSearchLabel(call: ToolCallLike): RunLabel {
  const count = resultCount(call);
  const query = queryOf(call.input);
  if (call.name === 'image_search') {
    const meta = count > 0 ? [tf('tool.nImages', '{n} images', { n: count })] : [];
    const text = query
      ? tf('tool.searchedImagesFor', 'Searched images for “{query}”', { query })
      : count > 0
        ? tf('tool.imagesDone', 'Found {n} images', { n: count })
        : translate('tool.imagesEmpty', 'No images found');
    return { text, meta, hosts: resultHosts(call) };
  }
  const meta =
    count > 0
      ? [
          count === 1
            ? translate('tool.nSourceOne', '1 source')
            : tf('tool.nSources', '{n} sources', { n: count }),
        ]
      : [];
  const text = query
    ? tf('tool.searchedFor', 'Searched for “{query}”', { query })
    : count > 0
      ? tf('tool.searchDone', 'Found {n} web results', { n: count })
      : translate('tool.searchEmpty', 'No web results found');
  return { text, meta, hosts: resultHosts(call) };
}

function doneAttachmentLabel(call: ToolCallLike): RunLabel {
  const { fileName, isImage } = attachmentInfo(call);
  if (isImage) {
    return fileName
      ? {
          text: tf('tool.recognizedImage', 'Recognized image {file}', { file: clip(fileName, 32) }),
        }
      : { text: translate('tool.actionRecognizeImage', 'Recognized image') };
  }
  return fileName
    ? { text: tf('tool.readAttachment', 'Read attachment {file}', { file: clip(fileName, 32) }) }
    : { text: translate('tool.doneRead', 'Read files') };
}

function doneFileLabel(call: ToolCallLike, name: string): RunLabel {
  const file = basename(filePathOf(call.input));
  if (name === 'Read' || name === 'Glob' || name === 'Grep') {
    const target = file || clip(queryOf(call.input), 32);
    return target
      ? { text: tf('tool.readFile', 'Read {file}', { file: target }) }
      : { text: translate('tool.doneRead', 'Read files') };
  }
  if (name === 'Write' && file) return { text: tf('tool.createdFile', 'Created {file}', { file }) };
  if (name === 'Edit' && file) return { text: tf('tool.editedFile', 'Edited {file}', { file }) };
  return { text: translate('tool.doneWrite', 'Edited files') };
}

function doneBashLabel(call: ToolCallLike): RunLabel {
  const meta = outcomeOf(call.output);
  return { text: translate('tool.ranCommand', 'Ran a command'), meta: meta ? [meta] : [] };
}

function doneFetchLabel(call: ToolCallLike): RunLabel {
  const host = hostOf(urlOf(call.input));
  return host
    ? { text: tf('tool.fetchedHost', 'Read {host}', { host }) }
    : { text: translate('tool.doneFetch', 'Read the page') };
}

function doneCodeLabel(call: ToolCallLike): RunLabel {
  const outcome = outcomeOf(call.output);
  return { text: translate('tool.ranCode', 'Ran Python'), meta: outcome ? [outcome] : [] };
}

const DONE_LABEL_HANDLERS = new Map<string, (call: ToolCallLike) => RunLabel>([
  ['web_fetch', doneFetchLabel],
  ['WebFetch', doneFetchLabel],
  ['code_interpreter', doneCodeLabel],
  ['Code', doneCodeLabel],
  ['read_attachment', doneAttachmentLabel],
  ['Bash', doneBashLabel],
  ['Read', (call) => doneFileLabel(call, 'Read')],
  ['Glob', (call) => doneFileLabel(call, 'Glob')],
  ['Grep', (call) => doneFileLabel(call, 'Grep')],
  ['Write', (call) => doneFileLabel(call, 'Write')],
  ['Edit', (call) => doneFileLabel(call, 'Edit')],
]);

function doneSpecificLabel(call: ToolCallLike, name: string): RunLabel | null {
  if (isInlineSearchTool(name)) return doneSearchLabel(call);
  return DONE_LABEL_HANDLERS.get(name)?.(call) || null;
}

const DONE_STATIC_LABELS = new Map<string, () => RunLabel>([
  ['cite_sources', () => ({ text: translate('tool.doneCite', 'Added references') })],
  ['patch_intelligent_ui', () => ({ text: translate('tool.donePatchUi', 'Updated the visual') })],
  ['render_intelligent_ui', () => ({ text: translate('tool.doneVisual', 'Created a visual') })],
  ['workspace_agent', () => ({ text: translate('tool.doneCodex', 'Workspace run') })],
  [
    'initialize_workspace',
    () => ({ text: translate('tool.doneInitWorkspace', 'Workspace ready') }),
  ],
  ['create_document', () => ({ text: translate('tool.doneDocument', 'Drafted a document') })],
  ['create_site', () => ({ text: translate('tool.doneSite', 'Site created') })],
  ['schedule_task', () => ({ text: translate('tool.doneSchedule', 'Task scheduled') })],
]);

function doneLabel(call: ToolCallLike): RunLabel {
  const name = String(call.name || '');
  const staticLabel = DONE_STATIC_LABELS.get(name);
  if (staticLabel) return staticLabel();
  const specific = doneSpecificLabel(call, name);
  if (specific) return specific;
  const connector = connectorLabel(call);
  if (connector) return connector;

  const outcome = outcomeOf(call.output);
  const meta = outcome ? [outcome] : [];
  const target = clip(queryOf(call.input) || filePathOf(call.input) || urlOf(call.input), 32);
  return target
    ? { text: tf('tool.usedToolOn', '{tool} · {target}', { tool: name || 'tool', target }), meta }
    : { text: translate('tool.doneDefault', 'Finished using tool'), meta };
}

function errorLabel(call: ToolCallLike): RunLabel {
  const name = String(call.name || '');
  if (call.status === 'timeout') {
    return { text: translate('tool.statusTimeout', 'Timeout') };
  }
  const target = clip(
    queryOf(call.input) || basename(filePathOf(call.input)) || hostOf(urlOf(call.input)),
    32,
  );
  if (isInlineSearchTool(name)) {
    return {
      text: target
        ? tf('tool.searchFailedFor', 'Search failed: {query}', { query: target })
        : translate('tool.searchFailed', 'Web search failed'),
    };
  }
  if (name === 'workspace_agent') {
    return { text: translate('tool.codexFailed', 'The workspace task failed') };
  }
  if (name === 'create_site') {
    return { text: translate('tool.siteFailed', 'Site creation failed') };
  }
  return {
    text: target
      ? tf('tool.actionFailedOn', 'Failed: {target}', { target })
      : translate('tool.actionFailed', 'Tool call failed'),
  };
}

/**
 * The row's headline for a call in any state. Running rows keep an ellipsis-
 * free phrasing so the shimmer animation, not the punctuation, carries
 * "in flight".
 */
export function toolRunLabel(
  call: ToolCallLike,
  state: 'running' | 'done' | 'error' | 'stopped' | 'awaiting',
): RunLabel {
  if (state === 'running') return runningLabel(call);
  if (state === 'error') return errorLabel(call);
  if (state === 'stopped') return { text: translate('tool.statusStopped', 'Stopped') };
  if (state === 'awaiting') {
    return { text: translate('tool.awaitingApproval', 'Waiting for your decision') };
  }
  return doneLabel(call);
}

/* ── Group (turn aggregate) copy ─────────────────────────────────────────── */

function uniqueFiles(members: ToolCallLike[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of members) {
    const file = basename(filePathOf(m.input));
    if (!file || seen.has(file)) continue;
    seen.add(file);
    out.push(file);
  }
  return out;
}

function countBy(members: ToolCallLike[], pred: (m: ToolCallLike) => boolean): number {
  let n = 0;
  for (const m of members) if (pred(m)) n++;
  return n;
}

/**
 * Aggregate label for a collapsed run of consecutive tool calls. Names the
 * work rather than the count when it can: "moe.py, routing.py, +1" beats
 * "3 tools", and the count moves to the meta where it reads as a qualifier.
 */
export function toolRunGroupLabel(
  members: ToolCallLike[],
  state: 'running' | 'done' | 'error' | 'stopped',
): RunLabel {
  const total = members.length;
  const meta: string[] = [tf('tool.nActions', '{n} actions', { n: total })];
  const failed = countBy(members, (m) => m.isError === true || m.status === 'failed');
  if (failed > 0) meta.unshift(tf('tool.failedCount', '{n} failed', { n: failed }));

  if (state === 'running') {
    return { text: translate('tool.groupExploring', 'Exploring'), meta };
  }
  if (state === 'stopped') {
    return { text: translate('tool.groupStopped', 'Tool run stopped'), meta };
  }

  /* A homogeneous run gets a specific label. A mixed one (Edit + Bash)
     deliberately falls back to the generic "Explored · N actions" rather
     than naming only part of what happened. */
  const names = members.map((m) => String(m.name || ''));
  const allOf = (set: Set<string>) => names.length > 0 && names.every((n) => set.has(n));
  const EDIT_TOOLS = new Set(['Edit', 'Write']);
  const READ_TOOLS = new Set(['Read', 'Glob', 'Grep']);
  const isWriteLike = allOf(EDIT_TOOLS);
  const isReadLike = allOf(READ_TOOLS);
  const isSearchLike = names.length > 0 && names.every((n) => isInlineSearchTool(n));

  if (isWriteLike) {
    const edits = members.filter((m) => m.name === 'Edit');
    const writes = members.filter((m) => m.name === 'Write');
    const parts: string[] = [];
    const edited = uniqueFiles(edits);
    const created = uniqueFiles(writes);
    if (edited.length) parts.push(joinNames(edited));
    if (created.length) parts.push(joinNames(created));
    const head = parts.length
      ? tf('tool.exploredFiles', 'Edited {files}', { files: parts.join(' + ') })
      : tf('tool.editedNFiles', 'Edited {n} files', { n: total });
    return { text: head, meta };
  }
  if (isReadLike) {
    const names = uniqueFiles(members);
    if (names.length) {
      return { text: tf('tool.readFiles', 'Read {files}', { files: joinNames(names) }), meta };
    }
    return { text: tf('tool.readNFiles', 'Read {n} files', { n: total }), meta };
  }
  if (isSearchLike) {
    /* Keep the accumulated meta (`N failed · N actions`) — a search run that
       partly failed must not lose the failure count from its header, which
       is the only place a collapsed group reports it. */
    const sources = members.reduce((sum, m) => sum + resultCount(m), 0);
    if (sources > 0) {
      return {
        text: tf('tool.groupSearchDone', 'Found {n} sources · {m} searches', {
          n: sources,
          m: total,
        }),
        meta,
      };
    }
    return { text: tf('tool.groupSearchEmpty', 'No results · {m} searches', { m: total }), meta };
  }
  const mixed = mixedRunClauses(members);
  if (mixed) return { text: mixed, meta };
  return { text: translate('tool.groupExplored', 'Explored'), meta };
}

/**
 * Buckets a mixed run reports on, in the order they are read. Each carries a
 * singular form: "read 1 files" is the kind of copy that makes a summary look
 * generated rather than written.
 */
const MIXED_BUCKETS: ReadonlyArray<{
  key: string;
  fallback: string;
  oneKey: string;
  oneFallback: string;
  match: (name: string) => boolean;
}> = [
  {
    key: 'tool.clauseRanCommands',
    fallback: 'ran {n} commands',
    oneKey: 'tool.clauseRanCommandOne',
    oneFallback: 'ran a command',
    match: (n) => n === 'Bash',
  },
  {
    key: 'tool.clauseReadFiles',
    fallback: 'read {n} files',
    oneKey: 'tool.clauseReadFileOne',
    oneFallback: 'read a file',
    match: (n) => toolCategory(n) === 'read',
  },
  {
    key: 'tool.clauseEditedFiles',
    fallback: 'edited {n} files',
    oneKey: 'tool.clauseEditedFileOne',
    oneFallback: 'edited a file',
    match: (n) => n === 'Edit',
  },
  {
    key: 'tool.clauseCreatedFiles',
    fallback: 'created {n} files',
    oneKey: 'tool.clauseCreatedFileOne',
    oneFallback: 'created a file',
    match: (n) => n === 'Write',
  },
  {
    key: 'tool.clauseSearched',
    fallback: 'searched {n} times',
    oneKey: 'tool.clauseSearchedOne',
    oneFallback: 'searched the web',
    match: (n) => isInlineSearchTool(n) || toolCategory(n) === 'fetch',
  },
  {
    key: 'tool.clauseRanCode',
    fallback: 'ran {n} code blocks',
    oneKey: 'tool.clauseRanCodeOne',
    oneFallback: 'ran code',
    match: (n) => toolCategory(n) === 'code',
  },
];

/**
 * "Ran 2 commands, read 4 files, edited a file" for a run that mixes kinds of
 * work. The homogeneous branches above name the files themselves, which is
 * better; this is for the case where naming any single object would describe
 * only part of what happened — previously a bare "Explored", which told the
 * reader nothing they could act on.
 *
 * Returns '' when the run does not decompose into at least two known buckets,
 * so the caller keeps its generic header rather than emitting a one-clause
 * summary that a homogeneous branch would have phrased better.
 */
function mixedRunClauses(members: ToolCallLike[]): string {
  const clauses: string[] = [];
  let covered = 0;
  for (const bucket of MIXED_BUCKETS) {
    const n = countBy(members, (m) => bucket.match(String(m.name || '')));
    if (n === 0) continue;
    covered += n;
    clauses.push(
      n === 1
        ? translate(bucket.oneKey, bucket.oneFallback)
        : tf(bucket.key, bucket.fallback, { n }),
    );
  }
  /* Every call has to land in a bucket: a run that also touched something
     unclassified would report a total that does not add up. */
  if (clauses.length < 2 || covered !== members.length) return '';
  const joined = clauses.join(translate('tool.clauseJoin', ', '));
  return joined.charAt(0).toLocaleUpperCase() + joined.slice(1);
}

/** "a.py, b.py, +2" — two names then a remainder, so the row stays one line. */
function joinNames(names: string[]): string {
  if (names.length <= 2) return names.join(', ');
  return names.slice(0, 2).join(', ') + ', +' + (names.length - 2);
}
