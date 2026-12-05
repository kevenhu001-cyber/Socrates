import type { ReactNode } from 'react';
import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';

interface ToolRunTriggerProps {
  className?: string;
  testId: string;
  label: string;
  bodyId?: string;
  open?: boolean;
  onToggle?: () => void;
  inline?: boolean;
  children: ReactNode;
}

/** One accessible trigger grammar for calls and groups; static rows never
 * pretend to be buttons. */
export function ToolRunTrigger({
  className = '',
  testId,
  label,
  bodyId,
  open,
  onToggle,
  inline,
  children,
}: ToolRunTriggerProps) {
  const classes = `tool-run-trigger ${className}`.trim();
  if (!onToggle || !bodyId) {
    return (
      <div className={classes} data-testid={testId} title={label}>
        {children}
      </div>
    );
  }
  return (
    <Button
      variant="surface"
      type="button"
      className={classes}
      data-testid={testId}
      title={label}
      aria-expanded={Boolean(open)}
      aria-controls={bodyId}
      onClick={onToggle}
    >
      {children}
      <Icon
        name={inline ? 'chevronRight' : 'chevronDown'}
        size={inline ? 14 : 16}
        className={`tool-run-chevron${inline ? ' inline-tool-chevron' : ''}`}
      />
    </Button>
  );
}
