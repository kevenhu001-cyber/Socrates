import { createContext } from 'react';

export const SessionIdContext = createContext<string | undefined>(undefined);

export const ShareConversationContext = createContext<(() => void) | undefined>(undefined);

/** Read-only transcript views (shared links, archived sessions) render live
   surfaces without their mutating affordances. */
export const TranscriptReadOnlyContext = createContext(false);

/** Keep nested menus in the browser top layer when a result is expanded. */
export const InteractiveDialogContext = createContext<HTMLDialogElement | null>(null);

/** Raw tool-call records for each rendered assistant message. Intelligent UI
 * expressions resolve `{tool:callId,path}` against this durable shape rather
 * than the display-normalized assistant-ui parts. */
export const emptyToolRecords: unknown[] = [];
export const MessageToolRecordsContext = createContext<Map<string, unknown[]>>(new Map());

/** Conversation-level handlers behind the per-message "more" menu. Each is
 *  optional so read-only/incognito surfaces can expose only what applies. */
export interface MessageActionHandlers {
  branch?: (messageId: string) => void;
  reExplain?: (messageId: string) => void;
  remove?: (messageId: string) => void;
  saveFeedback?: (messageId: string, rating: 'up' | 'down' | 'none') => Promise<void>;
}
export const MessageActionsContext = createContext<MessageActionHandlers | null>(null);
