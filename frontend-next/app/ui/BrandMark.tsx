import styles from './brandMark.module.css';

export function BrandMark({
  size = 20,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={[styles.mark, className].filter(Boolean).join(' ')}
      style={{ width: size, height: size }}
      data-brand-mark
      aria-hidden="true"
    />
  );
}
