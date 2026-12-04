import type { AriaAttributes } from 'react';
import {
  Checkbox as AppsSdkCheckbox,
  type CheckboxProps as AppsSdkCheckboxProps,
} from '@openai/apps-sdk-ui/components/Checkbox';

export type CheckboxProps = Omit<AppsSdkCheckboxProps, 'checked'> &
  AriaAttributes & {
    checked?: boolean | 'indeterminate';
    indeterminate?: boolean;
    'data-field'?: string;
  };

export function Checkbox({ checked, indeterminate, ...rest }: CheckboxProps) {
  const resolvedChecked = indeterminate ? 'indeterminate' : checked;
  return <AppsSdkCheckbox data-slot="checkbox" checked={resolvedChecked} {...rest} />;
}
