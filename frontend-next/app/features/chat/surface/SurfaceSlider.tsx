import { Typography } from '@heroui/react/typography';

import { Slider } from '@heroui/react/slider';
import { useEffect, useRef, type ReactNode } from 'react';
import { useLanguage } from '../../../lib/language';
import { RichText } from '../RichText';
import SurfaceNumberInput from './SurfaceNumberInput';
import { formatSliderValue } from './simulation/valueFormat';
import styles from '../chat.module.css';

export default function SurfaceSlider({
  label,
  readout: display,
  unit,
  input = 'stepped',
  min,
  max,
  step,
  value,
  onChange,
  marks,
  plainText = false,
  continuous = marks?.length === 0,
}: Readonly<{
  label: string;
  /** A custom readout (e.g. a time counter) replaces the editable value. */
  readout?: string;
  unit?: string;
  input?: 'stepped' | 'continuous';
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
  plainText?: boolean;
  marks?: readonly { value: number; label?: ReactNode }[];
  continuous?: boolean;
}>) {
  const t = useLanguage();
  const name = label || t({ en: 'Value', zh: '数值' });
  const readout = display || [formatSliderValue(value, step), unit].filter(Boolean).join(' ');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.setAttribute('aria-valuetext', readout);
    input.setAttribute('aria-valuenow', String(value));
  }, [readout, value]);

  const ticks = marks ?? [];
  return (
    <div className={styles.surfaceControl} data-continuous={continuous || undefined}>
      <div className={styles.surfaceControlRow}>
        <div className={styles.surfaceControlLabelBox}>
          <Typography.Paragraph className={styles.surfaceControlLabel}>
            {plainText ? label : <RichText inline text={label} />}
          </Typography.Paragraph>
        </div>
        <div className={styles.surfaceControlReadout}>
          {display || min >= max ? (
            <Typography.Paragraph className={styles.surfaceControlValue}>
              {plainText ? readout : <RichText inline text={readout} />}
            </Typography.Paragraph>
          ) : (
            <SurfaceNumberInput
              label={name}
              unit={unit}
              min={min}
              max={max}
              step={input === 'stepped' ? step : undefined}
              value={value}
              onCommit={onChange}
            />
          )}
        </div>
        <div className={styles.surfaceControlSliderLine}>
          <Slider
            minValue={min}
            maxValue={max}
            step={step}
            value={value}
            aria-label={name}
            onChange={(next) => {
              if (typeof next === 'number') onChange(next);
            }}
          >
            <Slider.Track>
              <Slider.Fill />
              <Slider.Thumb inputRef={inputRef} aria-valuetext={readout} />
            </Slider.Track>
            {ticks.length > 0 && (
              <Slider.Marks>
                {ticks.map((mark) => (
                  <Slider.Mark key={mark.value} value={mark.value}>
                    {mark.label}
                  </Slider.Mark>
                ))}
              </Slider.Marks>
            )}
          </Slider>
          {!marks && !continuous && min < max && (
            <div className={styles.surfaceControlBounds} aria-hidden="true" dir="ltr">
              <span>{min}</span>
              <span>{max}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
