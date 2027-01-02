import { Typography } from '@heroui/react/typography';

import { Menu } from '../../../ui/Menu';
import { useClickOutside, useMergedRef } from '@mantine/hooks';
import { Component, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { RichText } from '../RichText';
import styles from '../chat.module.css';

/* One pending treatment for every figure stage: document, native, diagram
   and chart all show the same steady dot while their engine loads. */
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

export function FigureFailure({
  children,
  actions,
}: Readonly<{
  children: ReactNode;
  actions?: ReactNode;
}>) {
  return (
    <div className={styles.figureStatusRow} role="alert">
      <span className="text-xs text-muted">{children}</span>
      {actions}
    </div>
  );
}

/* Menu's focus trap can lose the race when a sandboxed iframe keeps focus after
   opening its context menu. Poll briefly and put keyboard focus on a real item;
   otherwise Escape is delivered inside the iframe and the menu stays open. The
   polling generation must die with the menu, or a late frame can pull focus back
   into the closing dropdown after its action already restored the figure stage. */
function focusFirstMenuItem(
  getDropdown: () => HTMLElement | null,
  frames = 20,
  cancelled: () => boolean = () => false,
) {
  if (cancelled()) return;
  const item = getDropdown()?.querySelector<HTMLElement>('[data-menu-item]:not(:disabled)');
  if (item) {
    item.focus({ preventScroll: true });
    if (document.activeElement === item) return;
  }
  if (frames)
    window.requestAnimationFrame(() => focusFirstMenuItem(getDropdown, frames - 1, cancelled));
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

/* A figure renderer crash must degrade to one card's fallback, never take the
   transcript down with it — the surface-level SurfaceErrorBoundary only covers
   render_intelligent_ui documents, not standalone visualization cards. */
export class FigureErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function FigureCard({
  title,
  label = title,
  caption,
  viewControl,
  actions,
  language,
  stageRef,
  children,
}: Readonly<{
  title?: string;
  label?: string;
  caption?: ReactNode;
  viewControl?: ReactNode;
  actions?: ReactNode;
  language?: string;
  stageRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}>) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPoint, setMenuPoint] = useState({ clientX: 0, clientY: 0 });
  const menuAnchor = useRef<HTMLSpanElement>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  // A nonmodal menu must also dismiss on a blank-area pointer press, where
  // no focusable target exists to trigger the usual blur dismissal.
  const outsideRef = useClickOutside<HTMLDivElement>(
    () => setMenuOpen(false),
    ['pointerdown'],
    undefined,
    menuOpen,
    true,
  );
  const mergedDropdownRef = useMergedRef(dropdownRef, outsideRef);
  const restoreStageFocus = useRef<HTMLElement | null>(null);
  const menuFocusRun = useRef(0);
  const menuWasOpen = useRef(menuOpen);
  const localStageRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (menuWasOpen.current && !menuOpen) menuFocusRun.current += 1;
    menuWasOpen.current = menuOpen;
  }, [menuOpen]);
  const mergedStageRef = useMergedRef(localStageRef, stageRef);
  const noteActivatedItem = (target: EventTarget | null) => {
    const element = target instanceof HTMLElement ? target : null;
    const item = element?.closest<HTMLElement>('[data-menu-item]');
    if (item && !item.matches(':disabled,[aria-disabled="true"]')) restoreStageFocus.current = item;
  };
  const stage = (
    <div
      ref={mergedStageRef}
      className={styles.figureStage}
      tabIndex={actions ? 0 : undefined}
      role={actions ? 'group' : undefined}
      aria-haspopup={actions ? 'menu' : undefined}
      aria-label={actions ? label : undefined}
      aria-keyshortcuts={actions ? 'Shift+F10' : undefined}
      onContextMenu={
        actions
          ? (event) => {
              event.preventDefault();
              setMenuPoint({ clientX: event.clientX, clientY: event.clientY });
              setMenuOpen(true);
            }
          : undefined
      }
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
              if (event.key === 'Escape' && menuOpen) {
                /* Context menus can open while focus is still on the stage:
                   the portal dropdown only sees Escape after focus enters it. */
                event.preventDefault();
                event.stopPropagation();
                setMenuOpen(false);
                return;
              }
              if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return;
              event.preventDefault();
              event.stopPropagation();
              const target = event.currentTarget;
              if (!visibleFigureCenter(target)) {
                // Reveal a hidden figure only in response to its menu shortcut.
                target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
              }
              // Focusing the stage can scroll the transcript. Open after that
              // frame so the nonmodal menu is not dismissed by its own reveal.
              window.requestAnimationFrame(() => {
                if (!target.isConnected || !target.contains(document.activeElement)) return;
                const point = visibleFigureCenter(target);
                if (!point) return;
                target.dispatchEvent(
                  new MouseEvent('contextmenu', {
                    bubbles: true,
                    cancelable: true,
                    ...point,
                  }),
                );
              });
            }
          : undefined
      }
    >
      {children}
    </div>
  );
  const heading = title && (
    <Typography.Paragraph className={styles.figureTitle}>
      <RichText inline text={title} />
    </Typography.Paragraph>
  );
  return (
    <section
      className={styles.figureCard}
      aria-label={label || undefined}
      data-figure-kind={language ? 'document' : 'native'}
      data-viz-language={language}
    >
      {viewControl ? (
        <div className={styles.figureViewHeader}>
          {heading}
          {viewControl}
        </div>
      ) : (
        heading
      )}
      {stage}
      {/* Keep the interactive stage outside the dropdown trigger context.
        Only the virtual anchor and menu belong to this controlled dropdown. */}
      {actions && (
        <Menu
          opened={menuOpen}
          onChange={(open) => setMenuOpen(open)}
          onOpen={() => {
            const run = ++menuFocusRun.current;
            focusFirstMenuItem(
              () => dropdownRef.current,
              20,
              () => run !== menuFocusRun.current,
            );
          }}
          onClose={() => {
            menuFocusRun.current += 1;
            const activatedItem = restoreStageFocus.current;
            restoreStageFocus.current = null;
            const menuFocus = dropdownRef.current?.contains(document.activeElement)
              ? document.activeElement
              : null;
            if (!activatedItem && !menuFocus) return;
            window.requestAnimationFrame(() => {
              const active = document.activeElement;
              if (active === menuFocus || active === document.body || active === activatedItem)
                localStageRef.current?.focus({ preventScroll: true });
            });
          }}
          position="bottom-start"
        >
          <span
            ref={menuAnchor}
            aria-hidden
            style={{
              position: 'fixed',
              pointerEvents: 'none',
              left: menuPoint.clientX,
              top: menuPoint.clientY,
            }}
          />
          <Menu.Dropdown
            triggerRef={menuAnchor}
            isNonModal
            ref={mergedDropdownRef}
            onPointerDownCapture={(event) => noteActivatedItem(event.target)}
            onClickCapture={(event) => noteActivatedItem(event.target)}
          >
            {actions}
          </Menu.Dropdown>
        </Menu>
      )}
      {caption && (
        <div className={['text-muted', styles.figureCaption].filter(Boolean).join(' ')}>
          {caption}
        </div>
      )}
    </section>
  );
}
