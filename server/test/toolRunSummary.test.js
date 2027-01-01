/**
 * toolRunSummary — the generated row caption. Covers prompt composition,
 * output normalization, the env kill switch and silent degradation.
 */
import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeToolRun } from '../src/services/tools/toolRunSummary.ts';

const baseInput = {
  toolName: 'read_attachment',
  args: { fileId: 'f-1', question: '报价条款' },
  result: { status: 'completed', output: '[Page 3] 合同金额 120 万元，分三期支付。' },
  userPrompt: '帮我看看合同里的报价条款',
};

describe('summarizeToolRun', () => {
  beforeEach(() => {
    process.env.CHAT_TOOL_SUMMARY = '1';
  });

  it('sends tool name, arguments and result to the provider', async () => {
    let prompt = '';
    const summary = await summarizeToolRun(baseInput, {
      provider: null,
      complete: async (p) => {
        prompt = p;
        return '读取了合同第 3 页报价条款';
      },
    });
    assert.equal(summary, '读取了合同第 3 页报价条款');
    assert.match(prompt, /read_attachment/);
    assert.match(prompt, /报价条款/);
    assert.match(prompt, /合同金额 120 万元/);
    assert.match(prompt, /帮我看看合同里的报价条款/);
  });

  it('normalizes decorative wrappers the model adds unbidden', async () => {
    const summary = await summarizeToolRun(baseInput, {
      provider: null,
      complete: async () => '"Searched SiliconFlow for OCR models."',
    });
    assert.equal(summary, 'Searched SiliconFlow for OCR models');
  });

  it('falls back to the result JSON when there is no output text', async () => {
    let prompt = '';
    await summarizeToolRun(
      { ...baseInput, result: { status: 'completed', imageCount: 6 } },
      { provider: null, complete: async (p) => ((prompt = p), 'x') },
    );
    assert.match(prompt, /imageCount/);
  });

  it('omits generated captions that contain a URL, address, path, or code', async () => {
    for (const text of [
      'Read https://example.test/doc',
      'Read the message for user@example.test',
      'Read /tmp/notes',
      'Ran `print(2)`',
    ]) {
      const summary = await summarizeToolRun(baseInput, { provider: null, complete: async () => text });
      assert.equal(summary, null);
    }
  });

  it('does not ask for a completed caption for an unfinished action', async () => {
    let called = false;
    for (const status of ['failed', 'cancelled', 'pending']) {
      const summary = await summarizeToolRun({ ...baseInput, result: { status } }, {
        provider: null,
        complete: async () => { called = true; return 'found'; },
      });
      assert.equal(summary, null);
    }
    assert.equal(called, false);
  });

  it('returns null without a provider and without the test seam', async () => {
    const summary = await summarizeToolRun(baseInput, { provider: null });
    assert.equal(summary, null);
  });

  it('returns null when generation throws', async () => {
    const summary = await summarizeToolRun(baseInput, {
      provider: null,
      complete: async () => {
        throw new Error('upstream 429');
      },
    });
    assert.equal(summary, null);
  });

  it('honours the CHAT_TOOL_SUMMARY=0 kill switch', async () => {
    process.env.CHAT_TOOL_SUMMARY = '0';
    try {
      let called = false;
      const summary = await summarizeToolRun(baseInput, {
        provider: null,
        complete: async () => ((called = true), 'x'),
      });
      assert.equal(summary, null);
      assert.equal(called, false);
    } finally {
      delete process.env.CHAT_TOOL_SUMMARY;
    }
  });
});
