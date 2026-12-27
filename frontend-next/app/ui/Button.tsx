import { buttonVariants } from '@heroui/styles';
import type { ComponentProps, ComponentPropsWithRef } from 'react';
import { Link } from 'react-router';

/* A React Router link that carries the HeroUI button styling. */
export function ButtonLink({
  as,
  to,
  state,
  className,
  variant,
  size,
  fullWidth,
  isIconOnly,
  ...props
}: Omit<ComponentPropsWithRef<'a'>, 'color'> &
  Pick<
    NonNullable<Parameters<typeof buttonVariants>[0]>,
    'variant' | 'size' | 'fullWidth' | 'isIconOnly'
  > & {
    as?: typeof Link;
    to?: ComponentProps<typeof Link>['to'];
    state?: ComponentProps<typeof Link>['state'];
  }) {
  const classes = buttonVariants({ variant, size, fullWidth, isIconOnly, className });
  if (as && to != null) return <Link {...props} className={classes} to={to} state={state} />;
  return <a {...props} className={classes} />;
}
