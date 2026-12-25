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
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <path
          opacity="0.2"
          d="M13.0375 8.0125c0-2.7875-2.25-5.0375-5.025-5.0375-2.7875 0-5.0375 2.25-5.0375 5.0375 0 2.775 2.25 5.025 5.0375 5.025 2.775 0 5.025-2.25 5.025-5.025zM14.325 8.0125c0 3.4875-2.825 6.3125-6.3125 6.3125-3.4875 0-6.3125-2.825-6.3125-6.3125 0-3.4875 2.825-6.3125 6.3125-6.3125 3.4875 0 6.3125 2.825 6.3125 6.3125z"
          fill="#8f8f8f"
        />
        <path
          d="M13.0375 8.0125c0-2.7875-2.25-5.0375-5.025-5.0375-0.3625 0-0.65-0.2875-0.65-0.6375 0-0.35 0.2875-0.6375 0.65-0.6375 3.4875 0 6.3125 2.825 6.3125 6.3125 0 0.35-0.2875 0.6375-0.6375 0.6375-0.3625 0-0.65-0.2875-0.65-0.6375z"
          fill="currentColor"
        />
      </svg>
    </span>
  );
}
