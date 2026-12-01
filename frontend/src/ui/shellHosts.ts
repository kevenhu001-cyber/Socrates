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

const hosts = new WeakMap<Document, Map<string, HTMLElement>>();

function currentDocument(doc?: Document | null): Document | null {
  if (doc) return doc;
  return typeof document !== 'undefined' ? document : null;
}

/** The element with `id` under `doc`, or null before the shell renders it. */
export function shellHost(id: string, doc?: Document | null): HTMLElement | null {
  const target = currentDocument(doc);
  if (!target) return null;
  let byId = hosts.get(target);
  if (!byId) {
    byId = new Map();
    hosts.set(target, byId);
  }
  const cached = byId.get(id);
  if (cached?.isConnected) return cached;
  const element = target.getElementById(id);
  if (element) byId.set(id, element);
  else byId.delete(id);
  return element;
}

export function appShellHost(doc?: Document | null): HTMLElement | null {
  return shellHost('appShell', doc);
}

export function sidebarHost(doc?: Document | null): HTMLElement | null {
  return shellHost('sidebar', doc);
}
