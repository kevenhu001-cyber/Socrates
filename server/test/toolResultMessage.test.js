import assert from 'node:assert/strict';
import test from 'node:test';

import { formatToolResultContent } from '../src/routes/chat/pipeline/toolResultMessage.js';
import {
  normalizeToolResultRetryability,
  recordToolResultAndBoundRetryability,
} from '../src/routes/chat/pipeline/toolResultPolicy.js';
import { executeProjectConnector } from '../src/routes/chat/pipeline/executors/connectors.js';
import { PROJECT_CONNECTOR_TOOL_NAMES } from '../src/services/integrations/projectConnectorTools.js';
import { createToolTurnPolicy } from '../src/services/tools/toolTurnPolicy.js';

test('image artifacts are download-only rather than another inline renderer', () => {
  const content = formatToolResultContent('code_interpreter', {
    status: 'completed',
    exitCode: 0,
    durationMs: 12,
    artifactFileIds: [{ id: 'file-123', name: 'plot.png', mimeType: 'image/png' }],
    stdout: 'plot saved',
  });

  assert.match(content, /\[id:file-123\]/);
  assert.match(content, /downloads only/);
  assert.match(content, /render_intelligent_ui/);
  assert.doesNotMatch(content, /!\[/);
});

test('non-image artifacts do not prompt the model to cite an image', () => {
  const content = formatToolResultContent('code_interpreter', {
    status: 'completed',
    exitCode: 0,
    durationMs: 12,
    artifactFileIds: [{ id: 'file-csv', name: 'data.csv', mimeType: 'text/csv' }],
    stdout: 'table saved',
  });

  assert.doesNotMatch(content, /Any image files listed above/);
});

test('code interpreter failures preserve remediation details and stderr tail', () => {
  const content = formatToolResultContent('code_interpreter', {
    status: 'failed',
    errorCode: 'execution_timeout',
    retryable: false,
    errorMessage: 'execution timed out',
    stderr: Array.from({ length: 21 }, (_, index) => `line ${index}`).join('\n'),
    artifactFileIds: [{ name: 'trace.txt' }],
  });

  assert.match(content, /\[error_code: execution_timeout\]/);
  assert.match(content, /\[retryable: no\]/);
  assert.match(content, /STOP retrying this exact code/);
  assert.match(content, /earlier stderr lines truncated/);
  assert.match(content, /line 20/);
});

test('visualization, plan and spec feedback covers success and correction paths', () => {
  const plan = formatToolResultContent('create_document', {
    status: 'completed',
    plan: { title: 'Plan' },
    output: 'plan body',
  });
  assert.match(plan, /\[plan prepared\]/);
  const spec = formatToolResultContent('create_document', {
    status: 'completed',
    output: 'spec body',
  });
  assert.match(spec, /\[spec prepared\]/);
  assert.match(spec, /Present the prepared spec directly in your reply/);

  const correction = formatToolResultContent('create_document', {
    status: 'failed',
    errorCode: 'plan_spec_invalid',
    retryable: true,
    correction: 'fix the steps',
  });
  assert.equal(correction, 'fix the steps');
  const fallback = formatToolResultContent('create_document', {
    status: 'failed',
    errorCode: 'spec_spec_invalid',
    retryable: false,
    detail: ['title is required'],
  });
  assert.match(fallback, /\[field_errors:/);
});

test('search, fetch and connector failures explain the next action', () => {
  /* The workspace agent was retired: its name must fall through to the
     generic failure copy instead of a workspace-specific instruction. */
  const retired = formatToolResultContent('workspace_agent', {
    status: 'failed',
    errorCode: 'agent_failed',
    error: 'runner stopped',
  });
  assert.doesNotMatch(retired, /workspace run is rendered inline/);
  assert.doesNotMatch(retired, /Do not start a duplicate run/);

  const search = formatToolResultContent('web_search', {
    status: 'failed',
    errorCode: 'rate_limited',
    retryable: false,
    detail: 'try later',
  });
  assert.match(search, /Recover silently.*one meaningfully revised query/);
  assert.match(search, /Never quote diagnostics/);

  for (const [errorCode, expected] of [
    ['offset_out_of_range', /previous next_offset/],
    ['page_cache_miss', /fresh page snapshot/],
    ['invalid_paging_arguments', /max_chars from 1 to 30000/],
    ['network_failed', /prefer an equivalent public source/],
  ]) {
    const fetch = formatToolResultContent('web_fetch', {
      status: 'failed',
      errorCode,
      detail: 'details',
    });
    assert.match(fetch, expected);
  }

  const connector = formatToolResultContent('arxiv_search', {
    status: 'failed',
    errorCode: 'provider_down',
    retryable: true,
    detail: 'unavailable',
  });
  assert.match(connector, /Do not fabricate results/);

  const openConnector = formatToolResultContent('oc_googlecalendar_find_event', {
    status: 'failed',
    errorCode: 'provider_rejected_query',
    retryable: false,
    detail: 'The provider rejected this query.',
  });
  assert.match(openConnector, /Do not blindly repeat the same call/);
  assert.match(openConnector, /continue without this source or use another tool/);

  const uncertainImageTask = formatToolResultContent('oc_jimeng_ai_submit_image_generation_4_6', {
    status: 'failed',
    errorCode: 'connector_error',
    retryable: true,
  });
  assert.match(uncertainImageTask, /\[retryable: no\]/);
  assert.match(uncertainImageTask, /Do not submit it again automatically/);
});

test('failure feedback keeps error narration out of the answer body', () => {
  const code = formatToolResultContent('code_interpreter', {
    status: 'failed',
    errorCode: 'execution_timeout',
    retryable: false,
    errorMessage: 'execution timed out',
  });
  assert.match(code, /internal/i);
  assert.doesNotMatch(code, /explain the error to the user/i);

  const connector = formatToolResultContent('arxiv_search', {
    status: 'failed',
    errorCode: 'provider_down',
    retryable: true,
    detail: 'unavailable',
  });
  assert.match(connector, /internal/i);
  assert.doesNotMatch(connector, /Explain the error/i);

  const generic = formatToolResultContent('some_tool', { status: 'failed', error: 'failed' });
  assert.match(generic, /internal/i);

  const withDetail = formatToolResultContent('read_attachment', {
    status: 'failed',
    error: 'invalid_file_id',
    detail: 'Pass the fileId uuid exactly as shown in the [Attached file: …] pointer.',
  });
  assert.match(withDetail, /\[detail: Pass the fileId uuid exactly/);
});

test('corrections honor the retry budget and completed results retain their payload', () => {
  assert.match(
    formatToolResultContent('some_tool', {
      status: 'failed',
      retryable: true,
      correction: 'schema feedback',
    }),
    /\[retryable: yes\][\s\S]*schema feedback/,
  );
  const exhausted = formatToolResultContent('some_tool', {
    status: 'failed',
    retryable: false,
    correction: 'schema feedback',
  });
  assert.match(exhausted, /\[retryable: no\]/);
  assert.doesNotMatch(exhausted, /schema feedback/);
  assert.equal(
    formatToolResultContent('some_tool', { status: 'completed', output: 'result' }),
    'result',
  );
  assert.match(
    formatToolResultContent('some_tool', { status: 'failed', error: 'failed' }),
    /\[retryable: no\]/,
  );
});

test('tool failures expose the same explicit retryability to connector events and model feedback', async () => {
  const missingRetryability = normalizeToolResultRetryability({
    status: 'failed',
    errorCode: 'app_not_connected',
  });
  assert.equal(missingRetryability.retryable, false);
  assert.match(formatToolResultContent('some_tool', missingRetryability), /\[retryable: no\]/);

  const transient = normalizeToolResultRetryability({
    status: 'failed',
    errorCode: 'provider_down',
    retryable: true,
  });
  assert.equal(transient.retryable, true);
  assert.match(formatToolResultContent('some_tool', transient), /\[retryable: yes\]/);

  const events = [];
  const call = {
    id: 'connector-call',
    type: 'function',
    function: { name: PROJECT_CONNECTOR_TOOL_NAMES.GITHUB_IDENTITY, arguments: '' },
  };
  const outcome = await executeProjectConnector({}, call, {
    emitter: { event: (_type, payload) => events.push(payload) },
    req: { userId: 'test-user' },
    projectConnectorConnectionsByProvider: { github: null },
    toolPolicy: createToolTurnPolicy(),
  });
  assert.equal(events[0].retryable, outcome.result.retryable);
  assert.equal(outcome.outcomeRecorded, true);
  assert.equal(outcome.result.retryable, false);
  assert.match(formatToolResultContent(call.function.name, outcome.result), /\[retryable: no\]/);
});

test('transient connector retries stop when the per-tool failure budget is exhausted', () => {
  const policy = createToolTurnPolicy({ perToolFailureLimit: 1 });
  const result = recordToolResultAndBoundRetryability(
    'oomol_gmail_search_threads',
    {
      status: 'failed',
      errorCode: 'rate_limited',
      retryable: true,
    },
    policy,
  );

  assert.equal(result.retryable, false);
  assert.equal(policy.remainingRetries('oomol_gmail_search_threads'), 0);
  assert.match(formatToolResultContent('oomol_gmail_search_threads', result), /\[retryable: no\]/);
});

test('code failure feedback only supplies the matching remedy', () => {
  const output = formatToolResultContent('code_interpreter', {
    status: 'failed',
    errorCode: 'execution_timeout',
    retryable: true,
    stderr: 'Timed out',
    stdout: 'partial data',
  });
  assert.match(output, /Suggested fix:.*vectorized/);
  assert.doesNotMatch(output, /micropip|NameError|svg_illustration/);
  assert.match(output, /partial data/);
});
