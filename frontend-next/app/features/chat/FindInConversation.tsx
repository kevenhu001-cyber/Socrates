import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CompositionEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { IconButton } from '../../ui/IconButton';
import { ChevronDownIcon, SearchIcon, XmarkIcon } from '../../ui/icons';
import { useLanguage } from '../../lib/language';
import { shouldReduceMotion } from '../../lib/motionPreference';
import type { StoredMessage } from './messages';
import styles from './chat.module.css';

const HIGHLIGHT_NAME = 'socrates-next-find';
const ACTIVE_HIGHLIGHT_NAME = 'socrates-next-find-active';

type FindMatch = { range: Range; key: string; message: HTMLElement };

function clearHighlights() {
  if (typeof CSS !== 'undefined' && CSS.highlights) {
    CSS.highlights.delete(HIGHLIGHT_NAME);
    CSS.highlights.delete(ACTIVE_HIGHLIGHT_NAME);
  }
  /* Fallback marks (non-Chromium): unwrap every mark this feature created. */
  if (typeof document !== 'undefined') {
    document.querySelectorAll('mark[data-find-mark]').forEach((mark) => {
      mark.replaceWith(...mark.childNodes);
    });
  }
}

function matchesFor(root: HTMLElement, query: string): FindMatch[] {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  const matcher = new RegExp(escaped, 'giu');
  const matches: FindMatch[] = [];
  const ordinals = new Map<string, number>();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const text = node.nodeValue;
      const parent = node.parentElement;
      if (!text?.trim() || !parent?.closest('[data-message-id]')) return NodeFilter.FILTER_REJECT;
      if (
        parent.closest(
          'script,style,textarea,input,select,button,[data-find-control],[aria-hidden="true"]',
        )
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let node: Node | null;
  while ((node = walker.nextNode())) {
    const message = node.parentElement?.closest<HTMLElement>('[data-message-id]');
    if (!message) continue;
    const messageId = message.dataset.messageId!;
    const text = node.nodeValue ?? '';
    matcher.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = matcher.exec(text))) {
      const range = document.createRange();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const ordinal = ordinals.get(messageId) ?? 0;
      ordinals.set(messageId, ordinal + 1);
      matches.push({ range, key: `${messageId}:${ordinal}`, message });
      if (!match[0].length) matcher.lastIndex += 1;
    }
  }
  return matches;
}

function setActiveHighlight(root: HTMLElement | null, match: FindMatch | undefined, index: number) {
  if (typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined') {
    if (match) CSS.highlights.set(ACTIVE_HIGHLIGHT_NAME, new Highlight(match.range));
    else CSS.highlights.delete(ACTIVE_HIGHLIGHT_NAME);
    return;
  }
  root?.querySelector('mark[data-find-active]')?.removeAttribute('data-find-active');
  root?.querySelector(`mark[data-find-mark="${index}"]`)?.setAttribute('data-find-active', '1');
}

function installHighlights(matches: FindMatch[], activeIndex: number) {
  if (!matches.length) return;
  if (typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined') {
    CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(...matches.map(({ range }) => range)));
    setActiveHighlight(null, matches[activeIndex], activeIndex);
    return;
  }
  /* Firefox/Safari have no CSS Highlight API: wrap each single-text-node
     range in a <mark> instead. Ranges come from matchesFor, which only
     builds intra-node ranges, so surroundContents cannot fail on splits;
     the try/catch covers a row virtualized away mid-install. Walk back to
     front so an earlier wrap never splits a later range's text node. */
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const { range } = matches[index]!;
    const mark = document.createElement('mark');
    mark.dataset.findMark = String(index);
    if (index === activeIndex) mark.dataset.findActive = '1';
    try {
      range.surroundContents(mark);
    } catch {
      // empty-catch: intentional — the row changed under us; the next pass rebuilds the ranges.
    }
  }
}

function reveal(match: FindMatch | undefined) {
  if (!match) return;
  const viewport = match.message.closest('[data-chat-viewport]');
  const rect = match.range.getClientRects()[0];
  if (!viewport || !rect) {
    match.message.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    return;
  }

  // Keep nearby results stationary. A single answer can span many screens,
  // so use the matched line and the space between the sticky controls.
  const bounds = viewport.getBoundingClientRect();
  const bar = viewport.querySelector('[data-find-control]');
  const footer = viewport.querySelector('[data-chat-footer]');
  const top = (bar?.getBoundingClientRect().bottom ?? bounds.top) + 12;
  const bottom = (footer?.getBoundingClientRect().top ?? bounds.bottom) - 12;
  if (rect.top >= top && rect.bottom <= bottom) return;
  viewport.scrollBy({
    top: (rect.top + rect.bottom - top - bottom) / 2,
    behavior: shouldReduceMotion() ? 'instant' : 'smooth',
  });
}

