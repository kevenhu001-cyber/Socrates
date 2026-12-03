import { shellHost } from '../../ui/shellHosts.ts';
import type { Root } from 'react-dom/client';
import { createRootSlot } from '../lib/boot/ownedRoot';
import { lazy, Suspense, useEffect, useSyncExternalStore } from 'react';
import { useSessionLoadFeedback } from '../../session/sessionLoadFeedback';

import { subscribeToChatRuntime } from '../../store/chatRuntimeStore';
import { ErrorBoundary } from '../ErrorBoundary';
import type { ChatMessage } from '../types/domain';
import { reportSwallow } from '../../util/reportSwallow.ts';
import {
  claimReactMessageList,
  isMsgListMounted,
  isSharedMessageList,
  registerSharedMessageListRestorer,
  takeOverSharedMessageList,
  transcriptHost,
} from '../../ui/transcriptHost.ts';
import { entryId } from './messageIdentity';
import { updateScrollFadeMask } from './messageScroll';
import { useProgressiveMessageMount } from './useProgressiveMessageMount';
import { getVisibleMessagesSnapshot } from './visibleMessages';
import { ConversationTimestamp } from './ConversationTimestamp';
import { getMathRenderRevision } from '../../render/mathRevision.ts';
import {
  getHistoryPagingSnapshot,
  subscribeHistoryPaging,
  type HistoryPagingSnapshot,
} from '../../session/historyPagingState.ts';
import { i18n } from '../../ui/legacyI18n.ts';

/* RN-13 — the row renderer (toolbar, attachments, edit form, tool-run models,
   assistant turn boundary) is only needed once a transcript has messages, so
   it is not part of the entry closure. Mounting the list starts the fetch
   right away, in parallel with auth and session loading, so a restored
   conversation normally finds it ready. */
let itemModule: Promise<typeof import('./MessageItem')> | null = null;

function preloadMessageItem(): Promise<typeof import('./MessageItem')> {
  itemModule ??= import('./MessageItem').catch((error: unknown) => {
    itemModule = null;
    throw error;
  });
  return itemModule;
}

const MessageItem = lazy(() =>
  preloadMessageItem().then(({ MessageItem: Item }) => ({ default: Item })),
);

function warmMessageItem(): void {
  preloadMessageItem().catch((error: unknown) => reportSwallow(error, 'MessageList.preload'));
}

const MSG_LIST_ID = 'msgList';

/* R7 phase 2 — status row above the oldest loaded message of a paginated
   transcript. It is present for the whole walk (not only while a page is in
   flight) so its height never appears or disappears above the reader:
   #msgList disables native scroll anchoring. Text only, no animated dots. */
function historyStatusText(paging: HistoryPagingSnapshot): string {
  if (paging.failed)
    return i18n(
      'chat.history.loadFailed',
      'Couldn’t load earlier messages. Scroll up to try again.',
    );
  if (paging.hasMore)
    return paging.loading ? i18n('chat.history.loadingEarlier', 'Loading earlier messages') : '';
  return i18n('chat.history.start', 'Beginning of conversation');
}

function HistoryPageStatus({ paging }: Readonly<{ paging: HistoryPagingSnapshot }>) {
  const text = historyStatusText(paging);
  return (
    <div
      className="history-page-status"
      role="status"
      aria-live="polite"
      aria-busy={paging.loading ? 'true' : undefined}
      data-history-loading={paging.loading ? 'true' : undefined}
      data-history-start={!paging.hasMore && !paging.failed ? 'true' : undefined}
    >
      {text}
    </div>
  );
}

function showsHistoryStatus(
  paging: HistoryPagingSnapshot,
  start: number,
  readOnly: boolean,
): boolean {
  return !readOnly && start === 0 && (paging.hasMore || paging.pagedBack);
}

