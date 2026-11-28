import type { ComponentPropsWithRef } from 'react';
import {
  Textarea as AppsSdkTextarea,
  type TextareaProps as AppsSdkTextareaProps,
} from '@openai/apps-sdk-ui/components/Textarea';

export type TextareaProps = Omit<ComponentPropsWithRef<'textarea'>, 'size'> & {
  variant?: AppsSdkTextareaProps['variant'];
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
  ...props
}: TextareaProps) {
  return <AppsSdkTextarea variant={variant} size={size} ref={ref} {...props} />;
}
