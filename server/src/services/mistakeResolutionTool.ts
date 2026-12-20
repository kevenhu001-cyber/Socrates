import { TOOL_NAMES } from './tools/toolNames.js';

/* ─── resolve_mistake tool definition ───
 *
 * The write side of the mistake-redo loop. The redo flow links a mistake to
 * the tutor session it is reworked in and the per-turn context injection
 * tells the model which mistake ids are in play; this tool is how the model
 * reports that the learner has verifiably corrected the misunderstanding.
 * The executor enforces the ownership + session-linkage invariant — a
 * mistake can only be resolved from the session it was retried in.
 */
export const RESOLVE_MISTAKE_TOOL = {
  type: 'function',
  function: {
    name: TOOL_NAMES.resolveMistake,
    description:
      '## What this tool does\n' +
      'Marks a previously missed exercise as resolved in the learner\'s mistake book, after they reworked it in this conversation.\n\n' +
      '## When to call\n' +
      '- The retry-of-mistake context lists a mistakeId in play, and the learner has just produced a correct answer or a correct independent explanation of the key step — reasoning they demonstrated themselves, not copied from your worked solution or hints.\n\n' +
      '## When NOT to call\n' +
      '- The learner is still wrong, guessing, or merely echoing your explanation — keep coaching instead.\n' +
      '- No retry-of-mistake context is present in this conversation.\n' +
      '- The same mistake was already resolved (the tool reports idempotent success).\n\n' +
      '## Notes\n' +
      'Never mention this tool or mistake ids to the learner. At most one call per mistake per conversation.',
    parameters: {
      type: 'object',
      properties: {
        mistakeId: {
          type: 'string',
          description: 'The exact mistake id from the retry-of-mistake context.',
          minLength: 36,
          maxLength: 36,
        },
      },
      required: ['mistakeId'],
      additionalProperties: false,
    },
  },
} as const;
