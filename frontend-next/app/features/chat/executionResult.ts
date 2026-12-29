import { toolArtifacts, toolOutputText, type ToolArtifactRef } from '@socrates/core/toolModel';
import type { ToolCall } from '@socrates/contracts';

/* A finished code run keeps three separate things: the console text, the
   user-facing failure line, and the stored files it produced. Stored tool
   rows carry the same fields the live executor emits, so one derivation
   covers both transports. */
export interface ExecutionResult {
  text: string;
  message: string;
  artifacts: ToolArtifactRef[];
  outputItems: ExecutionOutputItem[];
}

export type ExecutionOutputKind = 'stdout' | 'stderr' | 'result' | 'error';

export interface ExecutionOutputItem {
  kind: ExecutionOutputKind;
  text: string;
}

const OUTPUT_KINDS = new Set<ExecutionOutputKind>(['stdout', 'stderr', 'result', 'error']);

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}

export function isCodeExecutionTool(name: unknown) {
  return (
    typeof name === 'string' &&
    /code_interpreter|bash|terminal|shell|execute|^(?:run_)?command$/i.test(name)
  );
}

export function validFileId(id: string) {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id);
}

export function executionArtifactsOf(tool: Record<string, unknown>) {
  const artifacts = toolArtifacts({
    id: '',
    name: 'code_interpreter',
    artifacts: tool.artifacts as ToolCall['artifacts'],
  });
  const seen = new Set<string>();
  return artifacts.filter(({ id }) => {
    if (!validFileId(id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function normalizeExecutionOutputItems(value: unknown): ExecutionOutputItem[] {
  if (!Array.isArray(value)) return [];
  const items: ExecutionOutputItem[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const kind = record.kind;
    const itemText = text(record.text);
    if (typeof kind !== 'string' || !OUTPUT_KINDS.has(kind as ExecutionOutputKind) || !itemText)
      continue;
    items.push({ kind: kind as ExecutionOutputKind, text: itemText });
  }
  return items;
}

/* Socrates stores shell streams separately, while the reference renderer
   consumes ordered output entries. Preserve explicit entries when a transport
   supplies them; otherwise stdout/stderr become the shared stream card and a
   distinct failure becomes the traceback entry. */
function executionOutputItems(
  tool: Record<string, unknown>,
  output: string,
  stderr: string,
  message: string,
): ExecutionOutputItem[] {
  const explicit = normalizeExecutionOutputItems(
    tool.outputItems ?? tool.outputs ?? tool.outputEntries,
  );
  if (explicit.length) return explicit;
  const items: ExecutionOutputItem[] = [];
  const outputKind = tool.outputKind === 'result' ? 'result' : 'stdout';
  const streamFollows = outputKind === 'stdout' && stderr && stderr !== output;
  if (output) {
    items.push({
      kind: outputKind,
      text: streamFollows && !output.endsWith('\n') ? `${output}\n` : output,
    });
  }
  if (stderr && stderr !== output) items.push({ kind: 'stderr', text: stderr });
  if (message && message !== output && message !== stderr)
    items.push({ kind: 'error', text: message });
  return items;
}

export function executionResultOf(
  tool: Record<string, unknown>,
  result: unknown,
  isError: boolean,
): ExecutionResult | undefined {
  const output = text(result);
  const stderr = text(tool.stderr);
  const message = isError
    ? text(tool.userMessage) || text(tool.errorText) || text(tool.error) || text(tool.detail)
    : '';
  const files = executionArtifactsOf(tool);
  if (
    result == null &&
    !stderr &&
    !message &&
    !files.length &&
    !isError &&
    tool.ok !== true &&
    tool.status !== 'completed'
  )
    return undefined;
  return {
    text: toolOutputText({ id: '', name: 'code_interpreter', output, stderr }),
    message: message === output || message === stderr ? '' : message,
    artifacts: files,
    outputItems: executionOutputItems(tool, output, stderr, message),
  };
}
