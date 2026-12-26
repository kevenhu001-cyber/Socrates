import { Chip } from '@heroui/react/chip';
import { ProgressBar } from '@heroui/react/progress-bar';
import { Skeleton as HeroSkeleton } from '@heroui/react/skeleton';
import type { ComponentProps, ReactNode } from 'react';

const statusColors = {
  dark: 'default',
  gray: 'default',
  red: 'danger',
  orange: 'warning',
  yellow: 'warning',
  teal: 'success',
  green: 'success',
  blue: 'accent',
} as const;

export function Badge({
  color,
  size,
  variant,
  children,
}: {
  color?: string;
  size?: string;
  radius?: string;
  variant?: string;
  children: ReactNode;
}) {
  return (
    <Chip
      size={size === 'xs' || size === 'sm' ? 'sm' : size === 'lg' ? 'lg' : 'md'}
      color={statusColors[color as keyof typeof statusColors] ?? 'default'}
      variant={variant === 'outline' ? 'tertiary' : 'soft'}
    >
      {children}
    </Chip>
  );
}

export function Progress({
  size,
  ...props
}: Omit<ComponentProps<typeof ProgressBar>, 'children' | 'size'> & { size?: 'sm' | 'md' | 'lg' }) {
  return (
    <ProgressBar {...props} size={size}>
      <ProgressBar.Track>
        <ProgressBar.Fill />
      </ProgressBar.Track>
    </ProgressBar>
  );
}

export function Skeleton({
  width,
  height,
}: {
  width?: number | string;
  height?: number | string;
  radius?: string;
}) {
  return <HeroSkeleton aria-hidden style={{ width, height }} />;
}
