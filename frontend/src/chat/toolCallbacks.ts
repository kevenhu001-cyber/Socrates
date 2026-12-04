/* chat/toolCallbacks — workflow/agent event publishers + stream tool-callback adapter.
 * Workflow context is read from the canonical active template.
 */
import { callBridge } from '../store/index.ts';
import { publishAgentRun } from '../extensions/agentRunStore.ts';
import type { AgentRunEvent } from '../extensions/types.ts';
import type { StreamingTurnController } from './turn/state.ts';
import { reportSwallow as reportEmptyCatch } from '../util/reportSwallow.ts';
import { getActiveTemplate } from './templateSystemPrompt.ts';

function publishEvent(event: AgentRunEvent, extra?: Partial<AgentRunEvent> | null): void {
  const merged: AgentRunEvent = extra ? Object.assign({}, event, extra) : event;
  // empty-catch: intentional — a progress-reporting failure must never break
  // the stream it reports on.
  try {
    publishAgentRun(merged);
  } catch (error) {
    reportEmptyCatch(error, 'empty catch: chat/toolCallbacks.ts', 'expected');
    /* progress is best-effort */
  }
}

/* the chat pipeline publishes workflow-stage events
   for template extensions that carry a runId (research/explore). */
export function publishActiveWorkflowEvent(
  stage: AgentRunEvent['stage'],
  status: AgentRunEvent['status'],
  extra?: Partial<AgentRunEvent> | null,
): void {
  const tmpl = getActiveTemplate();
  if (!tmpl || !tmpl.runId || !tmpl.workflow) return;
  /* Template-authored workflow strings feed this event; the bridge union
     covers the known workflows and unknown ones stay a runtime value. */
  publishEvent(
    {
      runId: tmpl.runId,
      workflow: tmpl.workflow as AgentRunEvent['workflow'],
      stage,
      status,
    },
    extra,
  );
}

export function publishActiveWorkflowFinish(ok: boolean): void {
  publishActiveWorkflowEvent(ok ? 'completed' : 'failed', ok ? 'succeeded' : 'failed', {
    message: ok ? 'Done' : callBridge.getSnapshot().lastCallError || 'No response',
  });
}

/** Fields the tool-callback adapter reads off stream frames. */
export interface ToolCallFrame {
  id?: string;
  name?: string;
}
export interface ToolResultFrame {
  id?: string;
  ok?: boolean;
  status?: string;
  error?: string;
}
export interface ToolProgressFrame {
  phase?: string;
  event?: string;
}
export type TurnSummaryFrame = string | { summary?: unknown; phase?: string } | null | undefined;

export function toolCallbacksForStream(ctl: StreamingTurnController) {
  return {
    onToolUse(calls: unknown): void {
      if (!Array.isArray(calls)) return;
      const list = calls as ToolCallFrame[];
      for (let i = 0; i < list.length; i++) {
        const call = list[i];
        ctl.recordToolUse(call);
        if (call && call.name === 'web_search') {
          publishActiveWorkflowEvent('searching', 'running', {
            message: 'Searching sources…',
            toolCallIds: call.id ? [call.id] : [],
          });
        }
      }
    },
    onToolResult(result: ToolResultFrame | null | undefined): void {
      ctl.recordToolResult(result);
      const tmpl = getActiveTemplate();
      if (result && result.id && tmpl && tmpl.runId) {
        publishActiveWorkflowEvent('reading', 'running', {
          message: 'Reading results…',
          toolCallIds: [result.id],
        });
      }
    },
    onToolProgress(progress: ToolProgressFrame | null | undefined): void {
      if (ctl.recordToolProgress) ctl.recordToolProgress(progress);
    },
    onExecutionStart(event: unknown): void {
      if (ctl.recordExecutionStart) ctl.recordExecutionStart(event);
    },
    onToolCallDelta(delta: unknown): void {
      if (delta && ctl.recordToolCallDelta) ctl.recordToolCallDelta(delta);
    },
    /* Public progress and completed execution facts come from the server. */
    onTurnSnapshot(snapshot: unknown): void {
      if (ctl.recordTurnSnapshot) ctl.recordTurnSnapshot(snapshot);
    },
    onTurnEvent(event: unknown): void {
      if (ctl.recordTurnEvent) ctl.recordTurnEvent(event);
    },
    onTurnActivity(activity: unknown): void {
      if (ctl.recordTurnActivity) ctl.recordTurnActivity(activity);
    },
    onTurnSummary(payload: TurnSummaryFrame): void {
      const text = typeof payload === 'string' ? payload : payload && payload.summary;
      if (!text || typeof ctl.recordTurnSummary !== 'function') return;
      const phase = payload && typeof payload !== 'string' ? payload.phase : undefined;
      ctl.recordTurnSummary(String(text), phase);
    },
  };
}
