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
              if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return;
              event.preventDefault();
              event.stopPropagation();
              const target = event.currentTarget;
              const rect = target.getBoundingClientRect();
              target.dispatchEvent(
                new MouseEvent('contextmenu', {
                  bubbles: true,
                  cancelable: true,
                  clientX: rect.left + rect.width / 2,
                  clientY: rect.top + rect.height / 2,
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
        <Text className={styles.figureTitle} fw={600}>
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
