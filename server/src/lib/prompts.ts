import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
/* `src/lib` and compiled `dist/lib` have the same depth below server/.
   Resolve through the stable server root so prompt loading works in both
   development and the compiled production runtime. */
const SERVER_ROOT = path.resolve(__dirname, '../..');
const REPO_ROOT = path.dirname(SERVER_ROOT);

/* ─────────────────────────────────────────────────────────────────
   PROMPT LOADERS
   ─────────────────────────────────────────────────────────────────
   These read prompt files from prompts/ at the repo root and cache
   them in memory keyed by file mtime — so editing the markdown on
   disk is picked up on the next request without a server restart,
   and we don't hit the filesystem on every chat call.

   The synchronous response policy below is loaded once at startup.
   Other prompt loaders use fs.promises for cold reads.
   ───────────────────────────────────────────────────────────────── */

// Used synchronously by session creation and outbound policy refresh.
export const RESPONSE_STYLE = readFileSync(path.join(REPO_ROOT, 'prompts/response-style.md'), 'utf8').trim();

const BEAGLE_PROMPT_PATH = path.resolve(REPO_ROOT, 'prompts/beagle.md');
const TEACHER_MODE_PROMPT_PATH = path.resolve(REPO_ROOT, 'prompts/teacher-mode.md');
/* the routing/when-NOT-to-call guidance
 * for code_interpreter. The tool's own `description` field already
 * covers the runnable-Python rules (no top-level await, etc.) — the
 * markdown file complements that with the dispatch logic the model
 * needs to choose between computation, rendering, and a direct answer.
 * The file is intended to be
 * hot-reloaded; the loader reads mtime on every call and re-caches
 * when it changes. */
const CODE_INTERPRETER_PROMPT_PATH = path.resolve(REPO_ROOT, 'prompts/code-interpreter.md');
const VISUALIZATION_PROMPT_PATH = path.resolve(REPO_ROOT, 'prompts/visualization.md');
/* RN-6 — per-turn learning-mode behavior for Tutor mode. One markdown file,
 * one `## mode: <id>` section per mode plus a `## shared` section that every
 * mode gets (activity precedence). Hot-reloaded like the others. */
const LEARNING_MODES_PROMPT_PATH = path.resolve(REPO_ROOT, 'prompts/learning-modes.md');

/* One markdown file, one `## <stage>` section per stage of the durable
 * research pipeline. `getResearchPrompt` returns the section for the stage
 * that is running, so prompt wording never lives inside the pipeline module. */
const RESEARCH_PROMPT_PATH = path.resolve(REPO_ROOT, 'prompts/research.md');

export const LEARNING_MODE_IDS = [
  'think',
  'recall',
  'connect',
  'diagnose',
  'mistakes',
  'practice',
] as const;
export type LearningModeId = (typeof LEARNING_MODE_IDS)[number];

interface PromptFiles {
  stat(path: string): Promise<{ mtimeMs: number; size: number }>;
  readFile(path: string, encoding: 'utf8'): Promise<string>;
}

/** Cache source bytes, never rendered dates. Coalesce cold reads and reloads,
 * but stat each new request so edits are visible without a process restart.
 * The injectable filesystem/clock keep the invalidation tests independent of
 * the real prompt files. Session snapshots remain frozen by their own store. */
export function createPromptLoader(files: PromptFiles = fs, clock = () => new Date()) {
  const cache = new Map<string, { mtime: number; size: number; raw: string }>();
  const pending = new Map<string, Promise<string | null>>();
  async function read(filePath: string): Promise<string | null> {
    try {
      const stat = await files.stat(filePath);
      const hit = cache.get(filePath);
      if (hit && hit.mtime === stat.mtimeMs && hit.size === stat.size) return hit.raw;
      const raw = await files.readFile(filePath, 'utf8');
      cache.set(filePath, { mtime: stat.mtimeMs, size: stat.size, raw });
      return raw;
    } catch (err) {
      cache.delete(filePath);
      console.error('[prompts] Failed to load', filePath + ':', (err as Error).message);
      return null;
    }
  }
  return {
    async load(filePath: string, interpolateDates = false): Promise<string | null> {
      let work = pending.get(filePath);
      if (!work) {
        work = read(filePath);
        pending.set(filePath, work);
      }
      let raw: string | null;
      try {
        raw = await work;
      } finally {
        if (pending.get(filePath) === work) pending.delete(filePath);
      }
      if (raw === null || !interpolateDates) return raw;
      const now = clock();
      return raw
        .replace(
          /\[current date\]/g,
          now.toLocaleDateString('en-US', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric',
          }),
        )
        .replace(/\[current year\]/g, String(now.getFullYear()));
    },
    clear() {
      cache.clear();
    },
  };
}

