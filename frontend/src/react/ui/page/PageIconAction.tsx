import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { cn } from 'cn';
import { SurfaceButton } from '../v3/button';

type NamedAction = { 'aria-label': string };

type IconButtonProps = ComponentPropsWithoutRef<'button'> & NamedAction;
type IconLinkProps = ComponentPropsWithoutRef<'a'> & NamedAction & { href: string };

/** Quiet chrome action. Keep the real button ref for menus and focus return. */
export const PageIconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function PageIconButton({ className, ...props }, ref) {
    return <SurfaceButton ref={ref} className={cn('btn-icon utility', className)} {...props} />;
  },
);

/** Navigation and downloads keep native link semantics and the same visual role. */
export const PageIconLink = forwardRef<HTMLAnchorElement, IconLinkProps>(function PageIconLink(
  { className, ...props },
  ref,
) {
  return <a ref={ref} className={cn('btn-icon utility', className)} {...props} />;
});
