import styles from './brandMark.module.css';

const upperLobe =
  'M54.0 9.3C77.1 28.0 34.9 49.4 29.2 64.8C28.5 66.6 27.3 67.8 25.4 67.4A33.2 33.2 0 1 1 54.0 9.3Z';
const lowerLobe =
  'M46.0 90.7C22.9 72.0 65.1 50.6 70.8 35.2C71.5 33.4 72.7 32.2 74.6 32.6A33.2 33.2 0 1 1 46.0 90.7Z';

export function BrandMark({
  size = 20,
  animated = false,
  className,
}: {
  size?: number;
  animated?: boolean;
  className?: string;
}) {
  const classes = [styles.mark, animated ? styles.animated : '', className ?? '']
    .filter(Boolean)
    .join(' ');
  return (
    <svg
      className={classes}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden
      focusable="false"
    >
      <path fill="currentColor" d={upperLobe} />
      <path fill="currentColor" d={lowerLobe} />
    </svg>
  );
}

/** The app's Spinner: Socrates turns its own mark rather than a generic ring. */
export function BrandLoading({
  size = 28,
  label,
  delayed = false,
  className,
}: {
  size?: number;
  label: string;
  delayed?: boolean;
  className?: string;
}) {
  const classes = [styles.loading, className ?? ''].filter(Boolean).join(' ');
  return (
    <span
      className={classes}
      data-slot="spinner"
      role="status"
      aria-label={label}
      data-delayed={delayed || undefined}
    >
      <BrandMark size={size} animated />
    </span>
  );
}
