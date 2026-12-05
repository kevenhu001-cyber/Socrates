/**
 * Public facade for the pure tool-run view model.
 *
 * Domain logic lives in focused modules so layout, state, output normalization,
 * source normalization and legacy HTML compatibility can evolve separately.
 */
export type * from './toolRunModel.types.ts';
export { attachmentOutputsOf, toolOutputsOf } from './toolOutputs.ts';
export { runStartedAt, toolRunStateOf } from '../../chat/toolPresentation/toolPresentationState';
export {
  buildTurnLayout,
  findThinkRanges,
  groupOutputCalls,
  isRowMountableAt,
  isSentenceCompleteAt,
  sortableToolCalls,
  visualizationSpecKey,
} from './toolRunLayout.ts';
export { normalizeSources } from './toolRunDetails.ts';
export { stripLegacyToolHtml } from './toolRunLegacyHtml.ts';
