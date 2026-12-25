import styles from './brandMark.module.css';

const upperLobe =
  'M54.0 9.3C77.1 28.0 34.9 49.4 29.2 64.8C28.5 66.6 27.3 67.8 25.4 67.4A33.2 33.2 0 1 1 54.0 9.3Z';
const lowerLobe =
  'M46.0 90.7C22.9 72.0 65.1 50.6 70.8 35.2C71.5 33.4 72.7 32.2 74.6 32.6A33.2 33.2 0 1 1 46.0 90.7Z';

const markMaskSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="black" d="${upperLobe}"/><path fill="black" d="${lowerLobe}"/></svg>`;

export const brandMarkMaskUrl = `url("data:image/svg+xml,${encodeURIComponent(markMaskSvg)}")`;

export function BrandMark({
  size = 20,
  className,
}: {
  size?: number;
  className?: string;
}) {
  const classes = [styles.mark, className ?? ''].filter(Boolean).join(' ');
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
