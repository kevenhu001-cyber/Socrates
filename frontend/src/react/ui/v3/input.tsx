import type { ComponentPropsWithRef, ReactNode } from 'react';
import {
  Input as AppsSdkInput,
  type InputProps as AppsSdkInputProps,
} from '@openai/apps-sdk-ui/components/Input';
import { cn } from 'cn';

export type InputProps = Omit<ComponentPropsWithRef<'input'>, 'size'> & {
  variant?: AppsSdkInputProps['variant'] | 'plain';
  size?: AppsSdkInputProps['size'];
  gutterSize?: AppsSdkInputProps['gutterSize'];
  invalid?: boolean;
  pill?: boolean;
  startAdornment?: ReactNode;
  endAdornment?: ReactNode;
};

export function Input({
  type,
  hidden,
  variant = 'outline',
  size = 'md',
  ref,
  className,
  invalid,
  pill,
  gutterSize,
  startAdornment,
  endAdornment,
  ...props
}: InputProps) {
  const invalidState =
    invalid ?? (props['aria-invalid'] === true || props['aria-invalid'] === 'true');
  const ariaInvalid = invalidState ? true : props['aria-invalid'];
  // Plain fields let a surrounding control or a surface-owned field draw the frame.
  if (variant === 'plain' || type === 'file' || type === 'hidden' || hidden) {
    return (
      <input
        data-slot="input"
        className={className}
        type={type}
        hidden={hidden}
        ref={ref}
        {...props}
        aria-invalid={ariaInvalid}
      />
    );
  }
  return (
    <AppsSdkInput
      data-slot="input"
      className={cn('ui-input-frame', className)}
      type={type}
      variant={variant}
      size={size}
      invalid={invalidState}
      pill={pill}
      gutterSize={gutterSize}
      startAdornment={startAdornment}
      endAdornment={endAdornment}
      ref={ref}
      {...props}
      aria-invalid={ariaInvalid}
    />
  );
}
