import { TOOL_NAMES } from './tools/toolNames.js';

/** Native tools target the current turn's server-owned evidence and UI. */
export const CITE_SOURCES_TOOL = {
  type: 'function' as const,
  function: {
    name: TOOL_NAMES.citeSources,
    description:
      'Attach verified source references to claims already written in this answer. First write the factual prose, then call this tool with exact quotes and source IDs returned by web_search/web_fetch or listed as Verified PDF page in the attachment evidence. Do not write numerical citation markers yourself. A quote is a verbatim substring of the answer you already wrote in this turn — never text copied from a page or a search snippet — and it must match that prose uniquely; for repeated quotes supply the zero-based occurrence. The UI renders inline references and a Sources list; do not append a separate bibliography, source list, or raw URLs for the pages attached through this tool. Search snippets are not proof of an entire page: open a source when its context matters.',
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
