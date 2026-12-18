export function asArray(value: unknown): unknown;
export function numberLike(value: unknown): unknown;
export function normalizeIntelligentUiNode(raw: unknown): unknown;
export function normalizeIntelligentUiArgs(value: unknown): unknown;
export function normalizeIntelligentUiPatchArgs(value: unknown): unknown;
export declare function initialStateForNodes(
  nodes: ReadonlyArray<{
    parent?: unknown;
    state?: unknown;
    type?: unknown;
    bind?: unknown;
    value?: unknown;
  }>,
): Record<string, unknown>;
