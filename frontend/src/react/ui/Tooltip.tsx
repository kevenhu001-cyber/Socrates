import { cloneElement, type ReactElement } from 'react';
import { cn } from 'cn';

/** Where the bubble sits relative to its host. */
export type TooltipSide = 'top' | 'right';

/**
 * Class hooks for the shared tooltip (styles/components/tooltip.css).
 * Use this directly where the host cannot take a React wrapper, such as a
 * react-native-web row styled through `webClass` (SidebarNavButton).
 */
export function tooltipClass(side: TooltipSide = 'top'): string {
  return `ui-tooltip ui-tooltip-${side}`;
}

type TooltipHost = ReactElement<{ className?: string; 'aria-label'?: string }>;

export interface TooltipProps {
  /** Shown in the bubble and written as the host's accessible name. */
  label: string;
  side?: TooltipSide;
  children: TooltipHost;
}

/**
 * The one shared tooltip for icon-only controls. It decorates its single
 * child instead of adding DOM: the label becomes the child's `aria-label`
 * and the bubble is that element's `::after`, so the visible text and the
 * accessible name stay the same string. The host must be positioned
 * (`relative`).
 */
export function Tooltip({ label, side = 'top', children }: TooltipProps) {
  return cloneElement(children, {
    'aria-label': label,
    className: cn(children.props.className, tooltipClass(side)),
  });
}
