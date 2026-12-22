import { TOOL_NAMES } from './tools/toolNames.js';

/** Native tools target the current turn's server-owned evidence and UI. */
export const CITE_SOURCES_TOOL = {
  type: 'function' as const,
  function: {
    name: TOOL_NAMES.citeSources,
    description:
      'Attach verified source references to sentences in the answer you are writing. The reliable workflow: write one or two sentences grounded in a source, then IMMEDIATELY call this tool while your exact wording is fresh, then continue writing. Do not write the whole answer first and cite afterwards — you cannot reproduce earlier prose exactly from memory, and a mismatched quote is rejected. For each claim, quote is a short distinctive phrase (5–15 words) copied from the sentence you just wrote — never text copied from a page or snippet — with sourceIds returned by web_search/web_fetch or listed as Verified PDF page. Matching tolerates small case/punctuation/whitespace drift, but different wording never matches. When a quote repeats in your prose, supply the zero-based occurrence. Never write numerical citation markers like [1] yourself; the UI renders inline references and a Sources list, so do not append a bibliography or raw URLs. Search snippets are not proof of an entire page: open a source when its context matters.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['claims'],
      properties: {
        claims: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['quote', 'sourceIds'],
            properties: {
              quote: { type: 'string', minLength: 1, maxLength: 2000 },
              sourceIds: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'string' } },
              occurrence: { type: 'integer', minimum: 0, maximum: 1000 },
            },
          },
        },
      },
    },
  },
};

export const PATCH_INTELLIGENT_UI_TOOL = {
  type: 'function' as const,
  function: {
    name: TOOL_NAMES.patchIntelligentUi,
    description:
      'Update a committed render_intelligent_ui surface in this turn without replacing its controls or local state. surfaceId is the render tool call ID; initial revision is 0, then use the returned revision. Apply an atomic list of add, patch, remove operations. patch changes props only, preserving id/type/parent. remove also removes descendants. Keep at least one valid node. A stale revision or unsafe operation rejects the whole transaction. Never use this tool to execute HTML, CSS or JS.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['surfaceId', 'revision', 'operations'],
      properties: {
        surfaceId: { type: 'string', minLength: 1, maxLength: 200 },
        revision: { type: 'integer', minimum: 0 },
        operations: {
          type: 'array',
          minItems: 1,
          maxItems: 40,
          description:
            'add requires a complete node; patch requires nodeId and props; remove requires nodeId.',
          items: {
            type: 'object',
            required: ['op'],
            additionalProperties: false,
            properties: {
              op: { type: 'string', enum: ['add', 'patch', 'remove'] },
              nodeId: { type: 'string' },
              props: {
                type: 'object',
                description:
                  'Changed node properties only, without id/type/parent. A changed program is the complete demonstration program, not a fragment.',
              },
              node: {
                type: 'object',
                description:
                  'A complete node with the same shape as one render_intelligent_ui nodes[] entry.',
              },
            },
          },
        },
      },
    },
  },
};
