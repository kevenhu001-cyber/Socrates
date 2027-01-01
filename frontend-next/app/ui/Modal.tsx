import { Modal as HeroModal } from '@heroui/react/modal';
import {
  useEffect,
  useEffectEvent,
  useRef,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useLanguage } from '../lib/language';
import { useEscapeToClose } from '../lib/useEscapeToClose';

type Slot = 'overlay' | 'inner' | 'content' | 'header' | 'title' | 'body' | 'close';

export type ModalProps = {
  opened: boolean;
  onClose: () => void;
  children: ReactNode;
  title?: ReactNode;
  size?: string | number;
  fullScreen?: boolean;
  centered?: boolean;
  withCloseButton?: boolean;
  closeButtonProps?: ComponentProps<typeof HeroModal.CloseTrigger>;
  closeOnClickOutside?: boolean;
  closeOnEscape?: boolean;
  onExitTransitionEnd?: () => void;
  classNames?: Partial<Record<Slot, string>>;
  styles?: Partial<Record<Slot, CSSProperties>>;
  padding?: string | number;
  transitionProps?: { duration?: number; exitDuration?: number; transition?: string };
  'aria-label'?: string;
};

function ExitObserver({ onExit }: Readonly<{ onExit: () => void }>) {
  const finish = useEffectEvent(onExit);
  useEffect(() => () => finish(), []);
  return null;
}

export function Modal({
  opened,
  onClose,
  title,
  children,
  size,
  fullScreen,
  centered,
  withCloseButton = true,
  closeButtonProps,
  closeOnClickOutside,
  closeOnEscape = true,
  onExitTransitionEnd,
  classNames,
  styles,
  padding,
  transitionProps,
  'aria-label': label,
}: Readonly<ModalProps>) {
  const t = useLanguage();
  let modalSize: ComponentProps<typeof HeroModal.Container>['size'];
  if (fullScreen) modalSize = 'full';
  else if (size === 'sm' || size === 'md' || size === 'lg') modalSize = size;
  let width: string | number | undefined;
  if (size === 'auto') width = 'fit-content';
  else if (size === 'xl') width = '64rem';
  else if (typeof size === 'number' || (size && !modalSize)) width = size;
  const animations = transitionProps?.duration === 0 ? { animation: 'none' } : undefined;
  const dialogRef = useRef<HTMLDivElement>(null);
  useEscapeToClose(dialogRef, opened && closeOnEscape, onClose, true);
  useEffect(() => {
    if (!opened) return undefined;
    const dialog = dialogRef.current?.closest('[role="dialog"]');
    const target = dialog?.querySelector<HTMLElement>('[data-autofocus]:not(:disabled)');
    if (!target) return undefined;
    const frame = requestAnimationFrame(() => {
      if (target.isConnected) target.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [opened]);
  return (
    <HeroModal.Backdrop
      isOpen={opened}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      isDismissable={closeOnClickOutside}
      isKeyboardDismissDisabled={!closeOnEscape}
      className={classNames?.overlay}
      style={{
        ...animations,
        ...styles?.overlay,
      }}
    >
      <HeroModal.Container
        placement={centered === false ? 'top' : 'center'}
        size={modalSize}
        className={classNames?.inner}
      >
        <HeroModal.Dialog
          aria-label={label}
          className={classNames?.content}
          style={{ maxWidth: width, padding, ...styles?.content }}
        >
          <div ref={dialogRef} style={{ display: 'contents' }}>
            {withCloseButton && (
              <HeroModal.CloseTrigger
                className={classNames?.close}
                style={styles?.close}
                aria-label={t({ en: 'Close', zh: '关闭' })}
                {...closeButtonProps}
              />
            )}
            {title && (
              <HeroModal.Header className={classNames?.header} style={styles?.header}>
                <HeroModal.Heading className={classNames?.title} style={styles?.title}>
                  {title}
                </HeroModal.Heading>
              </HeroModal.Header>
            )}
            <HeroModal.Body className={classNames?.body} style={styles?.body}>
              {children}
            </HeroModal.Body>
            {onExitTransitionEnd && (
              <ExitObserver
                onExit={() => {
                  if (!opened) onExitTransitionEnd();
                }}
              />
            )}
          </div>
        </HeroModal.Dialog>
      </HeroModal.Container>
    </HeroModal.Backdrop>
  );
}
