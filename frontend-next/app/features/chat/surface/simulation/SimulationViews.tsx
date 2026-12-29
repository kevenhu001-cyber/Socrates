import { Typography } from '@heroui/react/typography';

import { useMediaQuery } from '@mantine/hooks';
import { lazy, Suspense, useEffect, useMemo, useRef } from 'react';
import type { DemonstrationObject } from '@socrates/core/demonstration';
import { useLanguage } from '../../../../lib/language';
import { ChartStage } from '../../viz/Visualization';
import type { VizSpec } from '../../viz/spec';
import styles from '../../chat.module.css';
import type { SampledView, SceneShape } from './protocol';
import { FigureStatus } from '../../viz/FigureCard';
import { installVisualizationMath } from '../../viz/typesetMath';
import { expandSceneShape } from './sceneGeometry';
import { formatMetricValue } from './valueFormat';

const SimulationField = lazy(() => import('./SimulationField'));

/* One sampled view → one card section. The worker already evaluated every
   expression; these components lay out numbers, paths, fields and notes. */

const SCENE_COLORS: Record<string, string> = {
  ink: 'var(--foreground)',
  muted: 'var(--muted)',
  blue: 'var(--sc-chart-primary)',
  orange: 'var(--sc-data-4)',
  red: 'var(--sc-data-5)',
  green: 'var(--sc-data-2)',
  violet: 'var(--sc-data-3)',
};

function sceneColor(color: DemonstrationObject['color']): string {
  return SCENE_COLORS[color ?? 'ink'] ?? SCENE_COLORS.ink;
}

function NoteView({ view }: { view: Extract<SampledView, { kind: 'note' }> }) {
  const t = useLanguage();
  const label = view.label ? `${view.label}: ` : '';
  const text =
    view.reason === 'empty'
      ? t({ en: 'No data to show at this time.', zh: '当前没有可显示的数据。' })
      : t({ en: 'This view could not be drawn.', zh: '此视图无法绘制。' });
  return (
    <Typography.Paragraph size="sm" color="muted" role="note">
      {label}
      {text}
      {view.detail ? ` ${view.detail}` : ''}
    </Typography.Paragraph>
  );
}

type Reference<T = SampledView> = { id: number; name: string; view: T };

function PlotView({
  view,
  references,
  comparison,
  expanded,
  compact,
}: {
  view: Extract<SampledView, { kind: 'plot' }>;
  references: Reference<Extract<SampledView, { kind: 'plot' }>>[];
  comparison?: boolean;
  expanded?: boolean;
  compact?: boolean;
}) {
  const t = useLanguage();
  const wide = useMediaQuery('(min-width: 48em)');
  const spec = useMemo<VizSpec>(
    () => ({
      template: 'demonstrationPlot',
      title: view.label || t({ en: 'Plot', zh: '图表' }),
      payload: {
        ...view,
        comparison,
        ...(references.length > 0 && {
          x: [
            Math.min(view.x[0], ...references.map((r) => r.view.x[0])),
            Math.max(view.x[1], ...references.map((r) => r.view.x[1])),
          ],
          y: [
            Math.min(view.y[0], ...references.map((r) => r.view.y[0])),
            Math.max(view.y[1], ...references.map((r) => r.view.y[1])),
          ],
          curves: [
            ...view.curves.map((curve, index) => ({
              ...curve,
              label:
                curve.label ||
                t({
                  en: view.curves.length === 1 ? 'Current' : `Curve ${index + 1}`,
                  zh: view.curves.length === 1 ? '当前' : `曲线 ${index + 1}`,
                }),
              color: curve.color ?? comparisonColor(index),
            })),
            ...references.flatMap(({ id, name, view: reference }) =>
              reference.curves.map((curve, index) => ({
                ...curve,
                dashed: true,
                label:
                  reference.curves.length === 1
                    ? name
                    : `${name} · ${curve.label || t({ en: `Curve ${index + 1}`, zh: `曲线 ${index + 1}` })}`,
                color: id === 1 ? 'muted' : comparisonColor(id - 1),
              })),
            ),
          ],
        }),
      },
    }),
    [view, references, t, comparison],
  );
  /* Every curve was filtered or sampled to nothing and no marker survived:
     axes alone would read as a broken chart, so the note says why. */
  if (view.partial && view.curves.length === 0 && view.markers.length === 0) {
    return (
      <Typography.Paragraph size="sm" color="muted">
        {t({ en: 'This chart has no data to plot.', zh: '该图表没有可绘制的数据。' })}
      </Typography.Paragraph>
    );
  }
  return (
    <>
      {view.label && (
        <Typography.Paragraph size="sm" style={{ fontWeight: 500 }}>
          {view.label}
        </Typography.Paragraph>
      )}
      <ChartStage
        spec={spec}
        height={
          compact
            ? 150
            : expanded && wide
              ? 360
              : wide && !comparison
                ? 312
                : comparison
                  ? 240
                  : 220
        }
        keyboard={!compact}
        selectionReadout={!compact}
      />
      {view.partial && (
        <Typography.Paragraph size="xs" color="muted">
          {t({ en: 'Some chart elements could not be drawn.', zh: '部分图表元素无法绘制。' })}
        </Typography.Paragraph>
      )}
    </>
  );
}

