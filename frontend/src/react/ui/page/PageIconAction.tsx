import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { cn } from 'cn';

type NamedAction = { 'aria-label': string };
type IconButtonProps = Omit<ComponentPropsWithoutRef<'button'>, 'color'> &
  NamedAction & { selected?: boolean };
type IconLinkProps = Omit<ComponentPropsWithoutRef<'a'>, 'color'> & NamedAction & { href: string };

const appearance = { color: 'secondary', variant: 'ghost', size: 'lg', iconSize: 'lg' } as const;

/** Uniform action with a native button for menu anchors and focus return. */
export const PageIconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function PageIconButton({ className, children, ...props }, ref) {
    return (
      <Button
        {...appearance}
        uniform
        data-slot="button"
        ref={ref}
        className={cn('btn-icon utility', className)}
        {...props}
      >
        {children}
      </Button>
    );
  },
);

/** A download keeps its anchor, filename and same-tab behavior, including absolute URLs. */
export const PageIconLink = forwardRef<HTMLAnchorElement, IconLinkProps>(function PageIconLink(
  { className, children, ...props },
  ref,
) {
  return (
    <ButtonLink
      {...appearance}
      as="a"
      external={false}
      data-slot="button"
      ref={ref}
      className={cn('btn-icon utility', className)}
      {...props}
    >
      {children}
    </ButtonLink>
  );
});
