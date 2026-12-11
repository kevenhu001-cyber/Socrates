import { createContext } from 'react';

export const SessionIdContext = createContext<string | undefined>(undefined);

/** Read-only transcript views (shared links, archived sessions) render live
   surfaces without their mutating affordances. */
export const TranscriptReadOnlyContext = createContext(false);
