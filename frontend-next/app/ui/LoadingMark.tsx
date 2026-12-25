import clsx from 'clsx';
import { brandMarkMaskUrl, BrandMark } from './BrandMark';
import styles from './loadingMark.module.css';

/** Startup/route loading mark: the brand silhouette with the reference
 *  diagonal shimmer sweep (2.2s, cubic-bezier(.4, 0, .2, 1)). */
export function LoadingMark({
  size = 56,
  label,
  className,
}: Readonly<{
  size?: number;
  label?: string;
  className?: string;
}>) {
  return (
    <span
      role={label ? 'status' : undefined}
      aria-label={label || undefined}
      aria-hidden={!label || undefined}
      data-slot="loading-mark"
      className={clsx(styles.mark, className)}
      style={{ width: size, height: size }}
    >
      <BrandMark size={size} className={styles.base} />
      <span
        className={styles.shimmer}
        style={{ maskImage: brandMarkMaskUrl, WebkitMaskImage: brandMarkMaskUrl }}
        aria-hidden
      />
    </span>
  );
}
