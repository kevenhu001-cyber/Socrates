import { Button, UnstyledButton } from '@mantine/core';
import { useAuiState } from '@assistant-ui/react';
import { RichText } from '../../../ui/RichText';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { useLanguage } from '../../../lib/language';
import { ChevronDownIcon, ExpandIcon, XmarkIcon } from '../../../ui/icons';
import styles from '../chat.module.css';

// Nested OpenUI blocks can be inside an already expanded parent surface.
export const ExpandedSurfaceContext = createContext(false);

type SectionProps = Omit<ComponentPropsWithoutRef<'section'>, 'children' | 'className' | 'role'>;

/* The transcript visibility is restored in a passive effect; give the browser a
   few frames to make the inline control focusable again after expansion closes. */
function focusWhenReady(button: HTMLButtonElement, frames = 30) {
  if (!frames || !button.isConnected) return;
  button.focus({ preventScroll: true });
  if (document.activeElement === button) return;
  window.requestAnimationFrame(() => focusWhenReady(button, frames - 1));
}

function plainResponsePreview(value: string) {
  return value
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, '')
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function clipResponsePreview(value: string, limit = 180) {
  if (value.length <= limit) return value;
  const cut = value.slice(0, limit + 1);
  const phraseEnd = Math.max(
    cut.lastIndexOf('。'),
    cut.lastIndexOf('！'),
    cut.lastIndexOf('？'),
    cut.lastIndexOf('. '),
    cut.lastIndexOf('! '),
    cut.lastIndexOf('? '),
  );
  if (phraseEnd > limit * 0.45) return cut.slice(0, phraseEnd + 1).trimEnd();
  const wordEnd = cut.lastIndexOf(' ');
  return `${cut.slice(0, wordEnd > limit * 0.55 ? wordEnd : limit).trimEnd()}…`;
}

const EMPTY_THREAD_MESSAGES: never[] = [];

function chatSheetText(value: string) {
  return value
    .replace(
      /```(?:openui|intelligent-ui|socrates-ui|sui|ui|visualization|svg)\b[\s\S]*?(?:```|$)/gi,
      '',
    )
    .trim();
}

