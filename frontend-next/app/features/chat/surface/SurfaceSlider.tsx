import { Typography } from '@heroui/react/typography';

import { Slider } from '@heroui/react/slider';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLanguage } from '../../../lib/language';
import { RichText } from '../RichText';
import styles from '../chat.module.css';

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
  const rowRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLDivElement>(null);
  const [stacked, setStacked] = useState(false);
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.setAttribute('aria-valuetext', readout);
    input.setAttribute('aria-valuenow', String(value));
  }, [readout, value]);

  /* Match the reference learning control: label, compact value and slider
     share one row until the measured label would squeeze the track below
     96px, then the track takes the next row. Measure clones because the
     grid's fitted tracks otherwise report their constrained width. */
  useLayoutEffect(() => {
    const row = rowRef.current;
    const labelNode = labelRef.current;
    const readoutNode = readoutRef.current;
    if (!row || !labelNode || !readoutNode) return;
    const naturalWidth = (node: HTMLElement) => {
      const clone = node.cloneNode(true) as HTMLElement;
      Object.assign(clone.style, {
        inset: '0 auto auto 0',
        maxWidth: 'none',
        position: 'absolute',
        visibility: 'hidden',
        whiteSpace: 'nowrap',
        width: 'max-content',
      });
      row.appendChild(clone);
      const width = Math.ceil(clone.getBoundingClientRect().width);
      clone.remove();
      return width;
    };
    const measure = () => {
      const required = naturalWidth(labelNode) + naturalWidth(readoutNode) + 2 * 12 + 96;
      setStacked((current) => {
        const next = required > row.clientWidth + 1;
        return current === next ? current : next;
      });
    };
    measure();
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(row);
    resizeObserver.observe(labelNode);
    resizeObserver.observe(readoutNode);
    document.fonts?.addEventListener('loadingdone', measure);
    return () => {
      resizeObserver.disconnect();
      document.fonts?.removeEventListener('loadingdone', measure);
    };
  }, [label, readout, readoutControl]);
  const ticks = marks ?? [];
  return (
    <div className={styles.surfaceControl} data-continuous={continuous || undefined}>
      <div className={styles.surfaceControlRow} data-stacked={stacked || undefined} ref={rowRef}>
        <div className={styles.surfaceControlLabelBox} ref={labelRef}>
          <Typography.Paragraph className={styles.surfaceControlLabel}>
            {plainText ? label : <RichText inline text={label} />}
          </Typography.Paragraph>
        </div>
        <div className={styles.surfaceControlReadout} ref={readoutRef}>
          {readoutControl ?? (
            <Typography.Paragraph className={styles.surfaceControlValue}>
              {plainText ? readout : <RichText inline text={readout} />}
            </Typography.Paragraph>
          )}
        </div>
        <div className={styles.surfaceControlSliderLine}>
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
      </div>
    </div>
  );
}
