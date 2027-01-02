import { NumberField } from '@heroui/react/number-field';
import { Label } from '@heroui/react/label';
import type { ReactNode } from 'react';


function withinSteppingConstraints(
  value: number,
  min: number | undefined,
  max: number | undefined,
  step: number | undefined,
  allowDecimal: boolean,
) {
  if (min !== undefined && value < min) return false;
  if (max !== undefined && value > max) return false;
  if (!allowDecimal && !Number.isInteger(value)) return false;
  if (step === undefined || !Number.isFinite(step) || step <= 0) return true;
  const remainder = Math.abs((value - (min ?? 0)) % step);
  const distance = Math.min(remainder, step - remainder);
  return distance <= 1e-9 * Math.max(1, Math.abs(value), step);
}

type Props = {
  className?: string;
  variant?: 'primary' | 'secondary';
  label?: ReactNode;
  'aria-label'?: string;
  value: string | number;
  onChange: (value: string | number) => void;
  onBlur?: () => void;
  min?: number;
  max?: number;
  step?: number;
  allowDecimal?: boolean;
  hideControls?: boolean;
  disabled?: boolean;
  size?: string;
  w?: string | number;
};

export function NumberInput({
  className,
  variant,
  label,
  'aria-label': ariaLabel,
  value,
  onChange,
  onBlur,
  min,
  max,
  step,
  allowDecimal = true,
  hideControls,
  disabled,
  w,
}: Props) {
  const number = value === '' ? NaN : Number(value);
  return (
    <NumberField
      className={className}
      variant={variant}
      aria-label={ariaLabel}
      value={Number.isFinite(number) ? number : NaN}
      onChange={(next) => onChange(Number.isNaN(next) ? '' : next)}
      minValue={min}
      maxValue={max}
      step={step}
      isDisabled={disabled}
      style={{ width: w }}
      formatOptions={{ useGrouping: false, maximumFractionDigits: allowDecimal ? 12 : 0 }}
    >
      {label && <Label>{label}</Label>}
      <NumberField.Group>
        {!hideControls && <NumberField.DecrementButton />}
        <NumberField.Input
          onBlur={onBlur}
          onInput={(event) => {
            const raw = event.currentTarget.value;
            if (raw.trim() === '') {
              onChange('');
              return;
            }
            const next = Number(raw);
            if (
              Number.isFinite(next) &&
              withinSteppingConstraints(next, min, max, step, allowDecimal)
            )
              onChange(next);
          }}
        />
        {!hideControls && <NumberField.IncrementButton />}
      </NumberField.Group>
    </NumberField>
  );
}