function ExpandedChatSheet({
  onClose,
  closeRef,
}: Readonly<{
  onClose: () => void;
  closeRef: RefObject<HTMLButtonElement | null>;
}>) {
  const t = useLanguage();
  const scrollRef = useRef<HTMLDivElement>(null);
  const messages = useAuiState((state) => state.optional.thread?.messages ?? EMPTY_THREAD_MESSAGES);
  const rows = useMemo(
    () =>
      messages.flatMap((message) => {
        if (message.role !== 'user' && message.role !== 'assistant') return [];
        const text = chatSheetText(
          message.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n\n'),
        );
        return text ? [{ id: message.id, role: message.role, text }] : [];
      }),
    [messages],
  );
  useEffect(() => {
    const scroll = scrollRef.current;
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [closeRef, onClose]);
  return (
    <div className={styles.surfaceChat} data-surface-chat-sheet>
      <button
        type="button"
        className={styles.surfaceChatBackdrop}
        tabIndex={-1}
        aria-label={t({ en: 'Dismiss conversation', zh: '收起对话' })}
        onClick={onClose}
      />
      <section
        className={styles.surfaceChatPanel}
        role="dialog"
        aria-modal="false"
        aria-label={t({ en: 'Conversation', zh: '对话' })}
      >
        <div className={styles.surfaceChatHeader}>
          <span className={styles.surfaceChatHandle} aria-hidden />
          <Button
            ref={closeRef}
            type="button"
            variant="subtle"
            size="compact-xs"
            radius="xl"
            className={styles.surfaceChatClose}
            aria-label={t({ en: 'Close conversation', zh: '关闭对话' })}
            onClick={onClose}
          >
            <ChevronDownIcon size={16} />
          </Button>
        </div>
        <div ref={scrollRef} className={styles.surfaceChatScroll}>
          {rows.length ? (
            rows.map((row) => (
              <div key={row.id} className={styles.surfaceChatMessage} data-role={row.role}>
                <div className={styles.surfaceChatBubble}>
                  <RichText text={row.text} className={styles.markdown} />
                </div>
              </div>
            ))
          ) : (
            <p className={styles.surfaceChatEmpty}>
              {t({ en: 'No text response yet.', zh: '暂无文本回复。' })}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

function ExpandedResponse({
  fallbackFocusRef,
}: Readonly<{ fallbackFocusRef: RefObject<HTMLButtonElement | null> }>) {
  const t = useLanguage();
  const baseline = useRef<{ id: string; running: boolean } | null>(null);
  const responseButtonRef = useRef<HTMLButtonElement | null>(null);
  const sheetCloseRef = useRef<HTMLButtonElement | null>(null);
  const restoreResponseFocus = useRef(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [dismissedResponseId, setDismissedResponseId] = useState('');
  const closeChat = useCallback(() => {
    restoreResponseFocus.current = true;
    setChatOpen(false);
  }, []);
  const latestAssistantId = useAuiState(
    (state) =>
      [...(state.optional.thread?.messages ?? [])]
        .reverse()
        .find((message) => message.role === 'assistant')?.id ?? '',
  );
  const latestAssistantText = useAuiState((state) => {
    const message = [...(state.optional.thread?.messages ?? [])]
      .reverse()
      .find((entry) => entry.role === 'assistant');
    return plainResponsePreview(
      message?.content.map((part) => (part.type === 'text' ? part.text : '')).join(' ') ?? '',
    );
  });
  const latestAssistantRunning = useAuiState((state) => {
    const message = [...(state.optional.thread?.messages ?? [])]
      .reverse()
      .find((entry) => entry.role === 'assistant');
    return message?.status?.type === 'running';
  });
  if (!baseline.current) {
    baseline.current = { id: latestAssistantId, running: latestAssistantRunning };
  }
  const responseId =
    latestAssistantId && (latestAssistantId !== baseline.current.id || baseline.current.running)
      ? latestAssistantId
      : '';
  const previewText = clipResponsePreview(latestAssistantText);
  useEffect(() => {
    if (!responseId || latestAssistantRunning) return;
    const timeout = window.setTimeout(() => setDismissedResponseId(responseId), 6000);
    return () => window.clearTimeout(timeout);
  }, [responseId, latestAssistantRunning]);
  useEffect(() => {
    if (chatOpen || !restoreResponseFocus.current) return;
    restoreResponseFocus.current = false;
    if (responseButtonRef.current) focusWhenReady(responseButtonRef.current);
    else if (fallbackFocusRef.current) focusWhenReady(fallbackFocusRef.current);
  }, [chatOpen, fallbackFocusRef]);
  const showPreview = Boolean(
    responseId && responseId !== dismissedResponseId && (previewText || latestAssistantRunning),
  );
  if (!showPreview && !chatOpen) return null;
  return (
    <>
      {showPreview && !chatOpen && (
        <UnstyledButton
          ref={responseButtonRef}
          className={styles.surfaceResponse}
          aria-label={t(
            latestAssistantRunning
              ? {
                  en: `Response in progress: ${previewText || 'Thinking'}`,
                  zh: `正在生成回复：${previewText || '正在思考'}`,
                }
              : {
                  en: `Show response: ${previewText}`,
                  zh: `查看回复：${previewText}`,
                },
          )}
          onClick={() => setChatOpen(true)}
        >
          <span className={styles.surfaceResponseText}>
            {previewText || (latestAssistantRunning ? t({ en: 'Thinking…', zh: '正在思考…' }) : '')}
          </span>
        </UnstyledButton>
      )}
      {chatOpen && <ExpandedChatSheet onClose={closeChat} closeRef={sheetCloseRef} />}
    </>
  );
}

/** Fixed-position expansion keeps the same React subtree mounted, so widget
   state, canvas internals, disclosure state and focus survive the display-mode
   change. The composer remains outside the surface and available underneath. */
export function ExpandableSurface({
  label,
  expandable = true,
  actions,
  className,
  children,
  ...sectionProps
}: {
  label: string;
  expandable?: boolean;
  actions?: ReactNode;
  className?: string;
  children: ReactNode | ((expanded: boolean) => ReactNode);
} & SectionProps) {
  const t = useLanguage();
  const parentExpanded = useContext(ExpandedSurfaceContext);
  const [expanded, setExpanded] = useState(false);
  const [inlineHeight, setInlineHeight] = useState(0);
  const surfaceRef = useRef<HTMLElement | null>(null);
  const expandButtonRef = useRef<HTMLButtonElement | null>(null);
  const restoreFocus = useRef(false);
  const closeExpanded = useCallback(() => {
    restoreFocus.current = true;
    setExpanded(false);
  }, []);
  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const floatingOpen = Array.from(
        document.querySelectorAll<HTMLElement>('[role="menu"], [role="listbox"]'),
      ).some((element) => element.getClientRects().length > 0);
      if (floatingOpen || document.querySelector('[data-surface-chat-sheet]')) return;
      event.preventDefault();
      event.stopPropagation();
      closeExpanded();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [expanded, closeExpanded]);
  useEffect(() => {
    if (!expanded) return;
    const frame = window.requestAnimationFrame(() => {
      if (expandButtonRef.current) focusWhenReady(expandButtonRef.current);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [expanded]);
  useEffect(() => {
    if (!expanded) return;
    const { body, documentElement } = document;
    const overflow = body.style.overflow;
    const paddingRight = body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - documentElement.clientWidth;
    const basePadding = parseFloat(window.getComputedStyle(body).paddingRight) || 0;
    body.style.overflow = 'hidden';
    body.dataset.surfaceExpanded = 'true';
    if (scrollbarWidth > 0) body.style.paddingRight = `${basePadding + scrollbarWidth}px`;
    return () => {
      body.style.overflow = overflow;
      body.style.paddingRight = paddingRight;
      delete body.dataset.surfaceExpanded;
    };
  }, [expanded]);
  useEffect(() => {
    if (expanded || !restoreFocus.current) return;
    restoreFocus.current = false;
    if (expandButtonRef.current) focusWhenReady(expandButtonRef.current);
  }, [expanded]);
  useLayoutEffect(() => {
    if (!expanded) return;
    const surface = surfaceRef.current;
    const footer = document.querySelector<HTMLElement>('[data-chat-footer]');
    if (!surface || !footer) return;
    const update = () => {
      surface.style.setProperty(
        '--surface-composer-clearance',
        `${footer.getBoundingClientRect().height + 8}px`,
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(footer);
    return () => {
      observer.disconnect();
      surface.style.removeProperty('--surface-composer-clearance');
    };
  }, [expanded]);
  const expandButton = (expandable || expanded) && (
    <Button
      key="expand-toggle"
      ref={expandButtonRef}
      variant="subtle"
      size="compact-xs"
      radius="xl"
      className={styles.surfaceIconAction}
      aria-label={t({
        en: expanded ? 'Close expanded interactive result' : 'Expand interactive result',
        zh: expanded ? '关闭展开的交互结果' : '展开交互结果',
      })}
      aria-expanded={expanded}
      onClick={() => {
        if (expanded) {
          closeExpanded();
          return;
        }
        setInlineHeight(surfaceRef.current?.getBoundingClientRect().height ?? 0);
        setExpanded(true);
      }}
    >
      {expanded ? <XmarkIcon size={16} /> : <ExpandIcon size={16} />}
    </Button>
  );
  return (
    <div
      className={styles.surfaceDisplay}
      style={expanded && inlineHeight ? { minBlockSize: inlineHeight } : undefined}
    >
      <section
        {...sectionProps}
        ref={surfaceRef}
        className={`${styles.surface}${expanded ? ` ${styles.surfaceExpanded}` : ''}${className ? ` ${className}` : ''}`}
        role={expanded ? 'dialog' : undefined}
        aria-label={label}
      >
        {expanded && (actions || expandable) && (
          <div className={styles.surfaceChrome}>
            {expandButton}
            {actions}
          </div>
        )}
        {!expanded && expandable && (
          <div className={styles.surfaceObjectChrome}>{expandButton}</div>
        )}
        <div className={styles.surfaceBody}>
          <ExpandedSurfaceContext.Provider value={expanded || parentExpanded}>
            {typeof children === 'function' ? children(expanded) : children}
          </ExpandedSurfaceContext.Provider>
        </div>
        {!expanded && actions && <div className={styles.surfaceChrome}>{actions}</div>}
        {expanded && <ExpandedResponse fallbackFocusRef={expandButtonRef} />}
      </section>
    </div>
  );
}
