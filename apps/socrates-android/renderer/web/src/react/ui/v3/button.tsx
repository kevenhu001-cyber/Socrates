import { forwardRef, type ComponentProps, type ComponentPropsWithoutRef } from 'react';
import {
  Button as AppsSdkButton,
  type ButtonProps as AppsSdkButtonProps,
} from '@openai/apps-sdk-ui/components/Button';
import { cn } from 'cn';

/** Shell controls can own their geometry. Standard actions use Apps SDK UI. */
const VARIANT_MAP = {
  default: { color: 'primary', variant: 'solid' },
  outline: { color: 'secondary', variant: 'outline' },
  secondary: { color: 'secondary', variant: 'soft' },
  ghost: { color: 'secondary', variant: 'ghost' },
  link: { color: 'secondary', variant: 'ghost' },
  destructive: { color: 'danger', variant: 'soft' },
} satisfies Record<string, Pick<AppsSdkButtonProps, 'color' | 'variant'>>;

const SIZE_MAP = {
  default: { size: 'md', uniform: false },
  xs: { size: '2xs', uniform: false },
  sm: { size: 'sm', uniform: false },
  lg: { size: 'lg', uniform: false },
  touch: { size: '2xl', uniform: false },
  'control-sm': { size: 'md', uniform: false },
  'control-desktop': { size: 'lg', uniform: false },
  'control-md': { size: 'xl', uniform: false },
  icon: { size: 'md', uniform: true },
  'icon-xs': { size: '2xs', uniform: true },
  'icon-sm': { size: 'sm', uniform: true },
  'icon-lg': { size: 'lg', uniform: true },
} satisfies Record<string, Pick<AppsSdkButtonProps, 'size' | 'uniform'>>;

/** Native shell button for anchored primitives that need a real DOM ref. */
export const SurfaceButton = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<'button'>>(
  function SurfaceButton({ className, type = 'button', ...props }, ref) {
    return <button ref={ref} type={type} data-slot="button" className={cn(className)} {...props} />;
  },
);

type ButtonProps = ComponentProps<'button'> & {
  variant?: keyof typeof VARIANT_MAP | 'surface';
  size?: keyof typeof SIZE_MAP | 'surface';
  loading?: boolean;
  selected?: boolean;
};

export function Button({
  className,
  variant = 'default',
  size = 'default',
  type = 'button',
  children,
  loading,
  selected,
  disabled,
  'aria-busy': ariaBusy,
  color: _htmlColor,
  ...props
}: ButtonProps) {
  if (variant === 'surface' || size === 'surface') {
    return (
      <SurfaceButton
        type={type}
        data-variant={variant}
        data-size={size}
        data-ui-variant={variant}
        data-ui-size={size}
        disabled={disabled || loading}
        aria-busy={loading || ariaBusy}
        className={cn(className)}
        {...props}
      >
        {children}
      </SurfaceButton>
    );
  }

  const mappedVariant = VARIANT_MAP[variant];
  const mappedSize = SIZE_MAP[size];

  /* The SDK Button owns data-variant/data-size. Overwriting them with the
     wrapper's semantic names drops its geometry and paint tokens, so expose
     the semantic pair under data-ui-* instead. */
  return (
    <AppsSdkButton
      type={type}
      color={mappedVariant.color}
      variant={mappedVariant.variant}
      size={mappedSize.size}
      uniform={mappedSize.uniform}
      disabled={disabled}
      loading={loading}
      selected={selected}
      aria-busy={loading || ariaBusy}
      data-slot="button"
      data-ui-variant={variant}
      data-ui-size={size}
      className={cn(variant === 'link' && 'underline-offset-4 hover:underline', className)}
      {...props}
    >
      {children}
    </AppsSdkButton>
  );
}
