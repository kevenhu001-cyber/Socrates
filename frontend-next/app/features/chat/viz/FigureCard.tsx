import { Menu, Text } from '@mantine/core';
import { useContext, type ReactNode, type Ref } from 'react';
import { InteractiveDialogContext } from '../sessionContext';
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

function visibleFigureCenter(stage: HTMLDivElement, workspace: HTMLDialogElement | null) {
  const figure = stage.getBoundingClientRect();
  const dialog = workspace?.getBoundingClientRect() ?? figure;
  const headerBottom = workspace?.querySelector(':scope > header')?.getBoundingClientRect().bottom;
  const left = Math.max(figure.left, dialog.left);
  const right = Math.min(figure.right, dialog.right);
  const top = Math.max(figure.top, headerBottom ?? dialog.top);
  const bottom = Math.min(figure.bottom, dialog.bottom);
  if (top < bottom && left < right) return { clientX: (left + right) / 2, clientY: (top + bottom) / 2 };
  return null;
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
  const workspace = useContext(InteractiveDialogContext);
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
              let point = visibleFigureCenter(target, workspace);
              if (!point && workspace) {
                // Reveal a hidden figure only in response to its menu shortcut.
                target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
                point = visibleFigureCenter(target, workspace);
              }
              if (!point) return;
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
          portalProps={workspace ? { target: workspace } : undefined}
          position="bottom-start"
          clickOutsideEvents={['mousedown', 'touchstart']}
        >
          <Menu.ContextMenu>{stage}</Menu.ContextMenu>
          <Menu.Dropdown>{actions}</Menu.Dropdown>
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
