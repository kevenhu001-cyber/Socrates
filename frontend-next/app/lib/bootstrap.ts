/** Cold-boot prefetch bag. `root.tsx` plants a tiny inline script in the
 *  document head that starts the same GET requests the workspace would
 *  otherwise only fire after the JS bundles load and the auth waterfall
 *  resolves. Each entry is consumed at most once by the matching queryFn;
 *  entries nobody consumes are garbage-collected with the page. */

type Prefetch = Promise<Response | undefined>;
type Bootstrap = Partial<Record<'config' | 'sessions' | 'apiKeys', Prefetch>> & {
  me?: { controller: AbortController; response: Prefetch };
};

declare global {
  interface Window {
    __socratesBootstrap?: Bootstrap;
    __socratesBootstrapChat?: { id: string; response: Prefetch };
  }
}

/** Take the in-flight bootstrap response for `key` — at most once per page
 *  load. The promise never rejects: a network failure resolves `undefined`,
 *  and the caller falls back to a normal request. */
export function consumeBootstrap<K extends keyof Bootstrap>(key: K): Bootstrap[K] | undefined {
  if (typeof window === 'undefined') return undefined;
  const bag = window.__socratesBootstrap;
  if (!bag) return undefined;
  const pending = bag[key];
  if (!pending) return undefined;
  delete bag[key];
  return pending;
}

/** Same one-shot consumption for the conversation detail a `/chat/:id` cold
 *  load prefetches. The id must match — a prefetch for another conversation
 *  stays untouched and expires with the page. */
export function consumeBootstrapChat(chatId: string): Promise<Response | undefined> | undefined {
  if (typeof window === 'undefined') return undefined;
  const bag = window.__socratesBootstrapChat;
  if (!bag || bag.id !== chatId) return undefined;
  delete window.__socratesBootstrapChat;
  return bag.response;
}
