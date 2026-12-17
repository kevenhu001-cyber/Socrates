import { Button, UnstyledButton } from '@mantine/core';
import { useAuiState } from '@assistant-ui/react';
import { ShimmerText } from '@openai/apps-sdk-ui/components/ShimmerText';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from 'react';
import { useLanguage } from '../../../lib/language';
import { ExpandIcon, XmarkIcon } from '../../../ui/icons';
import styles from '../chat.module.css';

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

function ExpandedResponse({ onClose }: Readonly<{ onClose: () => void }>) {
  const t = useLanguage();
  const baseline = useRef<{ id: string; running: boolean } | null>(null);
  const [dismissedResponseId, setDismissedResponseId] = useState('');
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
      message?.content
        .map((part) => (part.type === 'text' ? part.text : ''))
        .join(' ') ?? '',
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
    latestAssistantId &&
    (latestAssistantId !== baseline.current.id || baseline.current.running)
      ? latestAssistantId
      : '';
  const previewText = clipResponsePreview(latestAssistantText);
  useEffect(() => {
    if (!responseId || latestAssistantRunning) return;
    const timeout = window.setTimeout(() => setDismissedResponseId(responseId), 6000);
    return () => window.clearTimeout(timeout);
  }, [responseId, latestAssistantRunning]);
  if (
    !responseId ||
    responseId === dismissedResponseId ||
    (!previewText && !latestAssistantRunning)
  ) {
    return null;
  }
  return (
    <UnstyledButton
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
      onClick={onClose}
    >
      {latestAssistantRunning ? (
        <ShimmerText as="span" className={styles.surfaceResponseText}>
          {previewText || t({ en: 'Thinking', zh: '正在思考' })}
        </ShimmerText>
      ) : (
        <span className={styles.surfaceResponseText}>{previewText}</span>
      )}
    </UnstyledButton>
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
      if (floatingOpen) return;
      event.preventDefault();
      event.stopPropagation();
      closeExpanded();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [expanded, closeExpanded]);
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
        {(actions || expandable || expanded) && (
          <div className={styles.surfaceChrome}>
            {expanded && expandButton}
            {actions}
            {!expanded && expandButton}
          </div>
        )}
        <div className={styles.surfaceBody}>
          {typeof children === 'function' ? children(expanded) : children}
        </div>
        {expanded && <ExpandedResponse onClose={closeExpanded} />}
      </section>
    </div>
  );
}
