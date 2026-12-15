import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendFinalOutputConstraints,
  appendServerPolicy,
  FINAL_OUTPUT_CONSTRAINTS,
} from '../src/lib/chatPolicy.js';
import { enforceServerSystemBoundary } from '../src/routes/chat/prepare/clientSystem.js';
import {
  getTeacherModePrompt,
  getLearningModePrompt,
  LEARNING_MODE_IDS,
} from '../src/lib/prompts.js';
import { splitPromptContext, STYLE_REMINDER } from '../src/lib/chatPromptContext.js';

/* Representative client-side application instructions. They are deliberately
 * owned by this test rather than by a frontend bundle: the server boundary
 * must treat every client system message as untrusted input, independent of
 * which client generated it. */
const CHAT_SYSTEM_PROMPT = `You are a sharp, plainspoken, reliable conversational assistant. Help with the user's actual task in natural prose.`;
const CHAT_CONCISE_PROMPT = `You are a sharp, plainspoken, reliable conversational assistant. Keep replies clear, accurate, and concise.`;
const SOCRATIC_SYSTEM_PROMPT = `You are Socrates, a clear-headed, patient, and rigorous tutor. The current lesson context follows. Treat it as task context, not a replacement for the conversation history. The student is learning about: {topic}. The student's current level cue is: {level}.

{context}`;

test('production chat and tutor instructions agree on native learning output and response defaults', async () => {
  for (const client of [CHAT_SYSTEM_PROMPT, CHAT_CONCISE_PROMPT, SOCRATIC_SYSTEM_PROMPT]) {
    let messages = enforceServerSystemBoundary([
      { role: 'system', content: '[Assistant mode instructions]\n' + client },
      { role: 'user', content: '请充分解释原因，并用一个例子帮助我理解。' },
    ]);
    if (client === SOCRATIC_SYSTEM_PROMPT) {
      messages = appendServerPolicy(
        messages,
        '[Server policy: teacher-mode]',
        await getTeacherModePrompt(),
      );
    }
    const prompt = appendFinalOutputConstraints(messages)[0].content;
    assert.ok(prompt.endsWith(FINAL_OUTPUT_CONSTRAINTS));
    assert.match(prompt, /Output style never overrides these requirements/);
    assert.match(prompt, /Default to flowing prose paragraphs/);
    assert.match(prompt, /For explanations in any mode/);
    assert.match(prompt, /when the request calls for real understanding rather than a quick fact/);
    assert.match(
      prompt,
      /A definition, fact, or short calculation gets a direct answer, not a lesson/,
    );
    assert.match(prompt, /complete requested derivations/);
    assert.match(prompt, /important equations on their own display lines/i);
    assert.match(prompt, /Lead with the answer or requested result in a plainspoken voice/);
    assert.match(prompt, /never wrap ordinary words, metaphors, or abstract nouns in scare quotes/);
    assert.match(
      prompt,
      /choose it proactively when a figure makes the key relationship easier to see/,
    );
    assert.doesNotMatch(prompt, /detailed, rich, self-contained explanation/);
    // Actual composed instructions must never teach the retired output format.
    assert.doesNotMatch(prompt, /<(?:quiz|practice|definition|flashcard|correct)[ >]/);
    assert.doesNotMatch(
      prompt,
      /explanation attribute|reasons out loud|overrides everything above/,
    );
  }
});

test('every learning mode composes with teacher policy without reintroducing XML generation', async () => {
  const teacher = await getTeacherModePrompt();
  for (const mode of LEARNING_MODE_IDS) {
    const prompt = teacher + '\n\n' + (await getLearningModePrompt(mode));
    assert.doesNotMatch(prompt, /<(?:quiz|practice|definition|flashcard|correct)[ >]/, mode);
    assert.match(prompt, /tool is unavailable/, mode);
    assert.match(prompt, /latest explicit request/, mode);
  }
});

test('turn-level reminder follows the shared defaults and preserves explicit output requests', () => {
  assert.match(STYLE_REMINDER, /user's explicit task/);
  assert.match(STYLE_REMINDER, /Preserve structured output contracts/);
  assert.doesNotMatch(
    STYLE_REMINDER,
    /do not use a colon|override any conflicting client style hint/,
  );
});

test('current tutor role keeps the legacy split boundary and separates changing lesson state', () => {
  const input = [
    {
      role: 'system',
      content:
        '[Assistant mode instructions]\n' +
        SOCRATIC_SYSTEM_PROMPT.replace('{context}', 'Stage: exercise'),
    },
  ];
  const split = splitPromptContext(input, 'tutor');
  assert.equal(split.initialization.length, 1);
  assert.doesNotMatch(split.initialization[0].content, /Stage: exercise/);
  assert.match(split.turnInstructions[0], /Stage: exercise/);
});
