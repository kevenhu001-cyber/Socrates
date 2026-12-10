import { ActionIcon, type ActionIconProps } from '@mantine/core';
import type { ComponentPropsWithRef } from 'react';
import styles from './iconButton.module.css';

type IconButtonProps = Omit<ActionIconProps, 'size'> &
  Omit<ComponentPropsWithRef<'button'>, keyof ActionIconProps> & {
    'aria-label': string;
    compact?: boolean;
  };

export function IconButton({ compact, className, ...props }: IconButtonProps) {
  return <ActionIcon variant="subtle" radius="var(--sc-radius-row)" size="var(--sc-icon-target)"
    className={className ? `${styles.root} ${className}` : styles.root} data-compact={compact || undefined} {...props} />;
}
