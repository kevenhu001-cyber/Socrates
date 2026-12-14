import { Loader } from '@mantine/core';
import clsx from 'clsx';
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
};

export function Spinner({ label, size = 'sm', color, className }: Readonly<SpinnerProps>) {
  const glyph = <Loader size={size} color={color} aria-hidden />;
  if (!label) {
    return <span aria-hidden className={clsx(styles.spinner, className)}>{glyph}</span>;
  }
  return <span role="status" aria-label={label} className={clsx(styles.spinner, className)}>{glyph}</span>;
}
