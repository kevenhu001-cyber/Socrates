import { ActionIcon } from '@mantine/core';
import { useEffect, useRef, useState, type ChangeEvent, type CompositionEvent, type KeyboardEvent, type RefObject } from 'react';
import { ChevronDownIcon, SearchIcon, XmarkIcon } from '../../ui/icons';
import { useLanguage } from '../../lib/language';
import type { StoredMessage } from './messages';
import styles from './chat.module.css';

const HIGHLIGHT_NAME = 'socrates-next-find';
const ACTIVE_HIGHLIGHT_NAME = 'socrates-next-find-active';

function clearHighlights() {
  if (typeof CSS !== 'undefined' && CSS.highlights) {
    CSS.highlights.delete(HIGHLIGHT_NAME);
    CSS.highlights.delete(ACTIVE_HIGHLIGHT_NAME);
  }
  /* Fallback marks (non-Chromium): unwrap every mark this feature created
     and let the parent text nodes merge back together. */
  if (typeof document !== 'undefined') {
    document.querySelectorAll('mark[data-find-mark]').forEach((mark) => {
      mark.replaceWith(...mark.childNodes);
    });
  }
}

function rangesFor(root: HTMLElement, query: string): Range[] {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matcher = new RegExp(escaped, 'giu');
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const text = node.nodeValue;
      const parent = node.parentElement;
      if (!text?.trim() || !parent?.closest('[data-message-id]')) return NodeFilter.FILTER_REJECT;
      if (parent.closest('script,style,textarea,input,select,button,[data-find-control],[aria-hidden="true"]')) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let node: Node | null;
  while ((node = walker.nextNode())) {
    const text = node.nodeValue ?? '';
    matcher.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = matcher.exec(text))) {
      const range = document.createRange();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      ranges.push(range);
      if (!match[0].length) matcher.lastIndex += 1;
    }
  }
  return ranges;
}

function installHighlights(ranges: Range[], activeIndex: number) {
  clearHighlights();
  if (!ranges.length) return;
  if (typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined') {
    CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(...ranges));
    const active = ranges[activeIndex];
    if (active) CSS.highlights.set(ACTIVE_HIGHLIGHT_NAME, new Highlight(active));
    return;
  }
  /* Firefox/Safari have no CSS Highlight API: wrap each single-text-node
     range in a <mark> instead. Ranges come from rangesFor, which only
     builds intra-node ranges, so surroundContents cannot fail on splits;
     the try/catch covers a row virtualized away mid-install. */
  ranges.forEach((range, index) => {
    const mark = document.createElement('mark');
    mark.dataset.findMark = '1';
    if (index === activeIndex) mark.dataset.findActive = '1';
    try {
      range.surroundContents(mark);
    } catch {
      // Row changed under us; the next pass rebuilds the ranges.
    }
  });
}

