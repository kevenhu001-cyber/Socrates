import { forwardRef, type ComponentPropsWithRef } from 'react';
import { Button as Action } from './v3/button';

const SIZES = {
  sm: 'control-sm',
  md: 'control-md',
  touch: 'touch',
  desktop: 'control-desktop',
} as const;
export type ButtonSize = keyof typeof SIZES;
export type ButtonVariant =
  | 'plain'
  | 'ghost'
  | 'default'
  | 'secondary'
  | 'outline'
  | 'destructive'
  | 'link';

export type ButtonProps = ComponentPropsWithRef<'button'> & { loading?: boolean } & (
  | { variant?: 'plain'; size?: never }
  | { variant: Exclude<ButtonVariant, 'plain'>; size?: ButtonSize }
);

/** Layout-owned rows keep native children. All standard actions use the SDK button and size ladder. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'plain', size = 'md', loading, ...props },
  ref,
) {
  return (
    <Action
      {...props}
      ref={ref}
      variant={variant === 'plain' ? 'surface' : variant}
      size={variant === 'plain' ? 'surface' : SIZES[size]}
      data-loading={loading ? '' : undefined}
      loading={loading}
    />
  );
});

export default Button;
