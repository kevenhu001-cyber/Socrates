import type { HTMLAttributes, ReactNode } from 'react';
import {
  Badge as AppsSdkBadge,
  type BadgeProps as AppsSdkBadgeProps,
} from '@openai/apps-sdk-ui/components/Badge';

export type BadgeProps = Omit<AppsSdkBadgeProps, 'variant' | 'color'> &
  Pick<HTMLAttributes<HTMLSpanElement>, 'title' | 'id' | 'role'> & {
    variant?: 'default' | 'secondary' | 'destructive' | 'outline' | 'solid' | 'soft';
    color?: AppsSdkBadgeProps['color'];
    children?: ReactNode;
  };

export function Badge({
  variant = 'soft',
  color,
  size = 'sm',
  pill = true,
  children,
  ...rest
}: BadgeProps) {
  let mappedVariant: AppsSdkBadgeProps['variant'] = 'soft';
  let mappedColor: AppsSdkBadgeProps['color'] = color ?? 'secondary';
  if (variant === 'outline') {
    mappedVariant = 'outline';
  } else if (variant === 'solid' || variant === 'default') {
    mappedVariant = 'solid';
  } else if (variant === 'destructive') {
    mappedVariant = 'soft';
    mappedColor = color ?? 'danger';
  }
  return (
    <AppsSdkBadge
      variant={mappedVariant}
      color={mappedColor}
      size={size}
      pill={pill}
      data-slot="badge"
      {...(rest as Record<string, unknown>)}
    >
      {children}
    </AppsSdkBadge>
  );
}
