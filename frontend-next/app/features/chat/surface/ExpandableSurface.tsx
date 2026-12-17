import { Button } from '@mantine/core';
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
            {actions}
            {(expandable || expanded) && (
              <Button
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
            )}
          </div>
        )}
        <div className={styles.surfaceBody}>
          {typeof children === 'function' ? children(expanded) : children}
        </div>
      </section>
    </div>
  );
}
