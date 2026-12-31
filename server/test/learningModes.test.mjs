import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  LEARNING_MODE_IDS,
  _clearPromptCacheForTests,
  getLearningModePrompt,
  getTeacherModePrompt,
  parseLearningModeSections,
} from '../src/lib/prompts.js';
import { appendTurnContext } from '../src/lib/chatPromptContext.js';
import { ChatPayloadSchema } from '../src/routes/chat/prepare/wire.js';
import { buildLearningModeTurn, buildReplyLanguageTurn } from '../src/routes/chat/prepare/context.js';

describe('RN-6 learning-mode prompts', () => {
  test('every mode stays compact and carries only mode-specific behavior', async () => {
    _clearPromptCacheForTests();
    for (const mode of LEARNING_MODE_IDS) {
      const prompt = await getLearningModePrompt(mode);
      assert.ok(prompt, `missing section for ${mode}`);
      assert.doesNotMatch(prompt, /Reply in the language|Answer language/);
      assert.match(prompt, /latest explicit request/);
      assert.match(prompt, /priority over the client lesson stage/);
      assert.doesNotMatch(prompt, /<(?:quiz|practice|flashcard|correct|o)[ >]/);
      assert.ok(prompt.length < 1_000, `${mode} prompt grew to ${prompt.length}`);
    }
  });

  test('teacher mode owns the shared native learning-card contract once', async () => {
    const prompt = await getTeacherModePrompt();
    assert.ok(prompt, 'missing teacher-mode prompt');
    assert.match(prompt, /type:"learning"/);
    assert.match(prompt, /render_intelligent_ui/);
    assert.match(prompt, /preferring multiple choice unless free response is requested/);
    assert.match(prompt, /options \[\{letter,text,explanation\}\]/);
    assert.match(prompt, /correct \(existing letters only\)/);
    assert.match(prompt, /graded:false, omit correct/);
    assert.match(prompt, /not the question or visible prose before submission/);
    assert.match(prompt, /withhold an unattempted answer unless requested/);
    assert.match(prompt, /resolve_mistake.*independently.*exact mistakeId/);
    assert.match(prompt, /keep stored answers private until the attempt/i);
  });

  test('recall asks for 3-5 native flashcards with a tool-free fallback', async () => {
    const prompt = await getLearningModePrompt('recall');
    assert.match(prompt, /three to five flashcards/);
    assert.match(prompt, /kind "flashcard", nonempty front.*back/);
    assert.match(prompt, /tool is unavailable, present Markdown question\/answer pairs/);
  });

  test('section parser ignores the preamble and unknown headings', () => {
    const { shared, modes } = parseLearningModeSections(
      '# T\nintro\n## shared\nS\n## mode: a\nA body\n## notes\nx\n',
    );
    assert.equal(shared, 'S');
    assert.deepEqual(modes, { a: 'A body' });
  });

  test('the turn block is server-owned and carries the focus as untrusted data', async () => {
    const block = await buildLearningModeTurn('practice', '  条件概率  ');
    assert.match(block, /^\[Learning mode: practice; server-owned\]\n/);
    assert.match(
      block,
      /<client_context_data scope="untrusted">\nLearning focus: 条件概率\n<\/client_context_data>$/,
    );
    assert.doesNotMatch(await buildLearningModeTurn('think', ''), /Learning focus/);
  });

  test('the server block leads the turn context on the last user message', () => {
    const out = appendTurnContext(
      [
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: 'a' },
        { role: 'user', content: 'q' },
      ],
      ['stage: explain'],
      null,
      '[Learning mode: recall; server-owned]\nR',
    );
    assert.equal(out[0].content, 'hi');
    const text = String(out[2].content);
    assert.ok(text.indexOf('[Learning mode: recall') < text.indexOf('[Current turn instructions'));
    assert.ok(text.startsWith('q\n\n[Learning mode: recall'));
  });

  test('the payload accepts known modes only', () => {
    const base = { messages: [{ role: 'user', content: 'x' }], mode: 'tutor' };
    assert.equal(
      ChatPayloadSchema.parse({ ...base, learningMode: 'recall' }).learningMode,
      'recall',
    );
    assert.throws(() => ChatPayloadSchema.parse({ ...base, learningMode: 'freestyle' }));
    assert.equal(ChatPayloadSchema.parse(base).learningMode, undefined);
  });
});

describe('answer-language preference', () => {
  test('only an explicit pin adds a turn block', () => {
    assert.equal(buildReplyLanguageTurn(undefined), null);
    assert.equal(buildReplyLanguageTurn('auto'), null);
    assert.match(buildReplyLanguageTurn('zh'), /^\[Answer language: Chinese \(简体中文\)/);
    assert.match(buildReplyLanguageTurn('en'), /^\[Answer language: English; server-owned\]/);
  });

  test('the turn supplies only the language setting, not a competing formatting policy', () => {
    assert.equal(buildReplyLanguageTurn('en'), '[Answer language: English; server-owned]');
  });

  test('the payload accepts the three known values only', () => {
    const base = { messages: [{ role: 'user', content: 'x' }] };
    assert.equal(ChatPayloadSchema.parse({ ...base, replyLanguage: 'zh' }).replyLanguage, 'zh');
    assert.equal(ChatPayloadSchema.parse(base).replyLanguage, undefined);
    assert.throws(() => ChatPayloadSchema.parse({ ...base, replyLanguage: 'fr' }));
  });
});
