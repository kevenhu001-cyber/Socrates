import type { ComponentProps } from 'react';
import { cn } from 'cn';
import { FieldGroup } from '../ui/v3/form';

/**
 * SettingsGroup — a continuous group of related preference rows.
 * The settings surface owns responsive paint; FieldGroup retains its form
 * layout contract and each SettingsRow owns its accessible control.
 */
export function SettingsGroup({ className, ...props }: ComponentProps<typeof FieldGroup>) {
  return (
    <FieldGroup
      {...props}
      className={cn('settings-preference-fields', className)}
      data-settings-group=""
    />
  );
}
