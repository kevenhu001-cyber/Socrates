import {
  useEffect,
  useState,
  type CSSProperties,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { cn } from 'cn';
import { Dialog } from '@base-ui/react/dialog';
import { setModalOpen } from '../../ui/modalA11y.ts';

/* The CSS exit is a 150ms scrim fade. Base UI unmounts a closed portal on the
   same tick, so the closing frame never exists unless the host keeps the root
   mounted for the animation's lifetime. */
const EXIT_MS = 180;

export type DialogFocus = Pick<Dialog.Popup.Props, 'initialFocus' | 'finalFocus'>;

/** Socrates keeps overlay geometry and motion. Base UI owns modal interaction;
 * the legacy registry only coordinates shell inertness with unmigrated modals. */
export function FoundationDialog({
  id,
  open,
  onOpenChange,
  overlayClassName,
  className,
  initialFocus,
  finalFocus,
  role = 'dialog',
  contentStyle,
  'aria-label': ariaLabel,
  'data-i18n-aria': dataI18nAria,
  keepMounted = false,
  children,
}: {
  id: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  overlayClassName: string;
  className: string;
  initialFocus?: DialogFocus['initialFocus'];
  finalFocus?: DialogFocus['finalFocus'];
  role?: 'dialog' | 'alertdialog';
  contentStyle?: CSSProperties;
  'aria-label'?: string;
  'data-i18n-aria'?: string;
  keepMounted?: boolean;
  children: ReactNode;
}) {
  const [present, setPresent] = useState(open);

  useEffect(() => {
    if (open) {
      setPresent(true);
      return;
    }
    const timer = window.setTimeout(() => setPresent(false), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setModalOpen(id, true, null, { focusManaged: true });
    return () => setModalOpen(id, false);
  }, [id, open]);

  return (
    <Dialog.Root data-slot="dialog" open={present} onOpenChange={onOpenChange}>
      <Dialog.Portal data-slot="dialog-portal" keepMounted={keepMounted}>
        <Dialog.Backdrop
          data-slot="dialog-overlay"
          data-ui-motion="scrim"
          id={id}
          className={cn(overlayClassName, !present && 'hidden')}
          data-state={open ? 'open' : 'closing'}
          inert={!present}
          aria-label={ariaLabel}
          data-i18n-aria={dataI18nAria}
          style={{ zIndex: 'var(--ui-z-modal)' }}
        >
          <Dialog.Popup
            data-slot="dialog-content"
            data-ui-motion="dialog"
            role={role}
            aria-modal="true"
            aria-label={ariaLabel}
            className={cn('ui-dialog-surface', className)}
            initialFocus={initialFocus}
            finalFocus={finalFocus}
            data-state={open ? 'open' : 'closing'}
            style={{
              maxHeight: 'calc(100dvh - 2 * var(--ui-space-lg))',
              overflowY: 'auto',
              ...contentStyle,
            }}
          >
            {children}
          </Dialog.Popup>
        </Dialog.Backdrop>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function FoundationDialogTitle({
  className,
  ...props
}: ComponentProps<typeof Dialog.Title>) {
  return (
    <Dialog.Title
      data-slot="dialog-title"
      className={cn('text-base leading-snug font-semibold', className)}
      {...props}
      render={<div />}
    />
  );
}

export function FoundationDialogDescription({
  className,
  ...props
}: ComponentProps<typeof Dialog.Description>) {
  return (
    <Dialog.Description
      data-slot="dialog-description"
      className={cn(
        'text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground',
        className,
      )}
      {...props}
      render={<div />}
    />
  );
}

export function FoundationDialogClose(props: ComponentProps<typeof Dialog.Close>) {
  return <Dialog.Close data-slot="dialog-close" type="button" {...props} />;
}
