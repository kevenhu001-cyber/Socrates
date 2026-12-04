import type { ComponentPropsWithRef } from 'react';
import {
  Textarea as AppsSdkTextarea,
  type TextareaProps as AppsSdkTextareaProps,
} from '@openai/apps-sdk-ui/components/Textarea';
import { cn } from 'cn';

export type TextareaProps = Omit<ComponentPropsWithRef<'textarea'>, 'size'> & {
  variant?: AppsSdkTextareaProps['variant'] | 'plain';
  size?: AppsSdkTextareaProps['size'];
  gutterSize?: AppsSdkTextareaProps['gutterSize'];
  invalid?: boolean;
  autoResize?: boolean;
  maxRows?: number;
};

export function Textarea({
  variant = 'outline',
  size = 'md',
  ref,
  className,
  gutterSize,
  invalid,
  autoResize,
  maxRows,
  ...props
}: TextareaProps) {
  const invalidState =
    invalid ?? (props['aria-invalid'] === true || props['aria-invalid'] === 'true');
  const ariaInvalid = invalidState ? true : props['aria-invalid'];
  if (variant === 'plain') {
    return (
      <textarea
        data-slot="textarea"
        className={className}
        ref={ref}
        {...props}
        aria-invalid={ariaInvalid}
      />
    );
  }
  return (
    <AppsSdkTextarea
      variant={variant}
      size={size}
      className={cn('ui-input-frame', className)}
      gutterSize={gutterSize}
      invalid={invalidState}
      autoResize={autoResize}
      maxRows={maxRows}
      ref={ref}
      {...props}
      data-slot="textarea"
      aria-invalid={ariaInvalid}
    />
  );
}
