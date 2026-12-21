import type { TurnRuntime } from '@socrates/contracts';
import { TOOL_NAMES } from '../../../services/tools/toolNames.js';
import type { StreamToolContext } from './toolContext.js';

/**
 * Plan one upstream hop from the live turn state. A synthesis/continuation
 * hop never advertises tools, and only a callable hop uses a tool round.
 * The same plan drives the native schemas, prompt and execution cap.
 */
export function planToolHop(
  context: Pick<
    StreamToolContext,
    'toolPolicy' | 'toolDefs' | 'initialToolNames' | 'connectorActivation'
  >,
  iteration: number,
  continuingAnswer: boolean,
  currentTurn?: TurnRuntime | null,
) {
  const { toolPolicy, toolDefs, initialToolNames, connectorActivation } = context;
  const offered =
    !continuingAnswer && toolPolicy.toolsAllowed(iteration)
      ? new Set(toolPolicy.enabledToolNames([...initialToolNames, ...connectorActivation.active()]))
      : new Set<string>();
  // patchUi only accepts committed surfaces in this turn. A tool name in
  // the registry, an earlier chat message or a streaming preview isn't one.
  if (iteration === 0 || !currentTurn?.uiSurfaces.some((surface) => surface.phase === 'committed')) {
    offered.delete(TOOL_NAMES.patchIntelligentUi);
  }
  const definitions = toolDefs
    .filter((tool) => offered.has(tool.function?.name || ''))
    .sort((a, b) =>
      String(a.function?.name || '').localeCompare(String(b.function?.name || ''), 'en'),
    );
  const names = definitions.map((tool) => tool.function?.name || '');
  const toolsAllowed = names.length > 0;
  if (toolsAllowed) toolPolicy.noteIteration();
  const budget = toolPolicy.snapshot();
  const roundCallLimit = toolsAllowed
    ? Math.max(0, Math.min(budget.maxCallsPerIteration, budget.maxTotalCalls - budget.callsUsed))
    : 0;
  /* The prompt budget must carry the static configured caps, not the
     shrinking per-round remainder: roundCallLimit drops as calls are spent
     and would make the system-prompt appendix differ on every hop, breaking
     upstream prompt caching. The execution cap uses roundCallLimit directly. */
  return {
    toolsAllowed,
    definitions,
    names,
    roundCallLimit,
    limits: toolsAllowed ? { ...budget } : null,
  };
}
