import type { TurnRuntime } from '@socrates/contracts';
import { TOOL_NAMES } from '../../../services/tools/toolNames.js';
import type { StreamToolContext } from './toolContext.js';

/**
 * Plan one upstream hop from the live turn state. The names returned here
 * are the EXECUTABLE set for this hop: a synthesis/continuation hop offers
 * nothing, and patch_intelligent_ui joins only once a surface is committed,
 * because it rejects any surface that is not committed in this turn. The
 * wire `tools` array is NOT built from this list — it is frozen at the
 * first tools-on hop in toolLoop so the upstream cacheable prefix stays
 * byte-identical across hops; availability is enforced here at execution.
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
  return {
    toolsAllowed,
    definitions,
    names,
    limits: toolsAllowed ? { ...toolPolicy.snapshot() } : null,
  };
}
