import { Button } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';
import type { ComponentProps, ReactNode } from 'react';
import { SegmentedControl } from '../../../ui/ChoiceControls';
import { IconButton } from '../../../ui/IconButton';
import styles from '../chat.module.css';

/** Rendering adapters supply content and state. These compositions own the
 * density, accessible names and anatomy shared by interactive answers. */
export function SurfaceSegments({
  label,
  options,
  ...control
}: Readonly<{
  'aria-label': string;
  label?: ReactNode;
  options: readonly { value: string; label: ReactNode }[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  block?: boolean;
}>) {
  const choices = (
    <SegmentedControl {...control} size="sm" className={styles.surfaceSegments}>
      {options.map((option) => (
        <SegmentedControl.Option key={option.value} value={option.value}>
          {option.label}
        </SegmentedControl.Option>
      ))}
    </SegmentedControl>
  );
  return label ? (
    <div className={styles.surfaceChoice}>
      <span className={styles.surfaceControlLabel}>{label}</span>
      {choices}
    </div>
  ) : (
    choices
  );
}

export function SurfaceAction({
  size = 'sm',
  variant = 'tertiary',
  ...props
}: Omit<ComponentProps<typeof Button>, 'className' | 'isIconOnly'>) {
  // Authored large actions and outlines need their full HeroUI box.
  return (
    <Button
      {...props}
      size={size}
      variant={variant}
      className={
        size === 'sm' && variant !== 'outline' ? styles.surfaceAction : styles.surfaceAuthoredAction
      }
    />
  );
}

export function SurfaceIconAction({
  label,
  ...props
}: Pick<
  ComponentProps<typeof IconButton>,
  'label' | 'children' | 'onPress' | 'isDisabled' | 'aria-expanded'
>) {
  return (
    <IconButton
      {...props}
      compact
      label={label}
      className={styles.surfaceIconAction}
      render={(attributes) => <button {...attributes} title={label} />}
    />
  );
}

export function SurfaceMetric({
  label,
  value,
  unit,
  highlight,
  children,
}: Readonly<{
  label?: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  highlight?: boolean;
  children?: ReactNode;
}>) {
  return (
    <div className={styles.surfaceMetric}>
      {label && (
        <Typography.Paragraph className={styles.surfaceMetricLabel}>{label}</Typography.Paragraph>
      )}
      <Typography.Paragraph
        className={styles.surfaceMetricValue}
        data-highlight={highlight || undefined}
      >
        {value}
        {unit && <span className={styles.surfaceMetricUnit}> {unit}</span>}
      </Typography.Paragraph>
      {children}
    </div>
  );
}
