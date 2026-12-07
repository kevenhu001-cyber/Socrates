import React from 'react';
import { Button } from '../ui/v3/button';
import { Tooltip } from '../ui/Tooltip';

/* The toolbar glyph button, shared by the toolbar row (`MessageToolbar.tsx`)
 * and its overflow trigger (`MessageOverflow.tsx`).
 *
 * The primitive carries the whole geometry through `--ui-*` tokens so the
 * transcript stylesheets no longer own `.msg-toolbar-btn` (ADR 0024:
 * structure in the component, geometry from tokens). The class stays on the
 * node because the state skins
 * (`.active`, `.is-speaking`, `.is-copied`), the phone paint layer guard
 * (`::before`, kept above the SDK Button's own layer), and the glyph
 * footprint remain product-owned. The tooltip is the shared `Tooltip`
 * (react/ui/Tooltip.tsx), which reads the same `aria-label`. */
const TOOL_BUTTON = [
  'msg-toolbar-btn relative inline-grid size-(--ui-control-sm) place-items-center',
  'rounded-[var(--ui-radius-control)] border-0 bg-transparent p-0',
  'text-muted-foreground cursor-pointer hover:bg-[var(--ui-bg-hover-ghost)] hover:text-foreground',
  'focus-visible:bg-[var(--ui-bg-hover-ghost)] focus-visible:text-foreground',
  'transition-colors duration-(--ui-duration-hover) active:bg-[var(--ui-press-tint)]',
].join(' ');

export interface ToolButtonProps extends Omit<React.ComponentProps<typeof Button>, 'aria-label'> {
  /** The accessible name. The shared tooltip shows the same string. */
  label: string;
}

/** Every toolbar control is the same primitive with the same geometry. */
function ToolButton({ label, className, children, ...rest }: ToolButtonProps) {
  return (
    <Tooltip label={label} side="top">
      <Button
        variant="ghost"
        size="icon-sm"
        className={className ? `${TOOL_BUTTON} ${className}` : TOOL_BUTTON}
        {...rest}
      >
        {children}
      </Button>
    </Tooltip>
  );
}

export { TOOL_BUTTON, ToolButton };
