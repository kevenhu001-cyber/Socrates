import { Typography } from '@heroui/react/typography';

import { useEffect, useMemo, useState } from 'react';
import type { EChartsType } from 'echarts';
import { useLanguage } from '../../../lib/language';
import figureStyles from '../figureContent.module.css';
import { colorFor, type FunctionPlot } from './options';
import { chartPalette } from './themeColors';

const NUMBER_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

/**
 * Inline evaluate-at-x strip under a function chart. Evaluators come from the
 * same normalization pass that drew the series, so names, colours and domains
 * agree with what is on screen; typing never re-samples — only the entered
 * exact x is evaluated.
 */
export function FunctionReadout({
  chart,
  dark,
  normalized,
}: Readonly<{
  chart: EChartsType;
  dark: boolean;
  normalized: FunctionPlot;
}>) {
  const t = useLanguage();
  const [raw, setRaw] = useState('');
  const [dots, setDots] = useState<Array<{ left: number; top: number; color: string }>>([]);
  const colors = useMemo(() => chartPalette(dark), [dark]);

  const trimmed = raw.trim();
  const valid = trimmed !== '' && NUMBER_PATTERN.test(trimmed) && Number.isFinite(Number(trimmed));
  const x = valid ? Number(trimmed) : NaN;

  const rows = useMemo(
    () =>
      normalized.series.map((item, index) => {
        const color = colorFor(item.role, index, colors);
        if (!valid)
          return { name: item.name, color, state: 'idle' as const, text: '', y: undefined };
        if (item.authoredDomain && (x < item.authoredDomain[0] || x > item.authoredDomain[1]))
          return {
            name: item.name,
            color,
            state: 'outside' as const,
            text: t({ en: 'Outside domain', zh: '超出定义域' }),
            y: undefined,
          };
        let y: number;
        try {
          y = item.evaluator(x);
        } catch {
          y = NaN;
        }
        return Number.isFinite(y)
          ? {
              name: item.name,
              color,
              state: 'value' as const,
              text: String(Number(y.toPrecision(12))),
              y,
            }
          : {
              name: item.name,
              color,
              state: 'undefined' as const,
              text: t({ en: 'Undefined', zh: '无定义' }),
              y: undefined,
            };
      }),
    [normalized, valid, x, colors, t],
  );

  /* Tap-to-set: only taps inside the grid become x values, so legend clicks
     and axis drags never clobber the draft. */
  useEffect(() => {
    const zr = chart.getZr();
    const onTap = (event: { offsetX: number; offsetY: number }) => {
      if (chart.isDisposed()) return;
      const pixel = [event.offsetX, event.offsetY];
      if (!chart.containPixel({ gridIndex: 0 }, pixel)) return;
      const point = chart.convertFromPixel({ gridIndex: 0 }, pixel);
      const xv = Array.isArray(point) ? point[0] : NaN;
      if (Number.isFinite(xv)) setRaw(String(Number(xv.toPrecision(9))));
    };
    zr.on('click', onTap);
    return () => {
      zr.off('click', onTap);
    };
  }, [chart]);

  /* Marker dots are React siblings positioned over the grid — nothing is
     injected into the ECharts DOM. They recompute after every render pass
     (spec change, resize) and after inside-zoom pans. */
  useEffect(() => {
    const place = () => {
      if (chart.isDisposed() || !valid) {
        setDots((current) => (current.length ? [] : current));
        return;
      }
      const next: Array<{ left: number; top: number; color: string }> = [];
      rows.forEach((row) => {
        if (row.state !== 'value' || row.y === undefined) return;
        const pixel = chart.convertToPixel({ gridIndex: 0 }, [x, row.y]);
        if (
          Array.isArray(pixel) &&
          Number.isFinite(pixel[0]) &&
          Number.isFinite(pixel[1]) &&
          chart.containPixel({ gridIndex: 0 }, pixel)
        )
          next.push({ left: pixel[0], top: pixel[1], color: row.color });
      });
      /* 'finished' fires on every animation frame; identical positions must
         not schedule a re-render. */
      setDots((current) =>
        current.length === next.length &&
        current.every(
          (dot, i) =>
            dot.left === next[i].left && dot.top === next[i].top && dot.color === next[i].color,
        )
          ? current
          : next,
      );
    };
    place();
    chart.on('finished', place);
    chart.on('datazoom', place);
    return () => {
      chart.off('finished', place);
      chart.off('datazoom', place);
    };
  }, [chart, valid, x, rows]);

  return (
    <>
      {dots.map((dot, index) => (
        <span
          key={index}
          aria-hidden
          className={figureStyles.chartProbeDot}
          style={{ left: dot.left, top: dot.top, background: dot.color }}
        />
      ))}
      <div className={figureStyles.functionReadout}>
        <label className={figureStyles.functionReadoutField}>
          <span aria-hidden className={figureStyles.functionReadoutEquals}>
            x =
          </span>
          <input
            className={figureStyles.functionReadoutEntry}
            aria-label={t({ en: 'Evaluate at x', zh: '输入 x 求值' })}
            value={raw}
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setRaw(event.currentTarget.value)}
            aria-invalid={trimmed !== '' && !valid}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                setRaw('');
              }
              /* Enter is a no-op here — stop it reaching a wrapping composer. */
              if (event.key === 'Enter') {
                event.preventDefault();
                event.stopPropagation();
              }
            }}
          />
        </label>
        <div className={figureStyles.functionReadoutValues} aria-live="polite">
          {trimmed === '' && (
            <Typography.Paragraph size="xs" color="muted">
              {t({ en: 'Or tap the plot', zh: '也可点按曲线图' })}
            </Typography.Paragraph>
          )}
          {trimmed !== '' && !valid && (
            <Typography.Paragraph size="xs" color="muted">
              {t({ en: 'Enter a valid number', zh: '请输入有效数字' })}
            </Typography.Paragraph>
          )}
          {valid &&
            rows.map((row, index) => (
              <span key={`${index}-${row.name}`} className={figureStyles.functionReadoutItem}>
                <span
                  aria-hidden
                  className={figureStyles.functionReadoutDot}
                  style={{ background: row.color }}
                />
                <span className={figureStyles.functionReadoutName}>{row.name}</span>
                <span
                  className={
                    row.state === 'value'
                      ? figureStyles.functionReadoutValue
                      : figureStyles.functionReadoutMuted
                  }
                >
                  {row.text}
                </span>
              </span>
            ))}
        </div>
      </div>
    </>
  );
}
