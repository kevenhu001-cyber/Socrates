import { Menu, Text } from '@mantine/core';
import { useRef, type ReactNode, type Ref } from 'react';
import { RichText } from '../RichText';
import styles from '../chat.module.css';

/* One pending treatment for every figure stage: document, native, diagram
   and chart all breathe the same dot while their engine loads. */
export function FigureStatus({
  children,
  pending = true,
  className,
}: Readonly<{
  children: ReactNode;
  pending?: boolean;
  className?: string;
}>) {
  return (
    <output
      className={className ? `${styles.vizPendingInline} ${className}` : styles.vizPendingInline}
      data-pending={pending || undefined}
    >
      {pending && <span className={styles.vizPendingDot} aria-hidden />}
      {children}
    </output>
  );
}

function visibleFigureCenter(stage: HTMLDivElement) {
  const rect = stage.getBoundingClientRect();
  const bounds = stage.closest('[data-chat-viewport]')?.getBoundingClientRect();
  const left = Math.max(rect.left, bounds?.left ?? 0);
  const top = Math.max(rect.top, bounds?.top ?? 0);
  const right = Math.min(rect.right, bounds?.right ?? window.innerWidth);
  const bottom = Math.min(rect.bottom, bounds?.bottom ?? window.innerHeight);
  return top < bottom && left < right
    ? { clientX: (left + right) / 2, clientY: (top + bottom) / 2 }
    : null;
}

/* Mantine opens the portal after `onOpen`; wait a few frames so keyboard-opened
   menus start inside the menu rather than on its initial focus placeholder. */
function focusFirstMenuItem(getDropdown: () => HTMLElement | null, frames = 10) {
  const item = getDropdown()?.querySelector<HTMLElement>('[data-menu-item]:not(:disabled)');
  if (item) {
    item.focus();
    if (document.activeElement === item) return;
  }
  if (frames) window.requestAnimationFrame(() => focusFirstMenuItem(getDropdown, frames - 1));
}

export function FigureCard({
  title,
  label = title,
  caption,
  actions,
  language,
  stageRef,
  children,
}: Readonly<{
  title?: string;
  label?: string;
  caption?: ReactNode;
  actions?: ReactNode;
  language?: string;
  stageRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}>) {
  const openedFromKeyboard = useRef(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const stage = (
    <div
      ref={stageRef}
      className={styles.figureStage}
      tabIndex={actions ? 0 : undefined}
      role={actions ? 'group' : undefined}
      aria-haspopup={actions ? 'menu' : undefined}
      aria-label={actions ? label : undefined}
      aria-keyshortcuts={actions ? 'Shift+F10' : undefined}
      onKeyDown={
        actions
          ? (event) => {
              if (
                (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
                event.target === event.currentTarget
              ) {
                const diagram = event.currentTarget.querySelector<HTMLElement>('[data-mermaid]');
                if (diagram && diagram.scrollWidth > diagram.clientWidth) {
                  event.preventDefault();
                  event.stopPropagation();
                  diagram.scrollBy({
                    left: event.key === 'ArrowLeft' ? -48 : 48,
                    behavior: 'instant',
                  });
                  return;
                }
              }
              if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return;
              event.preventDefault();
              event.stopPropagation();
              const target = event.currentTarget;
              let point = visibleFigureCenter(target);
              if (!point) {
                // Reveal a hidden figure only in response to its menu shortcut.
                target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
                point = visibleFigureCenter(target);
              }
              if (!point) return;
              openedFromKeyboard.current = true;
              target.dispatchEvent(
                new MouseEvent('contextmenu', {
                  bubbles: true,
                  cancelable: true,
                  ...point,
                }),
              );
            }
          : undefined
      }
    >
      {children}
    </div>
  );
  return (
    <section
      className={styles.figureCard}
      aria-label={label || undefined}
      data-figure-kind={language ? 'document' : 'native'}
      data-viz-language={language}
    >
      {title && (
        <Text className={styles.figureTitle}>
          <RichText inline text={title} />
        </Text>
      )}
      {/* The virtual anchor is outside the key event path. Let Menu handle
        Escape without treating the opening shortcut as an outside click. */}
      {actions ? (
        <Menu
          withinPortal
          position="bottom-start"
          clickOutsideEvents={['mousedown', 'touchstart']}
          onOpen={() => {
            if (openedFromKeyboard.current) {
              openedFromKeyboard.current = false;
              focusFirstMenuItem(() => dropdownRef.current);
            }
          }}
        >
          <Menu.ContextMenu>{stage}</Menu.ContextMenu>
          <Menu.Dropdown ref={dropdownRef}>{actions}</Menu.Dropdown>
        </Menu>
      ) : (
        stage
      )}
      {caption && (
        <Text component="div" className={styles.figureCaption} c="dimmed">
          {caption}
        </Text>
      )}
    </section>
  );
}
