/**
 * Public facade for the pure tool-run view model.
 *
 * Domain logic lives in focused modules so layout, state, output normalization,
 * row details, aggregation, and legacy HTML compatibility can evolve separately.
 */
export type * from './toolRunModel.types.ts';
export { attachmentOutputsOf, toolOutputsOf } from './toolOutputs.ts';
export {
  agentRunStateOf,
  runStartedAt,
  toolRunStateOf,
} from '../../chat/toolPresentation/toolPresentationState';
export {
  buildTurnLayout,
  findThinkRanges,
  groupOutputCalls,
  groupShowsHeader,
  isRowMountableAt,
  isSentenceCompleteAt,
  sortableToolCalls,
  visualizationSpecKey,
} from './toolRunLayout.ts';
export {
  approvalViewOf,
  clippedText,
  detailText,
  extractCodePreview,
  groupSources,
  normalizeSources,
  rawDetailText,
  toolRunView,
  truncateLines,
} from './toolRunDetails.ts';
export { groupViewOf, toolRunGroupView } from './toolRunGroupModel.ts';
export { stripLegacyToolHtml } from './toolRunLegacyHtml.ts';
