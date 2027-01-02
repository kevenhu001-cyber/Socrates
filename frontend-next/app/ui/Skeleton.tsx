import { Skeleton as HeroSkeleton } from '@heroui/react/skeleton';
import type { SkeletonRootProps } from '@heroui/react/skeleton';
import clsx from 'clsx';
import type { ComponentProps, ReactElement } from 'react';

/* Inline placeholders sit inside phrasing content (paragraphs, headings),
   so the skeleton must render a span rather than its default div. The root
   is generic over the element type; instantiate it once here. */
const HeroSpanSkeleton = HeroSkeleton as unknown as (
  props: SkeletonRootProps<'span'> & Omit<ComponentProps<'span'>, keyof SkeletonRootProps<'span'>>,
) => ReactElement;

/** The skeleton classes, for an element that cannot be a Skeleton itself. */
export const SKELETON_LINE = 'skeleton skeleton--shimmer scSkeletonLine';
export const SKELETON_GROUP = 'scSkeletonGroup';

/** One placeholder line. Size it with the owning feature's class. */
export function Skeleton({ className, ...props }: ComponentProps<'span'>) {
  return (
    <HeroSpanSkeleton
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
