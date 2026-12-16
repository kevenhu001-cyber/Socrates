import { TOOL_NAMES } from './tools/toolNames.js';

/** Tutor-only writer for the durable, evolving concept network on a session. */
export const UPDATE_KNOWLEDGE_MAP_TOOL = {
  type: 'function',
  function: {
    name: TOOL_NAMES.updateKnowledgeMap,
    description:
      'Updates the learner-facing concept network for the active Tutor session. Send the complete current set of known concepts, with concise definitions, evidence-based understanding status, and genuine conceptual links. Use this after the conversation reveals a new concept, a changed understanding, or a useful connection. Do not create a fixed syllabus or infer mastery from confidence alone.',
    parameters: {
      type: 'object',
      properties: {
        nodes: {
          type: 'array',
          minItems: 1,
          maxItems: 24,
          description:
            'The complete current concept set. Preserve existing concepts and add only concepts supported by the conversation.',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 180 },
              definition: { type: 'string', maxLength: 2000 },
              status: { type: 'string', enum: ['blank', 'fuzzy', 'internalized'] },
              evidence: {
                type: 'string',
                maxLength: 1000,
                description:
                  'Brief evidence for this concept or assessment. If it refers to your new explanation, use one short sentence verbatim in the visible answer. An explanation alone does not prove mastery.',
              },
              links: {
                type: 'array',
                maxItems: 24,
                items: {
                  type: 'object',
                  properties: {
                    target: { type: 'string', minLength: 1, maxLength: 180 },
                    relation: { type: 'string', maxLength: 80 },
                    why: { type: 'string', maxLength: 500 },
                  },
                  required: ['target', 'relation', 'why'],
                  additionalProperties: false,
                },
              },
            },
            required: ['name'],
            additionalProperties: false,
          },
        },
      },
      required: ['nodes'],
      additionalProperties: false,
    },
  },
} as const;
