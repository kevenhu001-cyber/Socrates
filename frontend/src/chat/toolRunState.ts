/** Web tool state uses the same lifecycle as the shared renderer. */
export {
  TOOL_RUN_PHASES,
  isTerminalToolPhase,
  phaseFromProgress,
  transitionToolRun,
  summarizeToolRuns,
} from '@socrates/core/toolRun';
export type { ToolRun, ToolRunSummary } from '@socrates/core/toolRun';
