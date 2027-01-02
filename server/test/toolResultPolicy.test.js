import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canRetryCorrectedCodeExecution,
  canRetryIdenticalToolCall,
  isTransientPageFetchFailure,
  normalizeToolResultRetryability,
} from '../src/routes/chat/pipeline/toolResultPolicy.js';

test('corrected Python code can retry user syntax/runtime errors within budget', () => {
  for (const errorCode of [
    'syntax_error',
    'code_execution_failed',
    'code_too_large',
    'output_limit_exceeded',
  ]) {
    assert.equal(
      canRetryCorrectedCodeExecution({ status: 'failed', errorCode }, 2),
      true,
      errorCode,
    );
  }
  assert.equal(canRetryCorrectedCodeExecution({ status: 'failed', error: 'NameError' }, 1), true);
  assert.equal(
    canRetryCorrectedCodeExecution({ status: 'failed', errorCode: 'syntax_error' }, 0),
    false,
  );
});

test('unrecoverable sandbox, authorization and timeout errors never prompt same-turn re-execution', () => {
  for (const errorCode of [
    'missing_user',
    'session_not_owned',
    'code_interpreter_disabled',
    'code_interpreter_unavailable',
    'pyodide_worker_boot_failed',
    'pyodide_worker_failed',
    'pyodide_worker_invalid_result',
    'execution_queue_timeout',
    'execution_timeout',
    'execution_cancelled',
    'daily_execution_limit_reached',
    'illustration_not_supported',
  ]) {
    assert.equal(
      canRetryCorrectedCodeExecution({ status: 'failed', errorCode }, 2),
      false,
      errorCode,
    );
  }
  assert.equal(canRetryCorrectedCodeExecution({ status: 'completed' }, 2), false);
  assert.equal(canRetryCorrectedCodeExecution({ status: 'timeout' }, 2), false);
  assert.equal(canRetryCorrectedCodeExecution({ status: 'cancelled' }, 2), false);
});

test('only failed calls can carry an explicit retry flag', () => {
  for (const status of ['completed', 'cancelled', 'running', undefined]) {
    assert.equal(normalizeToolResultRetryability({ status, retryable: true }).retryable, false);
  }
  assert.equal(normalizeToolResultRetryability({ status: 'failed' }).retryable, false);
  assert.equal(normalizeToolResultRetryability({ status: 'failed', retryable: true }).retryable, true);
});

test('an identical page read is only retried for a transient failure', () => {
  for (const reason of ['HTTP 408', 'HTTP 429', 'HTTP 502']) {
    assert.equal(isTransientPageFetchFailure('http_status', reason), true);
  }
  assert.equal(isTransientPageFetchFailure('dns_failure'), true);
  for (const reason of ['HTTP 401', 'HTTP 403', 'HTTP 404', 'HTTP 410', undefined]) {
    assert.equal(isTransientPageFetchFailure('http_status', reason), false);
  }
  for (const code of ['invalid_url', 'invalid_scheme', 'pdf_parse_failed', 'unsupported_content_type']) {
    assert.equal(isTransientPageFetchFailure(code), false);
  }
  assert.equal(canRetryIdenticalToolCall({ status: 'failed', errorCode: 'invalid_query', retryable: true }, true), false);
  assert.equal(canRetryIdenticalToolCall({ status: 'failed', errorCode: 'http_status', retryable: true }, false), false);
});
