import { Typography } from '@heroui/react/typography';

import { Slider } from '@heroui/react/slider';
import { useEffect, useRef, type ReactNode } from 'react';
import { useLanguage } from '../../../lib/language';
import { RichText } from '../RichText';
import styles from '../chat.module.css';
import { formatSliderValue } from './simulation/valueFormat';

export default function SurfaceSlider({
  label,
  readout,
  readoutControl,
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
  readout: string;
  readoutControl?: ReactNode;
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
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.setAttribute('aria-valuetext', readout);
    input.setAttribute('aria-valuenow', String(value));
  }, [readout, value]);
  const tick = (entry: number) => formatSliderValue(entry, step);
  const ticks = marks ?? [
    { value: min, label: tick(min) },
    { value: min + (max - min) / 2, label: tick(min + (max - min) / 2) },
    { value: max, label: tick(max) },
  ];
  return (
    <div className={styles.surfaceControl} data-continuous={continuous || undefined}>
      <div
        className="flex flex-wrap"
        style={{ gap: 8, alignItems: 'baseline', justifyContent: 'space-between' }}
      >
        <Typography.Paragraph className={styles.surfaceControlLabel}>
          {plainText ? label : <RichText inline text={label} />}
        </Typography.Paragraph>
        {readoutControl ?? (
          <Typography.Paragraph className={styles.surfaceControlValue}>
            {plainText ? readout : <RichText inline text={readout} />}
          </Typography.Paragraph>
        )}
      </div>
      <Slider
        minValue={min}
        maxValue={max}
        step={step}
        value={value}
        aria-label={label || t({ en: 'Value', zh: '数值' })}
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
    </div>
  );
}
