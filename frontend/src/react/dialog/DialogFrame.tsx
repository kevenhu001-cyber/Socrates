import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '../icons/Icon';
import { Button } from '../ui/v3/button';
import { cn } from 'cn';
import { i18n } from '../../ui/legacyI18n';
import {
  FoundationDialog,
  FoundationDialogClose,
  FoundationDialogDescription,
  FoundationDialogTitle,
  type DialogFocus,
} from './FoundationDialog';

export type DialogFrameSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

export interface DialogFrameProps {
  id: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: ReactNode;
  description?: ReactNode;
  size?: DialogFrameSize;
  showClose?: boolean;
  closeClassName?: string;
  headerActions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  overlayClassName?: string;
  bodyClassName?: string;
  role?: 'dialog' | 'alertdialog';
  initialFocus?: DialogFocus['initialFocus'];
  finalFocus?: DialogFocus['finalFocus'];
  contentStyle?: CSSProperties;
  'aria-label'?: string;
  'data-i18n-aria'?: string;
  keepMounted?: boolean;
}

/** Shared geometry and structure for product dialogs. */
export function DialogFrame({
  id,
  open,
  onOpenChange,
  title,
  description,
  size = 'md',
  showClose = true,
  closeClassName,
  headerActions,
  footer,
  children,
  className,
  overlayClassName,
  bodyClassName,
  role = 'dialog',
  initialFocus,
  finalFocus,
  contentStyle,
  'aria-label': ariaLabel,
  'data-i18n-aria': dataI18nAria,
  keepMounted = false,
}: DialogFrameProps) {
  const hasHeader = Boolean(title || description || showClose || headerActions);

  return (
    <FoundationDialog
      id={id}
      open={open}
      onOpenChange={onOpenChange}
      overlayClassName={cn('ui-dialog-overlay', overlayClassName)}
      className={cn('ui-dialog-frame', `size-${size}`, className)}
      role={role}
      initialFocus={initialFocus}
      finalFocus={finalFocus}
      contentStyle={contentStyle}
      aria-label={ariaLabel}
      data-i18n-aria={dataI18nAria}
      keepMounted={keepMounted}
    >
      {hasHeader ? (
        <div className="ui-dialog-header">
          <div className="ui-dialog-heading">
            {title ? (
              <FoundationDialogTitle className="ui-dialog-title">{title}</FoundationDialogTitle>
            ) : null}
            {description ? (
              <FoundationDialogDescription className="ui-dialog-description">
                {description}
              </FoundationDialogDescription>
            ) : null}
          </div>
          <div className="ui-dialog-header-actions">
            {headerActions}
            {showClose ? (
              <FoundationDialogClose
                render={<Button variant="ghost" size="icon-sm" pill />}
                className={cn('ui-dialog-close', closeClassName)}
                aria-label={i18n('common.close', 'Close')}
              >
                <Icon name="close" size={16} />
              </FoundationDialogClose>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className={cn('ui-dialog-body', bodyClassName)}>{children}</div>
      {footer ? <div className="ui-dialog-footer">{footer}</div> : null}
    </FoundationDialog>
  );
}