function findMutationTargetInControl(mutation: MutationRecord) {
  const target = mutation.target;
  const element = target instanceof Element ? target : target.parentElement;
  return Boolean(element?.closest('[data-find-control]'));
}

function mutationListHasFindMarkup(mutations: MutationRecord[]) {
  return mutations.some((mutation) =>
    [...mutation.addedNodes, ...mutation.removedNodes].some(
      (node) => node instanceof HTMLElement && node.matches('mark[data-find-mark]'),
    ),
  );
}

function transcriptMutations(mutations: MutationRecord[]) {
  /* The mark fallback rewrites text nodes while installing highlights. Those
     mutations are a consequence of the scan itself; without this filter a
     Firefox/Safari scan would keep scheduling itself forever. */
  const installingFallbackMarks = mutationListHasFindMarkup(mutations);
  return mutations.some((mutation) => {
    if (findMutationTargetInControl(mutation)) return false;
    if (mutation.type === 'characterData') return true;
    return !installingFallbackMarks;
  });
}

export function FindInConversation({
  open,
  query,
  onQueryChange,
  onClose,
  rootRef,
  messages,
  hasEarlier,
  loadAllEarlier,
}: Readonly<{
  open: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  onClose: () => void;
  rootRef: RefObject<HTMLDivElement | null>;
  messages: StoredMessage[];
  hasEarlier: boolean;
  loadAllEarlier: () => Promise<void>;
}>) {
  const t = useLanguage();
  const inputRef = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const loadPromise = useRef<Promise<void> | null>(null);
  const historyAttempted = useRef(false);
  const requestRevision = useRef(0);
  const matches = useRef<FindMatch[]>([]);
  const selected = useRef(0);
  const scannedQuery = useRef('');
  const pendingScan = useRef<number | null>(null);
  const [draft, setDraft] = useState(query);
  const [activeIndex, setActiveIndex] = useState(0);
  const [matchCount, setMatchCount] = useState<number | null>(null);
  const [historyStatus, setHistoryStatus] = useState<'idle' | 'loading' | 'partial' | 'ready'>(
    'idle',
  );
  const [transcriptRevision, setTranscriptRevision] = useState(0);

  useEffect(() => {
    setDraft(query);
  }, [query]);

  /* assistant-ui can paint a streamed delta after the stored-message state
     that carried it. Watching the transcript DOM catches that trailing paint;
     scanning only on the React prop could otherwise leave the count stale. */
  useEffect(() => {
    const root = rootRef.current;
    if (!open || !query.trim() || !root) return;
    const observer = new MutationObserver((mutations) => {
      if (transcriptMutations(mutations)) setTranscriptRevision((revision) => revision + 1);
    });
    observer.observe(root, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [open, query, rootRef]);

  useEffect(() => {
    if (!open) {
      requestRevision.current += 1;
      historyAttempted.current = false;
      setHistoryStatus('idle');
      setActiveIndex(0);
      setMatchCount(null);
      matches.current = [];
      selected.current = 0;
      scannedQuery.current = '';
      clearHighlights();
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  /* A pending scan survives message updates (throttled rescan covers the
     latest DOM) but is canceled when the query, history lifecycle or the
     panel itself changes. */
  useEffect(
    () => () => {
      if (pendingScan.current !== null) window.clearTimeout(pendingScan.current);
      pendingScan.current = null;
    },
    [open, query, historyStatus],
  );

  useEffect(() => {
    const needle = query.trim();
    if (!open || !needle) {
      matches.current = [];
      selected.current = 0;
      scannedQuery.current = '';
      setActiveIndex(0);
      setMatchCount(null);
      clearHighlights();
      return;
    }
    if (!hasEarlier) {
      setHistoryStatus('ready');
    } else if (!historyAttempted.current) {
      historyAttempted.current = true;
      setHistoryStatus('loading');
      const revision = ++requestRevision.current;
      const request = loadPromise.current ?? loadAllEarlier();
      loadPromise.current = request;
      void request
        .then(() => {
          if (requestRevision.current === revision) setHistoryStatus('ready');
        })
        .catch(() => {
          if (requestRevision.current === revision) setHistoryStatus('partial');
        })
        .finally(() => {
          if (loadPromise.current === request) loadPromise.current = null;
        });
      return;
    }

    if (historyStatus === 'loading' || pendingScan.current !== null) return;
    pendingScan.current = window.setTimeout(() => {
      pendingScan.current = null;
      const root = rootRef.current;
      const firstScan = scannedQuery.current !== needle;
      const previous = firstScan ? undefined : matches.current[selected.current]?.key;
      clearHighlights();
      const found = root ? matchesFor(root, needle) : [];
      const existing = previous ? found.findIndex(({ key }) => key === previous) : -1;
      let index = existing;
      if (firstScan) index = 0;
      else if (existing < 0) index = Math.max(0, Math.min(selected.current, found.length - 1));
      scannedQuery.current = needle;
      matches.current = found;
      selected.current = index;
      setMatchCount(found.length);
      setActiveIndex(index);
      installHighlights(found, index);
      if (firstScan) reveal(found[index]);
    }, 90);
  }, [
    open,
    query,
    messages,
    hasEarlier,
    loadAllEarlier,
    historyStatus,
    rootRef,
    transcriptRevision,
  ]);

  useEffect(
    () => () => {
      requestRevision.current += 1;
      clearHighlights();
    },
    [],
  );

  function commitQuery(value: string) {
    onQueryChange(value);
    if (value.trim() === query.trim()) return;
    scannedQuery.current = '';
    selected.current = 0;
    setActiveIndex(0);
    setMatchCount(null);
    matches.current = [];
    clearHighlights();
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.currentTarget.value;
    setDraft(value);
    if ((event.nativeEvent as InputEvent).isComposing || composing.current) return;
    commitQuery(value);
  }

  function handleCompositionEnd(event: CompositionEvent<HTMLInputElement>) {
    composing.current = false;
    const value = event.currentTarget.value;
    setDraft(value);
    commitQuery(value);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing || composing.current) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'Enter' && event.target === inputRef.current && matchCount) {
      event.preventDefault();
      moveMatch(event.shiftKey ? -1 : 1);
    }
  }

  function moveMatch(direction: -1 | 1) {
    const found = matches.current;
    if (!found.length || historyStatus === 'loading') return;
    const index = (selected.current + direction + found.length) % found.length;
    selected.current = index;
    setActiveIndex(index);
    setActiveHighlight(rootRef.current, found[index], index);
    reveal(found[index]);
  }

  if (!open) return null;

  let status = '';
  if (query.trim()) {
    if (historyStatus === 'loading')
      status = t({ en: 'Searching earlier messages…', zh: '正在搜索较早的消息…' });
    else if (historyStatus === 'partial')
      status = t({
        en: 'Some earlier messages could not be searched.',
        zh: '部分较早消息无法搜索。',
      });
    else if (matchCount === 0) status = t({ en: 'No matches', zh: '没有匹配项' });
  }

  return (
    <div className={styles.findBar} data-find-control>
      <SearchIcon size={16} aria-hidden className={styles.findIcon} />
      <input
        ref={inputRef}
        className={styles.findInput}
        type="search"
        value={draft}
        placeholder={t({ en: 'Find in conversation', zh: '查找对话内容' })}
        aria-label={t({ en: 'Find in conversation', zh: '查找对话内容' })}
        autoComplete="off"
        spellCheck={false}
        onChange={handleChange}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={handleCompositionEnd}
        onKeyDown={handleKeyDown}
      />
      <output className={styles.findCount} title={status || undefined}>
        {matchCount ? `${activeIndex + 1}/${matchCount}` : status}
      </output>
      <div className={styles.findActions}>
        <IconButton
          compact
          isDisabled={!matchCount || historyStatus === 'loading'}
          label={t({ en: 'Previous match', zh: '上一处' })}
          tooltip={t({ en: 'Previous match', zh: '上一处' })}
          onKeyDown={handleKeyDown}
          onClick={() => moveMatch(-1)}
        >
          <ChevronDownIcon size={16} className={styles.findPrevious} />
        </IconButton>
        <IconButton
          compact
          isDisabled={!matchCount || historyStatus === 'loading'}
          label={t({ en: 'Next match', zh: '下一处' })}
          tooltip={t({ en: 'Next match', zh: '下一处' })}
          onKeyDown={handleKeyDown}
          onClick={() => moveMatch(1)}
        >
          <ChevronDownIcon size={16} />
        </IconButton>
        <IconButton
          compact
          label={t({ en: 'Close find', zh: '关闭查找' })}
          tooltip={t({ en: 'Close find', zh: '关闭查找' })}
          onKeyDown={handleKeyDown}
          onClick={onClose}
        >
          <XmarkIcon size={15} />
        </IconButton>
      </div>
    </div>
  );
}
