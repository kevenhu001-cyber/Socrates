import type { ComponentProps } from 'react';
import { cn } from 'cn';
import { GroupCard } from '../ui/page/GroupCard';

/**
 * SettingsGroup — one continuous group card of related preference rows.
 * Rows own their accessible control; the card owns the surface and radius.
 */
export function SettingsGroup({ className, children, ...props }: ComponentProps<'div'>) {
  return (
    <GroupCard className={cn('settings-preference-fields', className)} data-settings-group="" {...props}>
      {children}
    </GroupCard>
  );
}
