import type { ComponentPropsWithRef, ReactNode } from 'react';
import {
  Input as AppsSdkInput,
  type InputProps as AppsSdkInputProps,
} from '@openai/apps-sdk-ui/components/Input';

export type InputProps = Omit<ComponentPropsWithRef<'input'>, 'size'> & {
  variant?: AppsSdkInputProps['variant'];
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
  ...props
}: InputProps) {
  if (type === 'file' || hidden) {
    return <input data-slot="input" type={type} hidden={hidden} ref={ref} {...props} />;
  }
  return (
    <AppsSdkInput
      data-slot="input"
      type={type}
      variant={variant}
      size={size}
      ref={ref}
      {...props}
    />
  );
}
