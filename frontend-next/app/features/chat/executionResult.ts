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
}

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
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
  };
}
