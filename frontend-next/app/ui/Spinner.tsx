import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import styles from './spinner.module.css';

type SpinnerSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number;

export type SpinnerProps = {
  label?: string;
  size?: SpinnerSize;
  color?: string;
  className?: string;
  delayed?: boolean;
};

export function Spinner({ label, size = 'sm', color, className, delayed = true }: SpinnerProps) {
  const variant =
    size === 'xs' ? 'sm' : size === 'xl' ? 'lg' : typeof size === 'number' ? 'md' : size;
  const dimension =
    typeof size === 'number' ? size : size === 'xs' ? 12 : size === 'xl' ? 28 : undefined;
  return (
    <span
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={!label || undefined}
      data-slot="spinner"
      data-delayed={delayed || undefined}
      className={className ? `${styles.spinner} ${className}` : styles.spinner}
    >
      <HeroSpinner
        size={variant}
        color="current"
        aria-hidden
        style={{ width: dimension, height: dimension, color }}
      />
    </span>
  );
}
