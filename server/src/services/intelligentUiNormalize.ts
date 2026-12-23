import { compileUiSource } from './intelligentUiJsx.js';
/**
 * Shape normalization for `render_intelligent_ui` arguments.
 *
 * Delegates to shared DOM-free @socrates/core normalization so server
 * and client apply the exact same deterministic repairs.
 */
import {
  asArray,
  numberLike,
  normalizeIntelligentUiNode as coreNormalizeNode,
  normalizeIntelligentUiArgs as coreNormalizeArgs,
  normalizeIntelligentUiPatchArgs as coreNormalizePatchArgs,
} from '@socrates/core/intelligentUiNormalize';
export { initialStateForNodes } from '@socrates/core/intelligentUiNormalize';
import { normalizeDemonstrationProgram as normalizeCoreDemonstrationProgram } from '@socrates/core/demonstration';

export { asArray, numberLike };

export function normalizeDemonstrationProgram(program: unknown): unknown {
  return normalizeCoreDemonstrationProgram(program);
}

export function normalizeIntelligentUiNode(raw: unknown): unknown {
  return coreNormalizeNode(raw);
}

export function normalizeIntelligentUiArgs(value: unknown): unknown {
  if (value && typeof value === 'object' && 'nodes' in value && Array.isArray(value.nodes)) {
    const [node] = value.nodes;
    if (value.nodes.length === 1 && node?.type === 'jsx' && typeof node.source === 'string') {
      try {
        return coreNormalizeArgs({ ...value, nodes: compileUiSource(node.source) });
      } catch {
        // Leave the unknown wire type for the existing validation / retry path.
        return value;
      }
    }
  }
  return coreNormalizeArgs(value);
}

export function normalizeIntelligentUiPatchArgs(value: unknown): unknown {
  return coreNormalizePatchArgs(value);
}