function reveal(range: Range | undefined) {
  if (!range) return;
  const start = range.startContainer;
  const element = start instanceof Element ? start : start.parentElement;
  const message = element?.closest<HTMLElement>('[data-message-id]');
  if (!message) return;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  message.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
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
}: {
  open: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  onClose: () => void;
  rootRef: RefObject<HTMLDivElement | null>;
  messages: StoredMessage[];
  hasEarlier: boolean;
  loadAllEarlier: () => Promise<void>;
}) {
  const t = useLanguage();
  const inputRef = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const loadPromise = useRef<Promise<void> | null>(null);
  const historyAttempted = useRef(false);
  const requestRevision = useRef(0);
  const ranges = useRef<Range[]>([]);
  const [draft, setDraft] = useState(query);
  const [activeIndex, setActiveIndex] = useState(0);
  const [matchCount, setMatchCount] = useState(0);
  const [historyStatus, setHistoryStatus] = useState<'idle' | 'loading' | 'partial' | 'ready'>('idle');

  useEffect(() => {
    setDraft(query);
  }, [query]);

  useEffect(() => {
    if (!open) {
      requestRevision.current += 1;
      historyAttempted.current = false;
      setHistoryStatus('idle');
      setActiveIndex(0);
      setMatchCount(0);
      ranges.current = [];
      clearHighlights();
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    const needle = query.trim();
    if (!open || !needle) {
      ranges.current = [];
      setMatchCount(0);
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
      void request.then(() => {
        if (requestRevision.current === revision) setHistoryStatus('ready');
      }).catch(() => {
        if (requestRevision.current === revision) setHistoryStatus('partial');
      }).finally(() => {
        if (loadPromise.current === request) loadPromise.current = null;
      });
      return;
    }

    if (historyStatus === 'loading') return;
    const timer = window.setTimeout(() => {
      const root = rootRef.current;
      const found = root ? rangesFor(root, needle) : [];
      ranges.current = found;
      setMatchCount(found.length);
      setActiveIndex(0);
      installHighlights(found, 0);
      reveal(found[0]);
    }, 90);
    return () => window.clearTimeout(timer);
  }, [open, query, messages, hasEarlier, loadAllEarlier, historyStatus, rootRef]);

  useEffect(() => {
    const index = matchCount ? ((activeIndex % matchCount) + matchCount) % matchCount : -1;
    installHighlights(ranges.current, Math.max(0, index));
    reveal(index >= 0 ? ranges.current[index] : undefined);
  }, [activeIndex, matchCount]);

  useEffect(() => () => {
    requestRevision.current += 1;
    clearHighlights();
  }, []);

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.currentTarget.value;
    setDraft(value);
    if ((event.nativeEvent as InputEvent).isComposing || composing.current) return;
    onQueryChange(value);
    setActiveIndex(0);
    setMatchCount(0);
    ranges.current = [];
    clearHighlights();
  }

  function handleCompositionEnd(event: CompositionEvent<HTMLInputElement>) {
    composing.current = false;
    const value = event.currentTarget.value;
    setDraft(value);
    onQueryChange(value);
    setActiveIndex(0);
    setMatchCount(0);
    ranges.current = [];
    clearHighlights();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || composing.current) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'Enter' && event.target === inputRef.current && matchCount) {
      event.preventDefault();
      setActiveIndex((index) => (index + (event.shiftKey ? -1 : 1) + matchCount) % matchCount);
    }
  }

  function movePrevious() {
    if (matchCount) setActiveIndex((index) => (index - 1 + matchCount) % matchCount);
  }

  function moveNext() {
    if (matchCount) setActiveIndex((index) => (index + 1) % matchCount);
  }

  if (!open) return null;

  const status = !query.trim()
    ? ''
    : historyStatus === 'loading'
    ? t({ en: 'Searching earlier messages…', zh: '正在搜索较早的消息…' })
    : historyStatus === 'partial'
      ? t({ en: 'Some earlier messages could not be searched.', zh: '部分较早消息无法搜索。' })
      : query.trim() && !matchCount
        ? t({ en: 'No matches', zh: '没有匹配项' })
        : '';

  return <div className={styles.findBar} data-find-control onKeyDown={handleKeyDown}>
    <div className={styles.findField}>
      <SearchIcon size={17} aria-hidden />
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
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={handleCompositionEnd}
      />
      <span className={styles.findCount} aria-live="polite">
        {matchCount ? `${activeIndex + 1}/${matchCount}` : ''}
      </span>
    </div>
    <span className={styles.findStatus} role="status">{status}</span>
    <div className={styles.findActions}>
      <ActionIcon variant="subtle" color="gray" size="sm" disabled={!matchCount || historyStatus === 'loading'}
        aria-label={t({ en: 'Previous match', zh: '上一处' })} title={t({ en: 'Previous match', zh: '上一处' })}
        onClick={movePrevious}>
        <ChevronDownIcon size={16} className={styles.findPrevious} />
      </ActionIcon>
      <ActionIcon variant="subtle" color="gray" size="sm" disabled={!matchCount || historyStatus === 'loading'}
        aria-label={t({ en: 'Next match', zh: '下一处' })} title={t({ en: 'Next match', zh: '下一处' })}
        onClick={moveNext}>
        <ChevronDownIcon size={16} />
      </ActionIcon>
      <ActionIcon variant="subtle" color="gray" size="sm"
        aria-label={t({ en: 'Close find', zh: '关闭查找' })} title={t({ en: 'Close find', zh: '关闭查找' })}
        onClick={onClose}>
        <XmarkIcon size={15} />
      </ActionIcon>
    </div>
  </div>;
}
