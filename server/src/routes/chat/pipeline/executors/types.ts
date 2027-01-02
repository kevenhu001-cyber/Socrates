/**
 * Tool executor contract (LobeHub-alignment: self-registering tools).
 *
 * Each callable tool owns an executor module under `executors/`; the
 * pipeline dispatcher (`toolRunner.ts`) resolves the canonical tool
 * name against the registry here and never branches on tool names itself.
 * Adding a tool means adding one module + one registry entry.
 */

import type { Request } from 'express';
import type { ToolTurnPolicy } from '../../../../services/tools/toolTurnPolicy.js';
import type { JsonSchemaNode } from '../../../../services/tools/toolCallSafety.js';
import type { SseEmitter } from '../sseEmitter.js';
import type { ToolCall, ToolResult } from '../types.js';
import type {
  connectorConnections,
  projectConnectorConnections,
} from '../../../../db/schema/index.js';
import type {
  ConnectorActivation,
  ConnectorCatalog,
} from '../../../../services/integrations/connectorCatalog.js';

type PersonalConnectorSnapshot = typeof connectorConnections.$inferSelect;
type ProjectConnectorSnapshot = typeof projectConnectorConnections.$inferSelect;

export interface ToolExecutorContext {
  toolResultArchive?: import('../../../../services/tools/toolResultBudget.js').ToolResultArchive;
  publicRuntime?: Pick<
    ReturnType<typeof import('../../../../services/turnEvents.js').createTurnEventController>,
    'registerSources' | 'registerReadPdfSource' | 'patchUi'
  > & {
    citeSources: (args: Record<string, unknown>) => {
      ok: boolean;
      error?: string;
      output?: string;
    };
  };
  req: Request & { userId?: string; user?: { tier?: string } | null };
  turnId?: string | null;
  sessionIdFromQuery: string | null;
  projectIdFromBody: string | null;
  mode: string;
  emitter: SseEmitter;
  abortSignal: AbortSignal;
  toolPolicy: ToolTurnPolicy;
  schemaForTool: (name: string) => JsonSchemaNode | null;
  connectorConnectionsByProvider: Record<string, PersonalConnectorSnapshot>;
  projectConnectorConnectionsByProvider: Record<string, ProjectConnectorSnapshot>;
  /** Connected connector tools, used by search_connectors/get_connector_spec. */
  connectorCatalog: ConnectorCatalog;
  /** Per-turn set of connector tools whose spec the model has read. */
  connectorActivation: ConnectorActivation;
}

/** Per-iteration info executors may need (e.g. the available tool list in feedback). */
export interface ToolIterationInfo {
  activeToolNames: string[];
}

export interface ToolExecutionResult {
  result: ToolResult;
  /** Set when the executor already recorded its outcome on the turn
   * policy (it needed the post-failure retry count itself); the
   * dispatcher then skips the generic accounting. */
  outcomeRecorded?: boolean;
}

export type ToolExecutor = (
  args: Record<string, unknown>,
  call: ToolCall,
  ctx: ToolExecutorContext,
  iteration: ToolIterationInfo,
) => Promise<ToolExecutionResult>;
