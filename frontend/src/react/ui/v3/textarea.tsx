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
  if (variant === 'plain') {
    return <textarea className={className} ref={ref} {...props} />;
  }
  return (
    <AppsSdkTextarea
      variant={variant}
      size={size}
      className={cn('ui-input-frame', className)}
      gutterSize={gutterSize}
      invalid={invalid ?? (props['aria-invalid'] === true || props['aria-invalid'] === 'true')}
      autoResize={autoResize}
      maxRows={maxRows}
      ref={ref}
      {...props}
    />
  );
}
