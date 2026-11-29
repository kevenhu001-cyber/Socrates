import { LayoutGrid, List } from 'lucide-react';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { cn } from 'cn';

export interface PageTabItem<T extends string> {
  value: T;
  label: string;
}

/**
 * PageTabs — one segmented range-filter grammar backed by @openai/apps-sdk-ui
 * SegmentedControl so Library / Projects / Plugins / Scheduled share one pill.
 */
export function PageTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
}: {
  items: ReadonlyArray<PageTabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <SegmentedControl
      className={cn('ui-page-tabs', className)}
      data-slot="toggle-group"
      value={value}
      size="sm"
      pill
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

/** Compact icon-only sibling of PageTabs for grid/list directory views. */
export function PageViewToggle({
  value,
  onChange,
  ariaLabel,
  gridLabel,
  listLabel,
  className,
  gridI18nKey,
  listI18nKey,
}: {
  value: 'grid' | 'list';
  onChange: (value: 'grid' | 'list') => void;
  ariaLabel: string;
  gridLabel: string;
  listLabel: string;
  className?: string;
  gridI18nKey?: string;
  listI18nKey?: string;
}) {
  return (
    <SegmentedControl
      className={cn('ui-page-tabs ui-page-view-toggle', className)}
      data-slot="toggle-group"
      value={value}
      size="sm"
      pill
      aria-label={ariaLabel}
      onChange={(next) => {
        if (next === 'grid' || next === 'list') onChange(next);
      }}
    >
      <SegmentedControl.Option
        value="grid"
        aria-label={gridLabel}
        data-slot="toggle-group-item"
        data-i18n-aria={gridI18nKey}
      >
        <LayoutGrid aria-hidden="true" size={16} />
      </SegmentedControl.Option>
      <SegmentedControl.Option
        value="list"
        aria-label={listLabel}
        data-slot="toggle-group-item"
        data-i18n-aria={listI18nKey}
      >
        <List aria-hidden="true" size={16} />
      </SegmentedControl.Option>
    </SegmentedControl>
  );
}
