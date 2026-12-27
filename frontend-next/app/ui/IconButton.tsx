import { Button } from '@heroui/react/button';
import { Spinner } from '@heroui/react/spinner';
import type { ComponentProps } from 'react';
import { ActionHint } from './ActionHint';
import styles from './iconButton.module.css';

export type IconButtonProps = ComponentProps<typeof Button> & {
  /** Accessible name; also shown as the tooltip unless `tooltip` is given. */
  label: string;
  tooltip?: string;
  /** `sm` control on desktop; touch floor still applies on coarse pointers. */
  compact?: boolean;
};

/* The one icon-only command: HeroUI ghost button, a tooltip and the touch
   target floor. Keep an accessible name on every instance. */
export function IconButton({
  label,
  tooltip,
  compact,
  className,
  size,
  variant = 'ghost',
  ...props
}: IconButtonProps) {
  const control = (
    <Button
      {...props}
      aria-label={label}
      data-compact={compact || undefined}
      isIconOnly
      size={size ?? (compact ? 'sm' : 'md')}
      variant={variant}
      className={className ? `${styles.root} ${className}` : styles.root}
    >
      {props.isPending ? <Spinner size="sm" color="current" /> : props.children}
    </Button>
  );
  return tooltip && !props.isDisabled && !props.isPending ? (
    <ActionHint label={tooltip} disabled={props['aria-expanded'] === true}>
      {control}
    </ActionHint>
  ) : (
    control
  );
}
