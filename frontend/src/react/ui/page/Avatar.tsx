import type { ReactNode } from 'react';
import { cn } from 'cn';

/**
 * The shared avatar disc (DESIGN.md §4). ChatGPT shows the account as a
 * filled circle with initials: the accent tone in the sidebar, settings and
 * account card, a neutral control tone on the profile header. Geometry comes
 * from the host class (`user-avatar`, `profile-avatar`, …) because each place
 * pins its own size; `.ui-avatar` only supplies the zero-specificity disc.
 */
export function Avatar({
  initials,
  fallback,
  tone = 'accent',
  decorative = true,
  className,
}: {
  initials?: string | null;
  /** Shown when there are no initials (an icon or "?"). */
  fallback?: ReactNode;
  tone?: 'accent' | 'neutral';
  /** Hidden from assistive tech when the name is already next to it. */
  decorative?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn('ui-avatar', className)}
      data-tone={tone}
      aria-hidden={decorative || undefined}
    >
      {initials || fallback}
    </span>
  );
}
