import { installFindInSessionBridge, getFindInSessionSnapshot } from './find.bridge';
import { runHighlightQuery, navigateNext, navigatePrev, closeHighlights } from './findHighlight';
import { FIND_BAR_ID, FIND_INPUT_ID } from './findInSession.constants';
import {
  getHistoryPagingSnapshot,
  requestAllOlderHistory,
} from '../../session/historyPagingState.ts';
import { reportSwallow } from '../../util/reportSwallow.ts';
import type { FindInSessionSnapshot } from './types';

let returnFocus: HTMLElement | null = null;

function publishFind(state: FindInSessionSnapshot): void {
  installFindInSessionBridge().publish(state);
}

export function openFindInSession(): void {
  if (!isFindOpen()) {
    const focused = document.activeElement;
    returnFocus =
      focused instanceof HTMLElement && focused !== document.body
        ? focused
        : document.getElementById('findBtn');
    publishFind({ isOpen: true, query: '', matchCount: 0, activeIndex: -1 });
  }
  /* Reveal and focus synchronously, inside the click gesture: mobile
     browsers only raise the soft keyboard for a focus() that happens
     during the user activation, not in a later effect tick. */
  document.getElementById(FIND_BAR_ID)?.classList.remove('hidden');
  const input = document.getElementById(FIND_INPUT_ID) as HTMLInputElement | null;
  input?.focus({ preventScroll: true });
  input?.select();
}

export function closeFindInSession(restoreFocus = true): void {
  const bar = document.getElementById(FIND_BAR_ID);
  const shouldRestore = restoreFocus && bar?.contains(document.activeElement);
  closeHighlights();
  bar?.classList.add('hidden');
  publishFind({ isOpen: false, query: '', matchCount: 0, activeIndex: -1 });
  if (shouldRestore && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
}

export function isFindOpen(): boolean {
  return getFindInSessionSnapshot().isOpen;
}

export function onFindInput(value: string): void {
  const query = (value || '').trim();
  if (query === getFindInSessionSnapshot().query) return;
  const result = runHighlightQuery(query);
  const loading = Boolean(query && getHistoryPagingSnapshot().hasMore);
  publishFind({ isOpen: true, query, ...result, historyStatus: loading ? 'loading' : undefined });
  if (loading) searchOlderHistory();
}

/* R7 phase 2 — a paginated transcript holds only the pages read so far.
   Search answers from them at once, then reads the remaining older pages and
   re-runs the current query over the whole conversation. */
let olderHistorySearch: { sessionId: string | null; promise: Promise<number> } | null = null;

function searchOlderHistory(): void {
  const { sessionId } = getHistoryPagingSnapshot();
  if (olderHistorySearch?.sessionId === sessionId) return;
  const search = { sessionId, promise: requestAllOlderHistory() };
  olderHistorySearch = search;
  void search.promise.then(
    (added) => settleOlderHistory(search, added),
    (error: unknown) => {
      reportSwallow(error, 'find-in-session.searchOlderHistory', 'expected');
      settleOlderHistory(search, 0);
    },
  );
}

function settleOlderHistory(search: NonNullable<typeof olderHistorySearch>, added: number): void {
  if (olderHistorySearch !== search) return;
  olderHistorySearch = null;
  const paging = getHistoryPagingSnapshot();
  const state = getFindInSessionSnapshot();
  if (paging.sessionId !== search.sessionId || !state.isOpen || !state.query) return;
  const result = added > 0 ? runHighlightQuery(state.query, true) : state;
  publishFind({ ...state, ...result, historyStatus: paging.hasMore ? 'partial' : undefined });
}

function publishNavigation(previous: boolean): void {
  const result = previous ? navigatePrev() : navigateNext();
  publishFind({ ...getFindInSessionSnapshot(), ...result });
}

export function onFindKey(event: KeyboardEvent): void {
  if (event.isComposing) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeFindInSession();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    publishNavigation(event.shiftKey);
  }
}

export function findNext(): void {
  publishNavigation(false);
}

export function findPrev(): void {
  publishNavigation(true);
}
