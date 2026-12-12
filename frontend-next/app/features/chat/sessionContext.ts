import { createContext } from 'react';

export const SessionIdContext = createContext<string | undefined>(undefined);

export const ShareConversationContext = createContext<(() => void) | undefined>(undefined);

/** Read-only transcript views (shared links, archived sessions) render live
   surfaces without their mutating affordances. */
export const TranscriptReadOnlyContext = createContext(false);

/** Raw tool-call records for each rendered assistant message. Intelligent UI
 * expressions resolve `{tool:callId,path}` against this durable shape rather
 * than the display-normalized assistant-ui parts. */
export const MessageToolRecordsContext = createContext<Map<string, unknown[]>>(new Map());
