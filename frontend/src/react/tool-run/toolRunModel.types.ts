import type { ToolCallLike } from '../../chat/toolPresentation/toolPresentationModel';

export type ToolRunState = 'running' | 'done' | 'error' | 'stopped' | 'awaiting';

export interface SourceItem {
  title: string;
  url: string;
  host: string;
  date?: string;
  source?: string;
  snippet?: string;
}

export type TurnSegment =
  | { kind: 'text'; start: number; end: number; text: string }
  | { kind: 'think'; start: number; end: number; text: string }
  | { kind: 'tool'; call: ToolCallRecord }
  | {
      kind: 'group';
      category: string;
      /** Original call order, retained while parallel calls settle out of order. */
      calls?: ToolCallRecord[];
      /** Settled calls, used for state and result summaries. */
      members: ToolCallRecord[];
      /** Calls whose execution is still in progress. */
      running: ToolCallRecord[];
      state: ToolRunState;
    };

/** The kind of text a tool produced. */
export type ToolTextStream = 'stdout' | 'stderr' | 'result';

export interface BaseToolOutput {
  /**
   * Stable identity: `${toolCallId}:${kind}:${discriminator}` — never a DOM id
   * or a random value, so live, history and share address the same output.
   */
  id: string;
  toolCallId: string;
}

export interface VisualizationOutput extends BaseToolOutput {
  kind: 'visualization';
  spec: Record<string, unknown>;
}

export interface ArtifactOutput extends BaseToolOutput {
  kind: 'artifact';
  fileId: string;
  mimeType: string | null;
  name: string | null;
}

export interface TextOutput extends BaseToolOutput {
  kind: 'text';
  stream: ToolTextStream;
  text: string;
}

/**
 * What a tool produced, in one protocol. The UI reads this instead of
 * guessing from `visualization` / `artifacts` / `output` fields: the runtime
 * owns normalization, the renderer only dispatches on `kind`.
 */
export type ToolOutput = VisualizationOutput | ArtifactOutput | TextOutput;

/** The persisted + live shape of a message.toolCalls[] entry. */
export interface ToolCallRecord extends ToolCallLike {
  uiSurface?: import('@socrates/contracts').TurnUiSurface;
  id: string;
  name: string;
  textOffset?: number;
  results?: unknown[];
  artifacts?: ReadonlyArray<{ id: string; name?: string; mimeType?: string }>;
  stderr?: string;
  error?: string | null;
  userMessage?: string;
  detail?: unknown;
  errorCode?: string | null;
  retryable?: boolean;
  visualizations?: unknown[];
  /**
   * Normalized outputs, when the writer emits the protocol. Absent on every
   * message saved before it existed; `toolOutputsOf` synthesizes the same
   * list from the legacy fields in that case.
   */
  outputs?: ToolOutput[];
  _run?: { phase?: string; durationMs?: number; startedAt?: number; endedAt?: number };
  _cancelled?: boolean;
  _liveOutput?: string;
}

export interface ThinkRange {
  start: number;
  end: number;
  text: string;
}
