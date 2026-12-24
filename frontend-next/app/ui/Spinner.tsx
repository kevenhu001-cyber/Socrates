import clsx from 'clsx';
import type { CSSProperties } from 'react';
import styles from './spinner.module.css';

/* The one busy indicator in the app. The animation is SpinKit's "Fold"
   loader by Tobias Ahlin (MIT, https://github.com/tobiasahlin/SpinKit),
   used verbatim so we do not ship another bespoke loading mark. The wrapper
   keeps the shared status role and accessible name contract.

   https://ui.shadcn.com/docs/components/radix/spinner */

type SpinnerSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number;

export type SpinnerProps = {
  /** Localized status text. Omit only when adjacent visible text already
   *  names the pending state; then the indicator stays decorative. */
  label?: string;
  size?: SpinnerSize;
  /** CSS color value for the loader; defaults to the surrounding text ink. */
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
    '--sk-size': `${pixels}px`,
    '--sk-color': color ?? 'currentColor',
    width: pixels,
    height: pixels,
  } as CSSProperties;
  const glyph = (
    <span className={styles.fold} aria-hidden="true">
      <span className={styles.cube} />
      <span className={styles.cube} />
      <span className={styles.cube} />
      <span className={styles.cube} />
    </span>
  );
  const slot = clsx(styles.spinner, className);
  if (!label) {
    return (
      <span
        aria-hidden
        data-slot="spinner"
        className={slot}
        style={style}
        data-delayed={delayed || undefined}
      >
        {glyph}
      </span>
    );
  }
  return (
    <span
      role="status"
      aria-label={label}
      data-slot="spinner"
      className={slot}
      style={style}
      data-delayed={delayed || undefined}
    >
      {glyph}
    </span>
  );
}
