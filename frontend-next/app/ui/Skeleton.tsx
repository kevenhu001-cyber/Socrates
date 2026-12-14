import type { ComponentProps } from 'react';
import clsx from 'clsx';

// shadcn/ui Skeleton: a placeholder shaped like the content it replaces.
// Socrates keeps its global shimmer classes, so the reveal timing, the
// group fade and the reduced-motion guards stay owned by app/styles.css.
// https://ui.shadcn.com/docs/components/base/skeleton

/** The shimmer classes, for an element that cannot be a Skeleton itself. */
export const SKELETON_LINE = 'scSkeletonLine';
export const SKELETON_GROUP = 'scSkeletonGroup';

/** One placeholder line. Size it with the owning feature's class. */
export function Skeleton({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="skeleton" {...props} className={clsx(SKELETON_LINE, className)} />;
}

/** A group fades in as one, so a fast response never flashes single lines. */
export function SkeletonGroup({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="skeleton-group" {...props} className={clsx(SKELETON_GROUP, className)} />;
}
