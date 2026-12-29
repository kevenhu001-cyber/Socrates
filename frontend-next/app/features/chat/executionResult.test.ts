import { describe, expect, it } from 'vitest';
import { executionResultOf, normalizeExecutionOutputItems } from './executionResult';

describe('executionResultOf output entries', () => {
  it('maps stored stdout and stderr into the reference stream entries', () => {
    const result = executionResultOf({ ok: true, stderr: 'warning' }, 'answer', false);

    expect(result?.outputItems).toEqual([
      { kind: 'stdout', text: 'answer\n' },
      { kind: 'stderr', text: 'warning' },
    ]);
  });

  it('keeps a distinct failure as the traceback entry', () => {
    const result = executionResultOf(
      { ok: false, stderr: 'Traceback: boom', userMessage: 'Execution failed' },
      '',
      true,
    );

    expect(result?.outputItems).toEqual([
      { kind: 'stderr', text: 'Traceback: boom' },
      { kind: 'error', text: 'Execution failed' },
    ]);
  });

  it('preserves explicit result entries for result-shaped executions', () => {
    const result = executionResultOf(
      { ok: true, outputItems: [{ kind: 'result', text: '20' }] },
      '20',
      false,
    );

    expect(result?.outputItems).toEqual([{ kind: 'result', text: '20' }]);
  });

  it('honors the lightweight result marker used by local fixtures', () => {
    const result = executionResultOf({ ok: true, outputKind: 'result' }, '20', false);

    expect(result?.outputItems).toEqual([{ kind: 'result', text: '20' }]);
  });

  it('filters malformed explicit entries', () => {
    expect(
      normalizeExecutionOutputItems([
        { kind: 'stdout', text: 'out' },
        { kind: 'debug', text: 'ignored' },
        { kind: 'stderr', text: '' },
        'not an entry',
      ]),
    ).toEqual([{ kind: 'stdout', text: 'out' }]);
  });
});