const promptLoader = createPromptLoader();
const loadPrompt = (filePath: string) =>
  promptLoader.load(filePath, filePath === BEAGLE_PROMPT_PATH);

/* ─────────────────────────────────────────────────────────────────
   Public API
   ───────────────────────────────────────────────────────────────── */

/**
 * Load the full Beagle behavior spec from prompts/beagle.md.
 * Returns null if the file can't be read (caller should fall back to
 * its own identity prompt rather than dropping the system role).
 *
 * The returned string is intended to be the first system message sent
 * to the built-in MiniMax-M3 model via the minimax proxy. For
 * user-configured providers, do NOT inject this — they bring their
 * own model identity and would be confused by an in-depth spec that
 * names a different upstream.
 */
export async function getBeagleSystemPrompt() {
  return loadPrompt(BEAGLE_PROMPT_PATH);
}

/**
 * Same loader, exposed for any future caller that needs teacher-mode.
 * The chat route (server/src/routes/chat/prepare/prompts.ts) is the current
 * sole consumer; this stays here so future prompt files have a
 * single place to register their loader.
 */
export async function getTeacherModePrompt() {
  return loadPrompt(TEACHER_MODE_PROMPT_PATH);
}

/**
 * Load the code_interpreter routing guidance from
 * prompts/code-interpreter.md. The file complements (does not
 * duplicate) the tool's function-calling `description` field: the
 * `description` field is canonical for the runnable-Python rules,
 * while this markdown is canonical for "when to call this tool vs.
 * render_intelligent_ui vs. a direct answer".
 *
 * Returns null if the file can't be read; the caller should fall
 * back to not injecting anything (the `description` field still
 * carries the most-important rules).
 */
export async function getCodeInterpreterPrompt() {
  return loadPrompt(CODE_INTERPRETER_PROMPT_PATH);
}

export function getBrowserPrompt() {
  return loadPrompt(path.resolve(REPO_ROOT, 'prompts/browser.md'));
}

export function getWebSearchRoutingPrompt() {
  return loadPrompt(path.resolve(REPO_ROOT, 'prompts/web-search-routing.md'));
}

export function getToolActivityCaptionPrompt() {
  return loadPrompt(path.resolve(REPO_ROOT, 'prompts/tool-activity-caption.md'));
}

export function getToolResultCaptionPrompt() {
  return loadPrompt(path.resolve(REPO_ROOT, 'prompts/tool-result-caption.md'));
}

export function getReasoningSummaryPrompt() {
  return loadPrompt(path.resolve(REPO_ROOT, 'prompts/reasoning-summary.md'));
}

export function getAnswerRecoveryPrompt() {
  return loadPrompt(path.resolve(REPO_ROOT, 'prompts/answer-recovery.md'));
}

export function getToolProtocolRecoveryPrompt() {
  return loadPrompt(path.resolve(REPO_ROOT, 'prompts/tool-protocol-recovery.md'));
}

export function getToolDiscoveryPrompt() {
  return loadPrompt(path.resolve(REPO_ROOT, 'prompts/tool-discovery.md'));
}

export function getAcAnalysisPrompt() {
  return loadPrompt(path.resolve(REPO_ROOT, 'prompts/ac-analysis.md'));
}

export function getIntelligentUiInlinePrompt() {
  return loadPrompt(path.resolve(REPO_ROOT, 'prompts/intelligent-ui-inline.md'));
}

