import { Tooltip } from '@heroui/react/tooltip';
import type { ComponentProps, ReactElement } from 'react';
import { Focusable } from 'react-aria-components/Tooltip';

export function ActionHint({
  label,
  side = 'top',
  disabled,
  children,
}: Readonly<{
  label: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  disabled?: boolean;
  children: ReactElement;
}>) {
  if (disabled) return children;
  return (
    <Tooltip delay={350}>
      {typeof children.type === 'string' ? (
        <Focusable>{children as ComponentProps<typeof Focusable>['children']}</Focusable>
      ) : (
        children
      )}
      <Tooltip.Content
        placement={side as ComponentProps<typeof Tooltip.Content>['placement']}
        className="max-w-60"
      >
        {label}
      </Tooltip.Content>
    </Tooltip>
  );
}
