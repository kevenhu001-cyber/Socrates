/** Public observations and validated declarative UI only. Never provider scratch work. */
export interface TurnActivityEntry {
  id: string;
  kind: 'waiting' | 'reasoning' | 'tool' | 'synthesis' | 'reasoning_summary';
  phase: 'running' | 'done' | 'failed' | 'stopped';
  startedAt: number;
  endedAt?: number;
  /** Only public summaries may populate text. Unmarked summaries are provider supplied. */
  text?: string;
  summarySource?: 'answer' | 'activity';
  toolCallId?: string;
  toolName?: string;
}
export interface WebTurnSource {
  kind?: undefined;
  id: string;
  url: string;
  title: string;
  snippet: string;
}
/** An owned PDF excerpt the server actually supplied in this turn. */
export interface PdfPageTurnSource {
  kind: 'pdf-page';
  id: string;
  title: string;
  page: number;
  reference: string;
}
export type TurnSource = WebTurnSource | PdfPageTurnSource;
export interface TurnCitation {
  id: string;
  sourceId: string;
}
export interface TurnClaim {
  id: string;
  start: number;
  end: number;
  quote: string;
  citationIds: string[];
}
export type TurnUiEdit =
  | { op: 'patch'; nodeId: string; props: Record<string, unknown> }
  | { op: 'add'; node: TurnUiNode }
  | { op: 'remove'; nodeId: string };
export type TurnUiNode = { id: string; type: string; parent?: string; [key: string]: unknown };
export interface TurnUiSurface {
  id: string;
  toolCallId: string;
  textOffset: number;
  origin?: 'inline' | 'tool';
  phase: 'streaming' | 'committed' | 'aborted';
  nodes: TurnUiNode[];
  revision?: number;
}
export type TurnEventPayload =
  | { type: 'activity.upsert'; activity: TurnActivityEntry }
  | { type: 'source.upsert'; source: TurnSource }
  | { type: 'claim.annotate'; claim: TurnClaim; citations: TurnCitation[] }
  | { type: 'ui.edit'; surfaceId: string; baseRevision: number; operations: TurnUiEdit[] }
  | { type: 'generation'; phase: 'streaming' }
  | {
      type: 'ui.begin';
      surfaceId: string;
      toolCallId: string;
      textOffset: number;
      origin?: 'inline' | 'tool';
    }
  | { type: 'ui.add'; surfaceId: string; node: TurnUiNode }
  | { type: 'ui.patch'; surfaceId: string; nodeId: string; props: Record<string, unknown> }
  | { type: 'ui.commit'; surfaceId: string; nodes: TurnUiNode[] }
  | { type: 'ui.abort'; surfaceId: string }
  | { type: 'turn.done'; phase: 'done' | 'failed' | 'stopped'; durationMs?: number };
export type TurnEvent = { version: 1; turnId: string; seq: number; at: number } & TurnEventPayload;
export interface TurnRuntime {
  version: 1;
  turnId: string;
  seq: number;
  lifecycle: 'live' | 'done' | 'failed' | 'stopped';
  generation: 'waiting' | 'streaming' | 'done';
  activities: TurnActivityEntry[];
  uiSurfaces: TurnUiSurface[];
  durationMs?: number;
  sources?: TurnSource[];
  citations?: TurnCitation[];
  claims?: TurnClaim[];
}
