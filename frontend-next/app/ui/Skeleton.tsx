import { Skeleton as HeroSkeleton } from '@heroui/react/skeleton';
import clsx from 'clsx';
import type { ComponentProps } from 'react';

/** The skeleton classes, for an element that cannot be a Skeleton itself. */
export const SKELETON_LINE = 'skeleton skeleton--none scSkeletonLine';
export const SKELETON_GROUP = 'scSkeletonGroup';

/** One placeholder line. Size it with the owning feature's class. */
export function Skeleton({ className, ...props }: ComponentProps<'span'>) {
  return (
    <HeroSkeleton
      {...props}
      render={(attributes) => <span {...attributes} />}
      data-slot="skeleton"
      className={clsx('scSkeletonLine', className)}
    />
  );
}

/** A group fades in as one, so a fast response never flashes single lines. */
export function SkeletonGroup({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="skeleton-group" {...props} className={clsx(SKELETON_GROUP, className)} />;
}