function comparisonColor(index: number) {
  return ['blue', 'green', 'violet', 'orange', 'red', 'ink'][index % 6];
}

function SceneFigure({
  view,
  compact,
}: {
  view: Extract<SampledView, { kind: 'scene' }>;
  compact?: boolean;
}) {
  const t = useLanguage();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [x0, x1] = view.x;
  const [y0, y1] = view.y;
  const width = x1 - x0;
  const height = y1 - y0;
  const primitives = useMemo(
    () =>
      view.shapes.flatMap((shape: SceneShape) =>
        expandSceneShape(shape, { xSpan: width, ySpan: height }),
      ),
    [view.shapes, width, height],
  );
  /* Labels sit above every wire and symbol; their source text nodes also let
     the shared math pass typeset short LaTeX annotations in place. */
  const ordered = useMemo(
    () => [
      ...primitives.filter((primitive) => primitive.kind !== 'text'),
      ...primitives.filter((primitive) => primitive.kind === 'text'),
    ],
    [primitives],
  );
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return undefined;
    return installVisualizationMath(svg);
  }, []);
  const nodes = ordered.map((primitive, index: number) => {
    const color = sceneColor(primitive.color);
    if (primitive.kind === 'circle') {
      const fill = primitive.fill === 'none' ? 'none' : color;
      return (
        <circle
          key={index}
          cx={primitive.at[0]}
          cy={-primitive.at[1]}
          r={primitive.radius}
          fill={fill}
          fillOpacity={primitive.fill === 'soft' ? 0.16 : undefined}
          stroke={primitive.fill === 'solid' ? 'none' : color}
          strokeWidth={1.7}
          vectorEffect="non-scaling-stroke"
        />
      );
    }
    if (primitive.kind === 'text') {
      return (
        <text
          key={index}
          x={primitive.at[0]}
          y={-primitive.at[1]}
          fill={color}
          fontSize={primitive.size}
          textAnchor={primitive.anchor ?? 'middle'}
          dominantBaseline="central"
        >
          {primitive.text}
        </text>
      );
    }
    const points = primitive.points.map(([px, py]) => `${px},${-py}`).join(' ');
    if (primitive.closed) {
      return (
        <polygon
          key={index}
          points={points}
          fill={primitive.fill ? color : 'none'}
          fillOpacity={primitive.fill ? 0.16 : undefined}
          stroke={color}
          strokeWidth={1.7}
          vectorEffect="non-scaling-stroke"
        />
      );
    }
    return (
      <polyline
        key={index}
        points={points}
        fill="none"
        stroke={color}
        strokeWidth={1.7}
        strokeDasharray={primitive.dashed ? '6 4' : undefined}
        vectorEffect="non-scaling-stroke"
      />
    );
  });
  return (
    <>
      {view.label && (
        <Typography.Paragraph size="sm" style={{ fontWeight: 500 }}>
          {view.label}
        </Typography.Paragraph>
      )}
      <svg
        ref={svgRef}
        role="img"
        aria-label={view.label || t({ en: 'Scientific scene', zh: '科学场景' })}
        viewBox={`${x0} ${-y1} ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        style={{
          display: 'block',
          width: '100%',
          height: compact ? 'clamp(8.5rem, 24dvw, 11rem)' : 'auto',
          aspectRatio: `${width} / ${height}`,
          maxHeight: 420,
        }}
      >
        {nodes}
      </svg>
      {view.shapes.length === 0 && (
        <Typography.Paragraph size="xs" color="muted">
          {t({ en: 'This scene has nothing to draw.', zh: '此场景没有可绘制的内容。' })}
        </Typography.Paragraph>
      )}
      {view.partial && view.shapes.length > 0 && (
        <Typography.Paragraph size="xs" color="muted">
          {t({ en: 'Some scene objects could not be drawn.', zh: '部分场景对象无法绘制。' })}
        </Typography.Paragraph>
      )}
    </>
  );
}

type Metrics = Extract<SampledView, { kind: 'metrics' }>;

function MetricsView({ view, references }: { view: Metrics; references: Reference<Metrics>[] }) {
  if (!view.items.length) return null;
  return (
    <>
      {view.label && (
        <Typography.Paragraph size="xs" color="muted">
          {view.label}
        </Typography.Paragraph>
      )}
      <div className={styles.surfaceMetricRow} data-demonstration>
        {view.items.map((item, index) => {
          const formatted = formatMetricValue(item.value, item.digits);
          return (
            <div key={index} className={styles.surfaceMetric}>
              {item.label && (
                <Typography.Paragraph className={styles.surfaceMetricLabel}>
                  {item.label}
                </Typography.Paragraph>
              )}
              <Typography.Paragraph className={styles.surfaceMetricValue}>
                {formatted}
                {item.unit ? (
                  <>
                    {' '}
                    <span className={styles.surfaceMetricUnit}>{item.unit}</span>
                  </>
                ) : null}
              </Typography.Paragraph>
              {references.map(({ id, name, view: reference }) => {
                const value = reference.items[index]?.value ?? null;
                return (
                  <Typography.Paragraph size="xs" color="muted" key={id}>
                    {name}
                    {': '}
                    {formatMetricValue(value, item.digits)}
                    {item.unit ? ` ${item.unit}` : ''}
                  </Typography.Paragraph>
                );
              })}
            </div>
          );
        })}
      </div>
    </>
  );
}

export function SimulationView({
  view,
  references = [],
  comparison,
  expanded,
  compact,
}: {
  view: SampledView;
  references?: Reference[];
  comparison?: boolean;
  expanded?: boolean;
  compact?: boolean;
}) {
  const t = useLanguage();
  switch (view.kind) {
    case 'note':
      return <NoteView view={view} />;
    case 'plot':
      return (
        <>
          <PlotView
            view={view}
            references={references.flatMap((entry) =>
              entry.view.kind === 'plot' ? [{ ...entry, view: entry.view }] : [],
            )}
            comparison={comparison}
            expanded={expanded}
            compact={compact}
          />
          {references
            .filter((entry) => entry.view.kind === 'note')
            .map(({ id, name }) => (
              <Typography.Paragraph size="xs" color="muted" key={id} role="note">
                {t({
                  en: `${name} has no plot data at this time.`,
                  zh: `${name} 在当前时刻没有图表数据。`,
                })}
              </Typography.Paragraph>
            ))}
        </>
      );
    case 'scene':
      return <SceneFigure view={view} compact={compact} />;
    case 'field':
      return (
        <Suspense
          fallback={
            <FigureStatus>{t({ en: 'Drawing field…', zh: '正在绘制场视图…' })}</FigureStatus>
          }
        >
          <SimulationField view={view} />
        </Suspense>
      );
    case 'metrics':
      return (
        <MetricsView
          view={view}
          references={references.flatMap((entry) =>
            entry.view.kind === 'metrics' ? [{ ...entry, view: entry.view }] : [],
          )}
        />
      );
    default:
      return null;
  }
}
