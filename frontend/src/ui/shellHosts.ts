/** One owner for the static shell's DOM hosts.
 *
 * The shell (app shell, sidebar, main views, modal overlays) is authoritative
 * markup in `index.html`; React claims parts of it rather than creating it.
 * Readers used to re-query those nodes by id from every module, which is how
 * `getElementById` spread across the tree. They now ask this module instead:
 * one lookup site, one place to reason about lifetime.
 *
 * The cache is keyed by Document so unit tests that drive a JSDOM document do
 * not read nodes from the global document. A cached node is only reused while
 * it is still connected; a replaced shell is re-resolved.
 */

/** The Document surface host resolution needs; `auth/shell.ts` passes a
 * DOM-like test root through here instead of resolving ids itself. */
type HostDocument = Pick<Document, 'getElementById'>;

const hosts = new WeakMap<HostDocument, Map<string, HTMLElement>>();

function currentDocument(doc?: HostDocument | null): HostDocument | null {
  if (doc) return doc;
  return typeof document !== 'undefined' ? document : null;
}

/** The element with `id` under `doc`, or null before the shell renders it. */
export function shellHost(id: string, doc?: HostDocument | null): HTMLElement | null {
  const target = currentDocument(doc);
  if (!target) return null;
  let byId = hosts.get(target);
  if (!byId) {
    byId = new Map();
    hosts.set(target, byId);
  }
  const cached = byId.get(id);
  if (cached?.isConnected) return cached;
  // dom-lookup: host-owner — the single resolver all shell readers share
  const element = target.getElementById(id);
  if (element) byId.set(id, element);
  else byId.delete(id);
  return element;
}

export function appShellHost(doc?: HostDocument | null): HTMLElement | null {
  return shellHost('appShell', doc);
}

export function sidebarHost(doc?: HostDocument | null): HTMLElement | null {
  return shellHost('sidebar', doc);
}
