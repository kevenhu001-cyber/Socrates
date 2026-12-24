import { Box, Group, Slider, Text, type SliderProps } from '@mantine/core';
import type { ReactNode } from 'react';
import { useLanguage } from '../../../lib/language';
import { RichText } from '../RichText';
import styles from '../chat.module.css';
import { formatSliderValue, sliderPrecision } from './simulation/valueFormat';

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
  marks?: SliderProps['marks'];
  continuous?: boolean;
}>) {
  const t = useLanguage();
  const tick = (entry: number) => formatSliderValue(entry, step);
  return (
    <Box className={styles.surfaceControl} data-continuous={continuous || undefined}>
      <Group justify="space-between" gap={8} align="baseline">
        <Text className={styles.surfaceControlLabel}>
          {plainText ? label : <RichText inline text={label} />}
        </Text>
        {readoutControl ?? (
          <Text className={styles.surfaceControlValue}>
            {plainText ? readout : <RichText inline text={readout} />}
          </Text>
        )}
      </Group>
      <Slider
        min={min}
        max={max}
        step={step}
        value={value}
        precision={sliderPrecision(min, max, step)}
        radius="xl"
        label={null}
        marks={
          marks ?? [
            {
              value: min,
              label: <span className={styles.sliderMarkStart}>{tick(min)}</span>,
            },
            { value: min + (max - min) / 2, label: tick(min + (max - min) / 2) },
            {
              value: max,
              label: <span className={styles.sliderMarkEnd}>{tick(max)}</span>,
            },
          ]
        }
        thumbLabel={label || t({ en: 'Value', zh: '数值' })}
        thumbValueText={readout}
        onChange={onChange}
      />
    </Box>
  );
}
