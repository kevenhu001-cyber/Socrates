import { Group, NativeSelect, Stack } from '@mantine/core';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import type { ReactNode } from 'react';
import { useLanguage } from '../../../../lib/language';
import SurfaceSlider from '../SurfaceSlider';
import { formatValue } from './valueFormat';
import styles from './simulationPlayback.module.css';

export default function SimulationPlayback({
  duration,
  time,
  playing,
  rate,
  eventTimes,
  disabled,
  eventsPending,
  compact,
  reset,
  onToggle,
  onSeek,
  onRate,
}: {
  duration: number;
  time: number;
  playing: boolean;
  rate: number;
  eventTimes: readonly number[];
  disabled: boolean;
  eventsPending: boolean;
  compact: boolean;
  reset?: ReactNode;
  onToggle: () => void;
  onSeek: (time: number) => void;
  onRate: (rate: number) => void;
}) {
  const t = useLanguage();
  const eventIndex = eventTimes.indexOf(time);
  const clock = (seconds: number, event = false) =>
    event || (seconds !== 0 && Number(seconds.toFixed(2)) === 0)
      ? formatValue(seconds, 6)
      : seconds.toFixed(2);
  return (
    <Stack gap="var(--sc-sp-2)" className={styles.timeline} data-compact={compact || undefined}>
      <Group gap="var(--sc-sp-2)" wrap="wrap">
        <Button
          type="button"
          color="primary"
          size="sm"
          aria-pressed={playing}
          disabled={disabled}
          onClick={onToggle}
        >
          {playing ? t({ en: 'Pause', zh: '暂停' }) : t({ en: 'Play', zh: '播放' })}
        </Button>
        {!compact && (
          <NativeSelect
            className={styles.rate}
            size="xs"
            aria-label={t({ en: 'Playback speed', zh: '播放速度' })}
            disabled={disabled}
            value={rate}
            onChange={(event) => onRate(Number(event.currentTarget.value))}
            data={['0.5', '1', '2', '4'].map((speed) => ({
              value: speed,
              label: `${speed}×`,
            }))}
          />
        )}
        {reset}
        {!compact && eventTimes.length > 0 && (
          <NativeSelect
            className={styles.event}
            size="xs"
            aria-label={t({ en: 'Jump to event', zh: '跳转到事件' })}
            disabled={disabled || eventsPending}
            value={eventIndex < 0 ? '' : String(eventIndex)}
            onChange={(event) => {
              if (event.currentTarget.value !== '')
                onSeek(eventTimes[Number(event.currentTarget.value)]!);
            }}
            data={[
              {
                value: '',
                label: t({ en: 'Jump to event', zh: '跳转到事件' }),
                disabled: true,
              },
              ...eventTimes.map((value, index) => ({
                value: String(index),
                label: t({
                  en: `Event ${index + 1} · ${clock(value, true)} s`,
                  zh: `事件 ${index + 1} · ${clock(value, true)} s`,
                }),
              })),
            ]}
          />
        )}
      </Group>
      <SurfaceSlider
        label={t({ en: 'Time', zh: '时间' })}
        readout={`${clock(time, eventIndex >= 0)} / ${clock(duration)} s`}
        min={0}
        max={duration}
        step={Math.min(0.1, duration / 20)}
        value={Math.min(time, duration)}
        marks={eventTimes.map((value) => ({ value }))}
        plainText
        continuous
        onChange={onSeek}
      />
    </Stack>
  );
}