function MessageList({ readOnly = false }: Readonly<{ readOnly?: boolean }>) {
  const switchingSession = useSessionLoadFeedback((state) => state.visible && !readOnly);
  const visibleMessages = useSyncExternalStore(
    subscribeToChatRuntime,
    getVisibleMessagesSnapshot,
    getVisibleMessagesSnapshot,
  );
  const { mounted, start } = useProgressiveMessageMount(visibleMessages);
  const paging = useSyncExternalStore(
    subscribeHistoryPaging,
    getHistoryPagingSnapshot,
    getHistoryPagingSnapshot,
  );

  useEffect(() => {
    const list = transcriptHost();
    if (!list) return undefined;
    let frame = 0;
    const update = () => {
      frame = 0;
      updateScrollFadeMask(list);
      /* The header hairline is drawn only while content passes under it (see
         parity/topbar.css), so an empty canvas is not split by a rule. */
      const scrolled = list.scrollTop > 2 ? 'true' : 'false';
      if (document.body.dataset.transcriptScrolled !== scrolled)
        document.body.dataset.transcriptScrolled = scrolled;
    };
    // Scroll and resize may arrive together; read geometry once per frame.
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    onScroll();
    list.addEventListener('scroll', onScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(onScroll);
      ro.observe(list);
    }
    /* Rows mount and markdown expands after the list's own box is fixed, so
       a ResizeObserver on the scroller cannot see the content grow. Watch the
       subtree instead and re-read overflow once per frame. */
    let content: MutationObserver | null = null;
    if (typeof MutationObserver === 'function') {
      content = new MutationObserver(onScroll);
      content.observe(list, { childList: true, subtree: true, characterData: true });
    }
    return () => {
      list.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
      ro?.disconnect();
      content?.disconnect();
    };
  }, [mounted.length]);

  const switchStatus = switchingSession ? (
    <div className="session-load-placeholder" role="status">
      <p>{i18n('chat.history.loadingSession', 'Loading conversation…')}</p>
      <span className="skeleton-shimmer" aria-hidden="true" />
      <span className="skeleton-shimmer" aria-hidden="true" />
    </div>
  ) : null;
  if (mounted.length === 0) {
    if (switchStatus) return switchStatus;
    return <div data-react-message-list-empty="1" data-react-owned="1" />;
  }

  const latestByRole = new Map<string, ChatMessage>();
  for (const entry of visibleMessages) latestByRole.set(entry.role || 'assistant', entry);

  return (
    <Suspense fallback={null}>
      {switchStatus}
      {showsHistoryStatus(paging, start, readOnly) ? <HistoryPageStatus paging={paging} /> : null}
      {start === 0 && !paging.hasMore ? <ConversationTimestamp first={visibleMessages[0]} /> : null}
      {mounted.map((entry, index) => {
        const id = entryId(entry, `idx-${index + start}`);
        const isLatest = index + start === visibleMessages.length - 1;
        return (
          <MessageItem
            key={id}
            message={entry}
            isLatest={isLatest}
            isLatestOfRole={latestByRole.get(entry.role || 'assistant') === entry}
            readOnly={readOnly}
            mathRevision={getMathRenderRevision()}
          />
        );
      })}
    </Suspense>
  );
}

const rootSlot = createRootSlot('msg-list');
const sharedRootSlot = createRootSlot('shared-msg-list');

/** Mount React rows without replacing the transcript shell or a shared view. */
export function mountMessageList(): { root: Root | null } {
  const container = shellHost(MSG_LIST_ID);
  if (!container) {
    rootSlot.destroy();
    return { root: null };
  }
  if (isMsgListMounted() || isSharedMessageList(container)) return { root: null };
  warmMessageItem();
  const handle = rootSlot.mount(
    container,
    <ErrorBoundary>
      <MessageList />
    </ErrorBoundary>,
    () => claimReactMessageList(container, releaseMessageList),
  );
  return { root: handle.root };
}

/** React owns public shared transcripts too; their rows omit live actions. */
export function mountSharedMessageList(): { root: Root | null } {
  const container = shellHost(MSG_LIST_ID);
  if (!container) {
    sharedRootSlot.destroy();
    return { root: null };
  }
  takeOverSharedMessageList(container);
  if (!isSharedMessageList(container)) return { root: null };
  warmMessageItem();
  const handle = sharedRootSlot.mount(
    container,
    <ErrorBoundary>
      <MessageList readOnly />
    </ErrorBoundary>,
  );
  return { root: handle.root };
}

registerSharedMessageListRestorer((host) => {
  if (shellHost(MSG_LIST_ID) !== host) return;
  sharedRootSlot.destroy();
  mountMessageList();
});

function releaseMessageList(): void {
  try {
    rootSlot.destroy();
  } catch (error) {
    reportSwallow(error, 'MessageList.release');
  }
}

export { MessageList };
export type { ChatMessage };
