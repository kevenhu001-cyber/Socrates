import type { ReactNode } from 'react';
import { cn } from 'cn';
import { GroupRow } from '../ui/page/GroupRow';
import { Label } from '../ui/v3/form';

export interface SettingsRowProps {
  htmlFor?: string;
  labelId?: string;
  label: ReactNode;
  labelClassName?: string;
  description?: ReactNode;
  leading?: ReactNode;
  control: ReactNode;
  className?: string;
}

/**
 * SettingsRow — the canonical settings atom. It is the shared GroupRow with
 * a label that can be associated with a form control; geometry, surface and
 * divider treatment live in the grouped-inset layer.
 */
export function SettingsRow({
  htmlFor,
  labelId,
  label,
  labelClassName,
  description,
  leading,
  control,
  className,
}: Readonly<SettingsRowProps>) {
  const title = htmlFor ? (
    <Label htmlFor={htmlFor} id={labelId} className={cn('ui-group-row-title', labelClassName)}>
      {label}
    </Label>
  ) : (
    <span id={labelId} className={cn('ui-group-row-title', labelClassName)}>
      {label}
    </span>
  );

  return (
    <GroupRow
      title={title}
      description={description}
      leading={leading}
      control={control}
      className={className}
    />
  );
}
