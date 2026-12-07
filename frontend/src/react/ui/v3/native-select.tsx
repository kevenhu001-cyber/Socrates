import { Icon } from '../../icons/Icon';
import type { ComponentPropsWithRef } from 'react';
import { cn } from 'cn';

export type NativeSelectProps = Omit<ComponentPropsWithRef<'select'>, 'size'> & {
  size?: 'sm' | 'default';
};

export function NativeSelect({ className, size = 'default', ...props }: NativeSelectProps) {
  return (
    <div
      className="group/native-select relative min-w-0 w-fit has-[select:disabled]:opacity-50"
      data-slot="native-select-wrapper"
      data-size={size}
    >
      <select
        data-slot="native-select"
        data-size={size}
        className={cn(
          'h-(--ui-control-desktop) w-full min-w-0 appearance-none rounded-lg border border-border bg-transparent py-1 pr-8 pl-2.5 text-sm transition-colors select-none focus-visible:border-ring disabled:pointer-events-none disabled:cursor-not-allowed aria-invalid:border-destructive data-[size=sm]:h-(--ui-control-sm) data-[size=sm]:rounded-md data-[size=sm]:py-0.5',
          className,
        )}
        {...props}
      />
      <Icon
        name="chevronDown"
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground select-none"
        aria-hidden="true"
        data-slot="native-select-icon"
      />
    </div>
  );
}

export function NativeSelectOption({ className, ...props }: ComponentPropsWithRef<'option'>) {
  return (
    <option
      data-slot="native-select-option"
      className={cn('bg-[Canvas] text-[CanvasText]', className)}
      {...props}
    />
  );
}

export function NativeSelectOptGroup({ className, ...props }: ComponentPropsWithRef<'optgroup'>) {
  return (
    <optgroup
      data-slot="native-select-optgroup"
      className={cn('bg-[Canvas] text-[CanvasText]', className)}
      {...props}
    />
  );
}
