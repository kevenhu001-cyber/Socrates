import { shellHost } from '../../ui/shellHosts.ts';
import { mountOwnedRoot } from '../lib/boot/ownedRoot';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, CompositionEvent, KeyboardEvent } from 'react';
import type { Root } from 'react-dom/client';

import {
  installFindInSessionBridge,
  subscribeToFindInSession,
  getFindInSessionSnapshot,
} from './find.bridge';
import { closeFindInSession, findNext, findPrev, onFindInput } from './findInSession.actions';
import { FIND_BAR_ID } from './findInSession.constants';
import { FindInSessionControls } from './FindInSessionControls';
import { i18n } from '../../ui/legacyI18n.ts';
import { useLocaleRefresh } from '../rn/WebUiTheme';
import { useSessionStore } from '../../store/index.ts';
import type { FindInSessionSnapshot } from './types';

export function FindInSession() {
  useLocaleRefresh();
  const sessionId = useSessionStore((state) => state.currentSessionId);
  const previousSessionId = useRef(sessionId);
  const [snapshot, setSnapshot] = useState<FindInSessionSnapshot>(getFindInSessionSnapshot);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLElement | null>(null);
  // Keep the draft, including uncommitted IME text, separate from the query.
  const [inputValue, setInputValue] = useState(snapshot.query);

  useEffect(() => {
    if (!snapshot.isOpen) setInputValue('');
  }, [snapshot.isOpen]);

  useEffect(() => {
    containerRef.current = shellHost(FIND_BAR_ID);
  }, []);

  useEffect(() => {
    const unsub = subscribeToFindInSession(() => {
      setSnapshot(getFindInSessionSnapshot());
    });
    return unsub;
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.classList.toggle('hidden', !snapshot.isOpen);
  }, [snapshot.isOpen]);

  useEffect(() => {
    if (previousSessionId.current === sessionId) return;
    previousSessionId.current = sessionId;
    if (getFindInSessionSnapshot().isOpen) closeFindInSession(false);
  }, [sessionId]);

  /* The bar lives at body level, so it no longer disappears with the chat
     view. Dismiss it whenever the chat view is hidden (new chat, library,
     plugins, …) so it never floats over another page. */
  useEffect(() => {
    if (!snapshot.isOpen) return undefined;
    const chatView = shellHost('chatView');
    if (!chatView) return undefined;
    const sync = () => {
      if (chatView.classList.contains('hidden')) closeFindInSession(false);
    };
    const observer = new MutationObserver(sync);
    observer.observe(chatView, { attributes: true, attributeFilter: ['class'] });
    sync();
    return () => observer.disconnect();
  }, [snapshot.isOpen]);

  useEffect(() => {
    if (snapshot.isOpen) {
      const id = window.setTimeout(() => {
        const input = inputRef.current;
        if (input && input.ownerDocument.activeElement !== input) {
          input.focus({ preventScroll: true });
          input.select();
        }
      }, 0);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [snapshot.isOpen]);

  const handleInput = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setInputValue(value);
    if (!(e.nativeEvent as InputEvent).isComposing) onFindInput(value);
  }, []);

  const handleCompositionEnd = useCallback((e: CompositionEvent<HTMLInputElement>) => {
    onFindInput(e.currentTarget.value);
  }, []);

  const handleKeyDown = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeFindInSession();
    } else if (e.key === 'Enter' && e.target === inputRef.current) {
      e.preventDefault();
      if (e.shiftKey) findPrev();
      else findNext();
    }
  }, []);

  const handlePrev = useCallback(() => {
    findPrev();
  }, []);

  const handleNext = useCallback(() => {
    findNext();
  }, []);

  const handleClose = useCallback(() => {
    closeFindInSession();
  }, []);

  const countLabel = snapshot.matchCount
    ? `${snapshot.activeIndex + 1}/${snapshot.matchCount}`
    : '';
  const status =
    snapshot.historyStatus === 'loading'
      ? i18n('find.loadingHistory', 'Checking earlier messages…')
      : snapshot.historyStatus === 'partial'
        ? i18n('find.partialHistory', 'Earlier messages unavailable')
        : snapshot.query && !snapshot.matchCount
          ? i18n('find.noMatches', 'No matches')
          : '';

  return (
    <FindInSessionControls
      inputRef={inputRef}
      value={inputValue}
      countLabel={countLabel}
      status={status}
      hasMatches={snapshot.matchCount > 0}
      onChange={handleInput}
      onCompositionEnd={handleCompositionEnd}
      onKeyDown={handleKeyDown}
      onPrevious={handlePrev}
      onNext={handleNext}
      onClose={handleClose}
    />
  );
}

export {
  openFindInSession,
  closeFindInSession,
  onFindInput,
  onFindKey,
  findNext,
  findPrev,
  isFindOpen,
} from './findInSession.actions';

export interface FindInSessionReactRootHandle {
  root: Root;
  destroy: () => void;
}

/**
 * Mounts the React find-in-session bar into the existing `#findBar` element.
 * Idempotent — a second call returns the existing handle.
 */
export function hydrateFindInSession(): FindInSessionReactRootHandle | null {
  const bar = shellHost(FIND_BAR_ID);
  if (!bar) return null;
  // Keep the fixed search bar outside the main content stacking context.
  if (bar.parentElement !== document.body) document.body.appendChild(bar);
  return mountOwnedRoot(bar, 'find-in-session', <FindInSession />, installFindInSessionBridge);
}
