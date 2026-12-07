import { Avatar as SdkAvatar } from '@openai/apps-sdk-ui/components/Avatar';
import { useCallback, type ReactNode } from 'react';
import { cn } from 'cn';

/** Use the SDK avatar disc without replacing Socrates' two-letter identity
 * marks with the SDK's single-letter name fallback or fetching user photos. */
export function Avatar({
  initials,
  fallback,
  tone = 'accent',
  decorative = true,
  className,
}: {
  initials?: string | null;
  fallback?: ReactNode;
  tone?: 'accent' | 'neutral';
  /** Hidden from assistive tech when the name is already next to it. */
  decorative?: boolean;
  className?: string;
}) {
  const Glyph = useCallback(() => initials || fallback, [initials, fallback]);
  return (
    <SdkAvatar
      className={cn('ui-avatar', className)}
      data-tone={tone}
      aria-hidden={decorative || undefined}
      Icon={Glyph}
    />
  );
}
