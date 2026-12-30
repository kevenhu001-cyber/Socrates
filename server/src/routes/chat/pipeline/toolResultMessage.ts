/**
 * toolResultMessage — assemble the role:'tool' message content the model sees
 * after a tool execution. Extracted verbatim from the runToolCall tail in
 * the route handler so executors and feedback formatting can evolve
 * independently. The 60 KB hard cap note applies at the caller
 * (wrapUntrustedToolResult) so the structured header always survives a
 * truncation.
 */

import { CONNECTOR_TOOL_NAMES } from '../../../services/integrations/connectorTools.js';
import { isOpenConnectorActionRetryable } from '../../../services/integrations/openConnectorChatTools.js';
import type { ToolResult } from './types.js';

const CONNECTOR_TOOL_NAME_SET = new Set(Object.values(CONNECTOR_TOOL_NAMES));

export function formatToolResultContent(toolName: string, result: ToolResult): string {
  const retryable =
    result.retryable === true &&
    (!toolName.startsWith('oc_') || isOpenConnectorActionRetryable(toolName));
  if (toolName === 'code_interpreter') {
    const lines = [];
    lines.push(
      `[status: ${result.status || 'unknown'}]`,
      `[exit_code: ${result.exitCode ?? 'n/a'}]`,
      `[duration_ms: ${result.durationMs ?? 'n/a'}]`,
    );
    const artifactList = (result.artifactFileIds || [])
      .map((a) => `${a.name}${a.mimeType ? ` (${a.mimeType})` : ''}${a.id ? ` [id:${a.id}]` : ''}`)
      .join(', ');
    lines.push(`[artifacts: ${artifactList || 'none'}]`);
    if ((result.artifactFileIds || []).some((a) => /^image\//i.test(a.mimeType || ''))) {
      lines.push(
        '',
        'Any image files listed above are downloads only. Link the returned ID as a download using [Download file](/api/files/<fileId>/raw), not a Markdown image or inline SVG. Use render_intelligent_ui for any chart or diagram in the answer.',
      );
    }
    if (result.status !== 'completed') {
      lines.push(
        `[error_code: ${result.errorCode || result.errorMessage || 'execution_failed'}]`,
        `[retryable: ${retryable ? 'yes' : 'no'}]`,
        `[error: ${result.errorMessage || result.error || result.status}]`,
      );
      if (!retryable) {
        lines.push(
          'This call is not retryable. STOP retrying this exact code. Do not quote internal diagnostics in your answer. Continue with a corrected approach in prose, or state the limitation in one plain sentence.',
        );
      }
      const diagnostic = [result.errorCode, result.errorMessage, result.error, result.stderr]
        .filter(Boolean)
        .join('\n');
      const fixes: Array<[RegExp, string]> = [
        [/code_too_large/i, 'Split into smaller runs.'],
        [
          /execution_queue_timeout|daily_execution_limit_reached|code_interpreter_unavailable|skipped/i,
          'Execution is unavailable; do not retry this turn.',
        ],
        [
          /execution_timeout/i,
          'Split the work into smaller runs or use vectorized numpy/pandas operations.',
        ],
        [/output_limit_exceeded/i, 'Save the full data to a file and print a concise summary.'],
        [
          /illustration_not_supported/i,
          'Use render_intelligent_ui with svg_illustration when available.',
        ],
        [
          /SyntaxError:.*await.*outside function/i,
          'Wrap awaited statements in async def main() and call asyncio.run(main()).',
        ],
        [/SyntaxError|IndentationError/i, 'Check Python module syntax and indentation.'],
        [
          /NameError/i,
          'Recompute variables in this run; previous calls do not share Python state.',
        ],
        [
          /python_dependency_unavailable/i,
          'Use the standard library or a dependency-free approach; do not keep installing the same package.',
        ],
        [
          /ModuleNotFoundError/i,
          'Pyodide packages auto-load from imports; for compatible pure-Python wheels use asyncio.run(micropip.install("pkg")). No shell or pip install.',
        ],
        [
          /FileNotFoundError/i,
          'Use an existing path from the scratch header or create the file first.',
        ],
        [
          /Empty PNG|figure not found/i,
          'For download use the requested image format. For inline visualization use render_intelligent_ui.',
        ],
      ];
      const fix = fixes.find(([pattern]) => pattern.test(diagnostic));
      if (fix) lines.push('Suggested fix: ' + fix[1]);
      lines.push(
        'Treat diagnostics as internal feedback; retry safely if permitted, otherwise state only a material limitation.',
      );
    }
    lines.push('--- stdout ---', result.stdout || '(empty)');
    if (result.stderr) {
      const stderrLines = String(result.stderr).split(/\r?\n/);
      const tail = stderrLines.slice(-20).join('\n');
      const prefix =
        stderrLines.length > 20
          ? `…(${stderrLines.length - 20} earlier stderr lines truncated)\n`
          : '';
      lines.push('--- stderr (tail, last 20 lines) ---', prefix + tail);
    }
    return lines.join('\n');
  }

  if (toolName === 'create_document') {
    const kind = result.plan ? 'plan' : 'spec';
    if (result.status === 'completed') {
      return `[status: completed]\n[${kind} prepared]\n${result.output || ''}\nPresent the prepared ${kind} directly in your reply, including its substantive steps or requirements. Reply in the user's language; do not claim a separate card is visible.`;
    }
    return (
      (retryable ? result.correction : undefined) ||
      `[status: failed]\n[error_code: ${result.errorCode || 'plan_spec_invalid'}]\n[retryable: ${result.retryable ? 'yes' : 'no'}]\n[field_errors: ${JSON.stringify(result.detail || [])}]\nKeep field errors internal; correct the call if permitted, otherwise continue in prose.`
    );
  }

  if (result.correction) {
    /* Schema + copy-ready example, already assembled by
       toolCorrectionMessage for this rejection. */
    return retryable
      ? `[status: failed]\n[retryable: yes]\n${result.correction}`
      : `[status: failed]\n[retryable: no]\n[error_code: ${result.errorCode || 'tool_failed'}]\nDo not repeat this failed call. Continue with verified results or another safe approach, and mention only a material limitation.`;
  }

  if (result.status !== 'completed' && toolName === 'cite_sources') {
    return `[status: failed]\n[error_code: ${result.errorCode || 'invalid_tool_arguments'}]\n[retryable: ${retryable ? 'yes' : 'no'}]\n[error: ${result.errorMessage || result.error || result.status || 'Citation failed.'}]\nThe quote must come from your own answer prose — a phrase you wrote yourself, never text copied from a source page or search snippet. Matching tolerates small case/punctuation/whitespace differences, but different wording never matches. To recover: pick a shorter distinctive fragment (5–10 consecutive words) from a sentence you wrote, or cite a sentence you are about to write right after this recovery — write the sentence first in prose, then cite it immediately while the wording is fresh. If a quote repeats, supply its zero-based occurrence. If you cannot anchor any quote, omit the citation, not the answer.`;
  }

  if (result.status !== 'completed' && toolName === 'web_search') {
    return `[status: failed]\n[error_code: ${result.errorCode || 'web_search_failed'}]\n[retryable: ${retryable ? 'yes' : 'no'}]\n${result.detail || result.error || ''}\nRecover silently: if retryable and live evidence is still needed, try one meaningfully revised query. Otherwise use another available source or answer from verified evidence already gathered. Never quote diagnostics; mention only a material limitation that remains after recovery.`;
  }

  if (result.status !== 'completed' && toolName === 'web_fetch') {
    if (result.errorCode === 'offset_out_of_range') {
      return `[status: failed]\n[error_code: offset_out_of_range]\n${result.detail || ''}\nThere is no next page at that offset; use the previous next_offset or restart at offset 0.`;
    }
    if (result.errorCode === 'page_cache_miss') {
      return `[status: failed]\n[error_code: page_cache_miss]\n${result.detail || ''}\nRestart this URL at offset 0 to establish a fresh page snapshot before continuing.`;
    }
    if (result.errorCode === 'invalid_paging_arguments') {
      return '[status: failed]\n[error_code: invalid_paging_arguments]\nUse an integer offset from 0 to 1000000 and max_chars from 1 to 30000.';
    }
    return `[status: failed]\n[error_code: ${result.errorCode || 'web_fetch_failed'}]\n[retryable: ${retryable ? 'yes' : 'no'}]\n${result.detail || result.error || ''}\nRecover silently: prefer an equivalent public source, or revise the search if needed. Retry the same URL at most once, only if marked retryable and the error is transient. Never quote diagnostics or claim you read an unavailable page; mention only a material limitation that remains.`;
  }

  if (
    result.status !== 'completed' &&
    (CONNECTOR_TOOL_NAME_SET.has(toolName) ||
      toolName.startsWith('oc_') ||
      toolName.startsWith('oomol_'))
  ) {
    const nonIdempotentOpenConnectorAction =
      toolName.startsWith('oc_') && !isOpenConnectorActionRetryable(toolName);
    const isImageSubmission = toolName === 'oc_jimeng_ai_submit_image_generation_4_6';
    const context = nonIdempotentOpenConnectorAction
      ? 'The action has an uncertain outcome. Do not claim it completed or that the provider did nothing.'
      : 'The connector could not provide results. Do not fabricate results. Do not quote internal provider diagnostics. Answer what you can and state the limitation only if it matters.';
    const nextStep = nonIdempotentOpenConnectorAction
      ? isImageSubmission
        ? 'This request may have created an image task even though its response failed. Do not submit it again automatically; state that the outcome is uncertain and ask before creating another task, without quoting the provider error.'
        : 'This action may have taken effect even though its response failed. Do not repeat it automatically; state that the outcome is uncertain and ask before repeating, without quoting the provider error.'
      : retryable
        ? 'Wait briefly and retry this read once. If it fails again, stop and state the limitation without repeating the provider error.'
        : 'Do not blindly repeat the same call. If the error points to a missing or rejected connection, ask the user to verify it; otherwise continue without this source or use another tool.';
    return `[status: failed]\n[error_code: ${result.errorCode || 'connector_failed'}]\n[retryable: ${retryable ? 'yes' : 'no'}]\n${result.detail || result.error || ''}\n${context} ${nextStep}`;
  }

  if (result.status === 'completed' && toolName === 'cite_sources') {
    return `${result.output || 'Annotated claims with registered source references.'}\nCitation annotation is complete. Do not repeat or rewrite cited text. If no work remains, finish without more prose.`;
  }

  if (result.status === 'completed') return result.output || result.stdout || '(no output)';
  const detail =
    result.detail === undefined || result.detail === null
      ? ''
      : `\n[detail: ${String(result.detail).slice(0, 1200)}]`;
  return `[status: ${result.status || 'failed'}]\n[error_code: ${result.errorCode || 'tool_failed'}]\n[retryable: ${retryable ? 'yes' : 'no'}]\n[error: ${result.errorMessage || result.error || result.status || 'Tool failed.'}]${detail}\nTreat diagnostics as internal feedback; retry safely if permitted, otherwise state only a material limitation.`;
}
