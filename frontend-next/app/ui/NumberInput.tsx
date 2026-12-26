import { NumberField } from '@heroui/react/number-field';
import { Label } from '@heroui/react/label';
import type { ReactNode } from 'react';

type Props = {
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
        <NumberField.Input onBlur={onBlur} />
        {!hideControls && <NumberField.IncrementButton />}
      </NumberField.Group>
    </NumberField>
  );
}
