import clsx from 'clsx';
import styles from './spinner.module.css';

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
  return (
    <span
      role={label ? 'status' : undefined}
      aria-label={label || undefined}
      aria-hidden={!label || undefined}
      data-slot="spinner"
      className={clsx(styles.spinner, className)}
      style={{ width: pixels, height: pixels, color }}
      data-delayed={delayed || undefined}
    >
      <svg
        width="100%"
        height="100%"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9.5" opacity="0.18" />
        <circle
          className={styles.arc}
          cx="12"
          cy="12"
          r="9.5"
          strokeDasharray="21 40"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