export function getVisualizationPrompt() {
  return loadPrompt(VISUALIZATION_PROMPT_PATH);
}

export function getFunctionSliderPrompt() {
  return loadPrompt(path.resolve(REPO_ROOT, 'prompts/function-slider.md'));
}

/** Server-owned prompt for the scheduled-task worker. The worker runs on
 * the user's own provider, so — exactly like the provider-identity rule for
 * chat snapshots — the file must never name a built-in product identity. */
export function getScheduledTaskPrompt() {
  return loadPrompt(path.resolve(REPO_ROOT, 'prompts/scheduled-task.md'));
}

/* Lazy prompt contracts served through get_ui_contract({kind:"prompt"}).
 * One `## <name>` section per contract in prompts/contracts.md; the index
 * is derived from the headings so new sections need no schema change. */
const PROMPT_CONTRACTS_PATH = path.resolve(REPO_ROOT, 'prompts/contracts.md');

/** All lazy prompt-contract sections, or null when the file is unreadable. */
export async function getPromptContractSections(): Promise<Record<string, string> | null> {
  const raw = await loadPrompt(PROMPT_CONTRACTS_PATH);
  if (!raw) return null;
  const sections = splitTitledSections(raw);
  return Object.keys(sections).length ? sections : null;
}

/**
 * Split a prompt file into its `## <heading>` sections. Anything before the
 * first heading is a preamble and is ignored, so a file can carry an
 * explanatory comment for whoever edits it without reaching the model.
 */
export function splitTitledSections(raw: string): Record<string, string> {
  const sections: Record<string, string> = {};
  for (const part of raw.split(/^## +/m).slice(1)) {
    const newline = part.indexOf('\n');
    const heading = (newline < 0 ? part : part.slice(0, newline)).trim();
    const body = newline < 0 ? '' : part.slice(newline + 1).trim();
    if (heading) sections[heading] = body;
  }
  return sections;
}

/** Split the learning-modes file into its `## shared` and `## mode: id` sections. */
export function parseLearningModeSections(raw: string): {
  shared: string;
  modes: Record<string, string>;
} {
  const modes: Record<string, string> = {};
  let shared = '';
  for (const [heading, body] of Object.entries(splitTitledSections(raw))) {
    if (heading === 'shared') {
      shared = body;
      continue;
    }
    const match = heading.match(/^mode:\s*([a-z0-9-]+)$/);
    if (match) modes[match[1]] = body;
  }
  return { shared, modes };
}

/** The stages of the durable research pipeline that carry server-owned wording. */
export type ResearchPromptStage = 'plan' | 'synthesize';

/**
 * The server-owned instructions for one research stage. Null when the file is
 * unreadable or the stage has no section, in which case the pipeline refuses
 * the run rather than sending an unguided prompt.
 */
export async function getResearchPrompt(stage: ResearchPromptStage): Promise<string | null> {
  const raw = await loadPrompt(RESEARCH_PROMPT_PATH);
  if (!raw) return null;
  return splitTitledSections(raw)[stage] || null;
}

/**
 * The server-owned instructions for one learning mode: the shared contract
 * followed by the mode's own section. Null when the file is unreadable or
 * the mode has no section, so the turn simply runs without mode behavior.
 */
export async function getLearningModePrompt(mode: LearningModeId): Promise<string | null> {
  const raw = await loadPrompt(LEARNING_MODES_PROMPT_PATH);
  if (!raw) return null;
  const { shared, modes } = parseLearningModeSections(raw);
  const own = modes[mode];
  if (!own) {
    console.warn(
      `[prompts] learning-modes.md has no "## mode: ${mode}" section; turn runs without mode behavior`,
    );
    return null;
  }
  return [own, shared].filter(Boolean).join('\n\n');
}

/* Test hook — wipe the in-memory cache so tests can simulate file edits
   without going through the filesystem. Not exported on the route layer. */
export function _clearPromptCacheForTests() {
  promptLoader.clear();
}
