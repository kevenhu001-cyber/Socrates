import type { TurnRuntime } from '@socrates/contracts';
import type { ChatMessageShape } from '../state/session.ts';
import type { MessageLike } from './saveDelta.ts';

/** A message row in the save payload (html/rawText both travel). */
export interface SessionPostMessage extends MessageLike {
  clientId: string | null;
  role: string;
  html: string | null | undefined;
  rawText: string | null;
  type: string | null;
  reasoningContent: string | null;
  reasoningDurationSec: number | null;
  summary: unknown;
  turnRuntime?: TurnRuntime | null;
  attachments: unknown[];
  toolCalls: unknown[];
}

/** Shared by normal, deferred, and unload saves through captureSessionPayload.
 * The transport must not persist a live placeholder or strip completed rich
 * content. Input comes from deeply frozen session snapshots. */
export function buildSessionPostMessages(
  messages: ReadonlyArray<ChatMessageShape>,
): SessionPostMessage[] {
  return (messages as ReadonlyArray<SessionPostMessage & { reasoning_content?: string | null }>)
    .filter((message) => message && message.type !== 'streaming')
    .map((message) => ({
      clientId: message.clientId || null,
      role: message.role,
      html: message.html,
      rawText: message.rawText || null,
      type: message.type || null,
      reasoningContent: message.reasoningContent || message.reasoning_content || null,
      reasoningDurationSec: message.reasoningDurationSec ?? null,
      summary: message.summary || null,
      turnRuntime: message.turnRuntime ?? null,
      attachments: Array.isArray(message.attachments) ? message.attachments.slice(0, 20) : [],
      toolCalls: Array.isArray(message.toolCalls) ? message.toolCalls.slice(0, 20) : [],
    }));
}
