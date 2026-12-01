/** Transcript ownership belongs to the concrete React host. Live message
 * state reaches it through the runtime snapshot, including streaming turns.
 *
 * This module is the only owner of the transcript host's lifecycle: claim,
 * release, read-only takeover, restore, and reset. Readers ask it for the host
 * instead of re-querying `#msgList`, so "who owns the transcript" has one
 * answer instead of a DOM lookup per module. */
import { disposeVisualizations } from '../render/vizStubs.ts';
import { reportSwallow } from '../util/reportSwallow.ts';

let current: { host: HTMLElement; release: () => void } | null = null;
const sharedHosts = new WeakSet<HTMLElement>();
/* The read-only host, tracked separately because a WeakSet cannot be
   enumerated. Readers need it too: KaTeX repaint and code-copy wiring run on
   the shared transcript as well as the live one. */
let sharedHost: HTMLElement | null = null;
let restoreSharedRoot: ((host: HTMLElement) => void) | null = null;
let cleanupSharedView: (() => void) | null = null;

export function registerSharedMessageListRestorer(restore: (host: HTMLElement) => void): void {
  restoreSharedRoot = restore;
}

export function registerSharedViewCleanup(cleanup: () => void): void {
  cleanupSharedView = cleanup;
}

/** True while the live React list owns a host that is still in the document. */
export function isMsgListMounted(): boolean {
  return !!current && current.host.isConnected && !sharedHosts.has(current.host);
}

/** The shell's transcript node before any renderer claims it.
 *
 * Boot registers the node it already resolved so scroll setup can run before
 * React mounts, without every caller re-querying `#msgList`. `transcriptHost()`
 * wins once a renderer owns the node. */
let shellHost: HTMLElement | null = null;

export function registerTranscriptShell(host: HTMLElement | null): void {
  shellHost = host;
}

export function transcriptShell(): HTMLElement | null {
  const owned = transcriptHost();
  if (owned) return owned;
  return shellHost?.isConnected ? shellHost : null;
}

/** The transcript host, whoever owns it, or null when nothing has claimed it.
 *
 * Callers must handle null: before the live list mounts (a send that starts on
 * the landing page), the shell node exists but no renderer owns it, so there is
 * no transcript to read or measure yet. */
export function transcriptHost(): HTMLElement | null {
  if (current && current.host.isConnected) return current.host;
  if (sharedHost && sharedHost.isConnected) return sharedHost;
  return null;
}

/** The disposer is scoped to this claim, so old cleanup cannot clear a new one. */
export function claimReactMessageList(host: HTMLElement, release: () => void): () => void {
  if (sharedHosts.has(host))
    throw new Error('A read-only shared transcript cannot be claimed by the live renderer.');
  const claim = { host, release };
  current = claim;
  return () => {
    if (current === claim) current = null;
  };
}

export function isSharedMessageList(host: HTMLElement): boolean {
  return sharedHosts.has(host);
}

/** Release React before a share renderer replaces the host's children. */
export function takeOverSharedMessageList(host: HTMLElement): void {
  sharedHosts.add(host);
  sharedHost = host;
  if (current?.host === host) current.release();
}

/** Return a public share transcript to live ownership before a session switch. */
export function restoreLiveMessageList(host: HTMLElement): void {
  if (!sharedHosts.has(host)) return;
  sharedHosts.delete(host);
  if (sharedHost === host) sharedHost = null;
  cleanupSharedView?.();
  restoreSharedRoot?.(host);
}

/**
 * Prepare the transcript host for a different session.
 *
 * React owns every row, so there are no legacy children to remove: returning to
 * live ownership and disposing the visualization resources is the whole reset.
 * React replaces the rows when the caller dispatches the new message list.
 */
export function resetTranscriptHost(): void {
  const host = transcriptHost();
  if (!host) return;
  restoreLiveMessageList(host);
  try {
    disposeVisualizations(host);
  } catch (error) {
    reportSwallow(error, 'ui/transcriptHost.resetTranscriptHost', 'expected');
  }
}
