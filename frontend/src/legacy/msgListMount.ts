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

/** The host the live renderer claimed, or null when React does not own it. */
export function transcriptHost(): HTMLElement | null {
  return current && current.host.isConnected ? current.host : null;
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
  if (current?.host === host) current.release();
}

/** Return a public share transcript to live ownership before a session switch. */
export function restoreLiveMessageList(host: HTMLElement): void {
  if (!sharedHosts.has(host)) return;
  sharedHosts.delete(host);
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
  const host = transcriptHost() ?? document.getElementById('msgList');
  if (!host) return;
  restoreLiveMessageList(host);
  try {
    disposeVisualizations(host);
  } catch (error) {
    reportSwallow(error, 'legacy/msgListMount.resetTranscriptHost', 'expected');
  }
}
