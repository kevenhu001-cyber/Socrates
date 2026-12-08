import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { cn } from 'cn';

export interface QuietSegmentItem<T extends string> {
  value: T;
  label: string;
}

/**
 * The shared quiet segmented control: a tonal track with a raised thumb.
 * Selected state is carried by the thumb and ink, never by an accent fill.
 */
export function QuietSegmented<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
  pill = true,
}: {
  items: ReadonlyArray<QuietSegmentItem<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
  pill?: boolean;
}) {
  return (
    <SegmentedControl
      className={cn('ui-quiet-segmented', className)}
      data-slot="toggle-group"
      value={value}
      size="sm"
      pill={pill}
      aria-label={ariaLabel}
      onChange={(next) => {
        if (next) onChange(next as T);
      }}
    >
      {items.map((item) => (
        <SegmentedControl.Option key={item.value} value={item.value} data-slot="toggle-group-item">
          {item.label}
        </SegmentedControl.Option>
      ))}
    </SegmentedControl>
  );
}
