import { Typography } from '@heroui/react/typography';
import { Table } from '@heroui/react/table';
import { useResolvedAppearance } from '../../../../lib/display';
import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { useLanguage } from '../../../../lib/language';
import { RichText } from '../../RichText';
import type { Scan2DPoint } from './protocol';
import { heatColor, heatLegendStops, heatLegendTicks, heatmapScale } from './scanMath';
import styles from './simulationExperiment.module.css';
import { formatValue } from './valueFormat';

function nearestIndex(values: readonly number[], target: number | undefined) {
  if (!values.length) return 0;
  if (target === undefined || !Number.isFinite(target)) return Math.floor((values.length - 1) / 2);
  let best = 0;
  let distance = Math.abs(values[0]! - target);
  for (let index = 1; index < values.length; index++) {
    const next = Math.abs(values[index]! - target);
    if (next < distance) {
      best = index;
      distance = next;
    }
  }
  return best;
}

export default function ParameterHeatmap({
  xs,
  ys,
  points,
  xLabel,
  yLabel,
  xName = xLabel,
  yName = yLabel,
  metricLabel,
  metricUnit,
  requestedTime,
  current,
}: {
  xs: number[];
  ys: number[];
  points: Scan2DPoint[];
  xLabel: string;
  yLabel: string;
  xName?: string;
  yName?: string;
  metricLabel: string;
  metricUnit?: string;
  requestedTime: number;
  current?: { x: number; y: number };
}) {
  const t = useLanguage();
  const dark = useResolvedAppearance() === 'dark';
  const gridRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(() => ({
    xi: nearestIndex(xs, current?.x),
    yi: nearestIndex(ys, current?.y),
  }));
  const [hovered, setHovered] = useState<{ xi: number; yi: number } | null>(null);

  const grid = useMemo(() => {
    const byPoint = new Map<string, Scan2DPoint>();
    for (const point of points) byPoint.set(`${point.x}|${point.y}`, point);
    return ys.map((y) => xs.map((x) => byPoint.get(`${x}|${y}`)));
  }, [points, xs, ys]);
  const scale = useMemo(() => heatmapScale(points.map(({ value }) => value)), [points]);
  const hasMissing = grid.some((row) => row.some((cell) => !cell || cell.value == null));
  const active = hovered ?? selected;
  const activeCell = grid[active.yi]?.[active.xi];
  const activeX = xs[active.xi];
  const activeY = ys[active.yi];
  const unitText = metricUnit ? ` ${metricUnit}` : '';
  const color = (value: number | null | undefined) =>
    scale && value != null && Number.isFinite(value) ? heatColor(value, scale, dark) : undefined;
  const resultFor = (cell: Scan2DPoint | undefined) => {
    if (!cell) return t({ en: 'No result', zh: '无结果' });
    if (cell.value == null || !Number.isFinite(cell.value))
      return cell.note
        ? `${t({ en: 'No result', zh: '无结果' })}: ${cell.note}`
        : t({ en: 'No result', zh: '无结果' });
    const time =
      cell.time !== requestedTime
        ? t({
            en: `; reached ${formatValue(cell.time, 6)} s`,
            zh: `；实际到达 ${formatValue(cell.time, 6)} 秒`,
          })
        : '';
    return `${formatValue(cell.value, 4)}${unitText}${time}`;
  };
  const cellLabel = (xi: number, yi: number, cell: Scan2DPoint | undefined) =>
    t({
      en: `${xName} ${formatValue(xs[xi]!, 4)}, ${yName} ${formatValue(ys[yi]!, 4)}; ${metricLabel}: ${resultFor(cell)}`,
      zh: `${xName} ${formatValue(xs[xi]!, 4)}，${yName} ${formatValue(ys[yi]!, 4)}；${metricLabel}：${resultFor(cell)}`,
    });
  const move = (xi: number, yi: number) => {
    setSelected({ xi, yi });
    setHovered(null);
    gridRef.current
      ?.querySelector<HTMLButtonElement>(`[data-xi="${xi}"][data-yi="${yi}"]`)
      ?.focus();
  };
  const onGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { xi, yi } = selected;
    let nextX = xi;
    let nextY = yi;
    if (event.key === 'ArrowLeft') nextX = Math.max(0, xi - 1);
    else if (event.key === 'ArrowRight') nextX = Math.min(xs.length - 1, xi + 1);
    else if (event.key === 'ArrowUp') nextY = Math.min(ys.length - 1, yi + 1);
    else if (event.key === 'ArrowDown') nextY = Math.max(0, yi - 1);
    else if (event.key === 'Home') nextX = 0;
    else if (event.key === 'End') nextX = xs.length - 1;
    else return;
    event.preventDefault();
    if (nextX !== xi || nextY !== yi) move(nextX, nextY);
  };
  const stops = scale ? heatLegendStops(scale, dark) : [];
  const gradient =
    stops.length > 0
      ? `linear-gradient(90deg, ${stops
          .map((stop, index) => `${stop} ${(index / (stops.length - 1)) * 100}%`)
          .join(', ')})`
      : undefined;
  const legendLabel = t({
    en: `Color scale for ${metricLabel}, from ${scale ? formatValue(scale.min, 4) : '—'} to ${scale ? formatValue(scale.max, 4) : '—'}${unitText}`,
    zh: `${metricLabel} 色标，从 ${scale ? formatValue(scale.min, 4) : '—'} 到 ${scale ? formatValue(scale.max, 4) : '—'}${unitText}`,
  });
  const figureLabel = t({
    en: `${metricLabel} across ${xName} and ${yName} at ${formatValue(requestedTime, 6)} s`,
    zh: `${metricLabel} 随 ${xName} 与 ${yName} 的变化，${formatValue(requestedTime, 6)} 秒`,
  });
  const ticks = scale ? heatLegendTicks(scale) : [];

  return (
    <figure className={styles.heatFigure} aria-label={figureLabel}>
      <div className={styles.heatViewport}>
        <div
          className={styles.heatPlot}
          style={
            {
              '--heat-cols': xs.length,
              '--heat-rows': ys.length,
            } as CSSProperties
          }
        >
          <div className={styles.heatYLabel} aria-hidden="true">
            <RichText inline text={yLabel} />
          </div>
          <div className={styles.heatYTicks} aria-hidden="true">
            {[...ys]
              .map((y, index) => ({ y, index }))
              .reverse()
              .map(({ y, index }) => (
                <span key={index}>{formatValue(y, 4)}</span>
              ))}
          </div>
          <div
            ref={gridRef}
            className={styles.heatGrid}
            role="group"
            aria-label={t({
              en: 'Heatmap cells. Use the arrow keys to move the selected cell.',
              zh: '热力图单元格。使用方向键移动所选单元格。',
            })}
            onKeyDown={onGridKeyDown}
          >
            {[...ys]
              .map((y, index) => ({ y, index }))
              .reverse()
              .flatMap(({ index: yi }) =>
                xs.map((_, xi) => {
                  const cell = grid[yi]?.[xi];
                  const available = cell?.value != null && Number.isFinite(cell.value);
                  const background = color(cell?.value);
                  const isSelected = selected.xi === xi && selected.yi === yi;
                  return (
                    <button
                      key={`${xi}:${yi}`}
                      type="button"
                      className={`${styles.heatCell}${available ? '' : ` ${styles.heatMissing}`}`}
                      data-xi={xi}
                      data-yi={yi}
                      data-selected={isSelected || undefined}
                      tabIndex={isSelected ? 0 : -1}
                      aria-label={cellLabel(xi, yi, cell)}
                      style={background ? { backgroundColor: background } : undefined}
                      onMouseEnter={() => setHovered({ xi, yi })}
                      onMouseLeave={() => setHovered(null)}
                      onFocus={() => setHovered({ xi, yi })}
                      onBlur={() => setHovered(null)}
                      onClick={() => setSelected({ xi, yi })}
                    />
                  );
                }),
              )}
          </div>
          <div className={styles.heatXTicks} aria-hidden="true">
            {xs.map((x, index) => (
              <span key={index}>{formatValue(x, 4)}</span>
            ))}
          </div>
          <div className={styles.heatXLabel}>
            <RichText inline text={xLabel} />
          </div>
        </div>
      </div>

      <div className={styles.heatReadout} data-heat-readout>
        <span className={styles.heatReadoutValue}>
          {activeCell?.value != null && Number.isFinite(activeCell.value)
            ? formatValue(activeCell.value, 4)
            : '—'}
          {activeCell?.value != null && metricUnit ? (
            <span className={styles.heatReadoutUnit}> {metricUnit}</span>
          ) : null}
        </span>
        <span className={styles.heatReadoutWhere}>
          <RichText inline text={xName} /> {activeX === undefined ? '—' : formatValue(activeX, 4)}
          {' · '}
          <RichText inline text={yName} /> {activeY === undefined ? '—' : formatValue(activeY, 4)}
          {activeCell && activeCell.time !== requestedTime
            ? t({
                en: ` · reached ${formatValue(activeCell.time, 6)} s`,
                zh: ` · 实际到达 ${formatValue(activeCell.time, 6)} 秒`,
              })
            : ''}
          {activeCell && activeCell.value == null && activeCell.note ? ` · ${activeCell.note}` : ''}
        </span>
      </div>

      {scale && gradient && (
        <div className={styles.heatLegend}>
          <div
            className={styles.heatLegendBar}
            style={{ background: gradient }}
            role="img"
            aria-label={legendLabel}
          />
          <div className={styles.heatLegendTicks} data-kind={scale.kind} aria-hidden="true">
            {ticks.map((tick, index) => (
              <span key={tick}>
                {formatValue(tick, 4)}
                {index === ticks.length - 1 && metricUnit ? (
                  <>
                    {' '}
                    <RichText inline text={metricUnit} />
                  </>
                ) : null}
              </span>
            ))}
          </div>
          {hasMissing && (
            <div className={styles.heatLegendNote}>
              <span className={styles.heatMissingKey}>
                <span className={styles.heatMissingSwatch} aria-hidden="true" />
                {t({ en: 'No result', zh: '无结果' })}
              </span>
            </div>
          )}
        </div>
      )}

      <details className={styles.heatTableDetails}>
        <summary>{t({ en: 'Value table', zh: '数值表' })}</summary>
        <Table>
          <Table.ScrollContainer className={styles.heatTableScroll}>
            <Table.Content className={styles.heatTable} aria-label={figureLabel}>
              <Table.Header>
                <Table.Column isRowHeader>
                  <RichText inline text={`${yLabel} / ${xLabel}`} />
                </Table.Column>
                {xs.map((x, index) => (
                  <Table.Column key={index}>{formatValue(x, 6)}</Table.Column>
                ))}
              </Table.Header>
              <Table.Body>
                {[...ys]
                  .map((y, index) => ({ y, index }))
                  .reverse()
                  .map(({ y, index: yi }) => (
                    <Table.Row key={yi}>
                      <Table.Cell>{formatValue(y, 6)}</Table.Cell>
                      {xs.map((_, xi) => {
                        const cell = grid[yi]?.[xi];
                        return (
                          <Table.Cell key={xi}>
                            {cell && cell.value != null && Number.isFinite(cell.value)
                              ? formatValue(cell.value, 6)
                              : '—'}
                            {cell && cell.value == null && cell.note && (
                              <Typography.Paragraph size="xs" color="muted">
                                {cell.note}
                              </Typography.Paragraph>
                            )}
                            {cell && cell.value != null && cell.time !== requestedTime && (
                              <Typography.Paragraph size="xs" color="muted">
                                {t({
                                  en: `Reached ${formatValue(cell.time, 6)} s`,
                                  zh: `实际到达 ${formatValue(cell.time, 6)} 秒`,
                                })}
                              </Typography.Paragraph>
                            )}
                          </Table.Cell>
                        );
                      })}
                    </Table.Row>
                  ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      </details>
    </figure>
  );
}
