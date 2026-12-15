import { LoadingIndicator } from '@openai/apps-sdk-ui/components/Indicator';
import clsx from 'clsx';
import type { CSSProperties } from 'react';
import styles from './spinner.module.css';

/* The one busy indicator in the app. A bare Mantine Loader renders a roleless
   span, so an `aria-label` put on it is ignored by assistive tech; this wrapper
   owns both the semantics and the accessible name.
   https://ui.shadcn.com/docs/components/radix/spinner */

type SpinnerSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number;

export type SpinnerProps = {
  /** Localized status text. Omit only when adjacent visible text already
   *  names the pending state; then the indicator stays decorative. */
  label?: string;
  size?: SpinnerSize;
  /** Mantine color name or `currentColor` for a mark that owns its ink. */
  color?: string;
  className?: string;
  /** Hold the first paint briefly so fast operations never flash a spinner. */
  delayed?: boolean;
};

const sizes = { xs: 12, sm: 16, md: 20, lg: 24, xl: 28 } as const;

export function Spinner({
  label,
  size = 'sm',
  color,
  className,
  delayed = true,
}: Readonly<SpinnerProps>) {
  const pixels = typeof size === 'number' ? size : sizes[size];
  const style = {
    '--sc-spinner-size': `${pixels}px`,
    '--indicator-color': color ?? 'currentColor',
  } as CSSProperties;
  const glyph = (
    <LoadingIndicator size={pixels} strokeWidth={pixels <= 14 ? 1.5 : 2} aria-hidden="true" />
  );
  const slot = clsx(styles.spinner, className);
  if (!label) {
    return (
      <span aria-hidden className={slot} style={style} data-delayed={delayed || undefined}>
        {glyph}
      </span>
    );
  }
  return (
    <span
      role="status"
      aria-label={label}
      className={slot}
      style={style}
      data-delayed={delayed || undefined}
    >
      {glyph}
    </span>
  );
}
