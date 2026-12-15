import { Tooltip } from '@openai/apps-sdk-ui/components/Tooltip';
import type { ReactElement } from 'react';
import styles from './actionHint.module.css';

/** Keep the trigger's accessible name on the control. The hint is only visual context. */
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
  return (
    <Tooltip
      content={label}
      compact
      side={side}
      sideOffset={7}
      openDelay={350}
      maxWidth={240}
      forceOpen={disabled ? false : undefined}
      contentClassName={styles.hint}
    >
      {children}
    </Tooltip>
  );
}
