import { Tooltip } from '@heroui/react/tooltip';
import { useMediaQuery } from '@mantine/hooks';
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
  /* A tooltip explains a hover target. On touch it only covers the content
     the tap was meant to act on, and every wrapped control already carries
     its own accessible name. */
  const hover = useMediaQuery('(hover: hover) and (pointer: fine)', undefined, {
    getInitialValueInEffect: false,
  });
  if (!hover) return children;
  return (
    <Tooltip delay={350} isDisabled={disabled}>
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
