import { Button } from '@heroui/react/button';
import { Spinner } from '@heroui/react/spinner';
import type { ComponentPropsWithRef, MouseEvent } from 'react';
import { ActionHint } from './ActionHint';
import styles from './iconButton.module.css';
import '../heroui-controls.css';

type IconButtonProps = ComponentPropsWithRef<'button'> & {
  'aria-label': string;
  compact?: boolean;
  loading?: boolean;
};

export function IconButton({
  compact,
  className,
  title,
  disabled,
  loading,
  children,
  onClick,
  value,
  onFocus,
  onBlur,
  ...props
}: IconButtonProps) {
  const control = (
    <Button
      {...props}
      isIconOnly
      size={compact ? 'sm' : 'md'}
      variant="ghost"
      isDisabled={disabled}
      isPending={loading}
      className={className ? `${styles.root} ${className}` : styles.root}
      data-compact={compact || undefined}
      value={value === undefined ? undefined : String(value)}
      onClick={onClick ? (event) => onClick(event as MouseEvent<HTMLButtonElement>) : undefined}
      onFocus={
        onFocus ? (event) => onFocus(event as React.FocusEvent<HTMLButtonElement>) : undefined
      }
      onBlur={onBlur ? (event) => onBlur(event as React.FocusEvent<HTMLButtonElement>) : undefined}
    >
      {loading ? <Spinner size="sm" color="current" /> : children}
    </Button>
  );
  return title && !disabled && !loading ? (
    <ActionHint label={title} disabled={props['aria-expanded'] === true}>
      {control}
    </ActionHint>
  ) : (
    control
  );
}
