import { ActionIcon, type ActionIconProps } from '@mantine/core';
import type { ComponentPropsWithRef } from 'react';
import { ActionHint } from './ActionHint';
import styles from './iconButton.module.css';

type IconButtonProps = Omit<ActionIconProps, 'size'> &
  Omit<ComponentPropsWithRef<'button'>, keyof ActionIconProps> & {
    'aria-label': string;
    compact?: boolean;
  };

export function IconButton({ compact, className, title, ...props }: IconButtonProps) {
  const control = (
    <ActionIcon
      variant="subtle"
      radius="var(--sc-radius-circle)"
      size="var(--sc-icon-target)"
      className={className ? `${styles.root} ${className}` : styles.root}
      data-compact={compact || undefined}
      {...props}
    />
  );
  return title ? (
    <ActionHint
      label={title}
      disabled={props.disabled || props.loading || props['aria-expanded'] === true}
    >
      {control}
    </ActionHint>
  ) : (
    control
  );
}
