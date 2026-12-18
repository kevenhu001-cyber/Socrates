import { useEffect, useMemo, useRef } from 'react';
import type { DemonstrationObject } from '@socrates/core/demonstration';
import { ensureEcharts } from '../vendor/lazy.ts';
import { installVisualizationMath } from '../render/visualizationMath.ts';
import { installChartSelection, type ChartSelectionController, type NavigableSeries } from '../render/visualizationChartSelection.ts';
import { optionForChart, type VizColors } from '../render/visualizationOptions.ts';
import type { VizSpec } from '../render/visualizationSpec.ts';
import type { ChartInstance } from '../types/vendorRuntime.ts';
import { t } from '../i18n/index.ts';
import SimulationField from './SimulationField';
import { expandSceneShape } from './sceneGeometry';
import { formatMetricValue } from './valueFormat';
import type { SampledView, SceneShape } from './protocol';

/* One sampled worker view maps to one local card section. The simulation
   expressions never enter this main-thread renderer. */

const SCENE_COLORS: Record<string, string> = {
  ink: 'var(--sim-ink)',
  muted: 'var(--sim-muted)',
  blue: 'var(--sim-blue)',
  orange: 'var(--sim-orange)',
  red: 'var(--sim-red)',
  green: 'var(--sim-green)',
  violet: 'var(--sim-violet)',
};

function sceneColor(color: DemonstrationObject['color']): string {
  return SCENE_COLORS[color ?? 'ink'] ?? SCENE_COLORS.ink;
}

function translate(key: string, fallback: string): string {
  const value = t(key);
  return value === key ? fallback : value;
}

function palette(): VizColors {
  const dark = document.documentElement.dataset.mode === 'dark';
  return {
    text: dark ? '#ededed' : '#1c2637',
    muted: dark ? '#a1a1a1' : '#68748a',
    line: dark ? '#2e2e2e' : '#dbe2ea',
    grid: dark ? 'rgba(255, 255, 255, 0.08)' : '#edf1f5',
    surface: dark ? '#141414' : '#ffffff',
    primary: dark ? '#3b82f6' : '#2563eb',
    secondary: dark ? '#2dd4bf' : '#0d9488',
    comparison: dark ? '#a78bfa' : '#7c3aed',
    highlight: dark ? '#fbbf24' : '#f59e0b',
    baseline: dark ? '#94a3b8' : '#64748b',
    success: dark ? '#34d399' : '#047857',
    danger: dark ? '#f87171' : '#dc2626',
  };
}

function NoteView({ view }: { view: Extract<SampledView, { kind: 'note' }> }) {
  const label = view.label ? `${view.label}: ` : '';
  const text = view.reason === 'empty' ? '当前没有可显示的数据。' : '此视图无法绘制。';
  return (
    <div className="sim-muted sim-note" role="note">
      {label}
      {text}
      {view.detail ? ` ${view.detail}` : ''}
    </div>
  );
}

function PlotView({
  view,
  comparison,
  compact,
}: {
  view: Extract<SampledView, { kind: 'plot' }>;
  comparison?: boolean;
  expanded?: boolean;
  compact?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<ChartInstance | null>(null);
  const selection = useRef<ChartSelectionController | null>(null);
  const painted = useRef(false);
  const spec = useMemo<VizSpec>(
    () => ({
      template: 'demonstrationPlot',
      title: view.label || '图表',
      payload: { ...view, comparison },
    }),
    [view, comparison],
  );
  const paint = (instance: ChartInstance, nextSpec: VizSpec) => {
    const option = optionForChart(nextSpec, palette());
    const updating = painted.current;
    /* Playback and scrubbing publish several frames per second. ECharts must
       replace the sampled series without re-running its entrance/update
       animation each time; the first paint still gets the normal reveal. */
    if (updating || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      option.animation = false;
      option.animationDuration = 0;
      option.animationDurationUpdate = 0;
    }
    /* Point inspection must navigate the geometry ECharts actually paints:
       stem curves are baseline/tip triplets and markers are extra series. */
    renderedSeries.current = Array.isArray(option.series)
      ? (option.series as NavigableSeries[])
      : [];
    instance.setOption(option, updating ? { replaceMerge: ['series', 'legend'] } : { notMerge: true });
    painted.current = true;
  };

  const renderedSeries = useRef<NavigableSeries[]>([]);
  const latestSpec = useRef(spec);
  latestSpec.current = spec;

  useEffect(() => {
    const element = host.current;
    if (!element) return undefined;
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    void ensureEcharts()
      .then((echarts) => {
        if (cancelled || !host.current) return;
        const instance = echarts.init(element, null, {
          renderer: 'canvas',
          width: element.clientWidth || undefined,
          height: element.clientHeight || undefined,
        });
        chart.current = instance;
        observer = new ResizeObserver(() => instance.resize());
        observer.observe(element);
        paint(instance, latestSpec.current);
        if (!compact)
          selection.current = installChartSelection(instance, element, latestSpec.current, renderedSeries.current, translate);
      })
      .catch(() => {
        if (!cancelled && host.current) host.current.dataset.error = 'true';
      });
    return () => {
      cancelled = true;
      observer?.disconnect();
      selection.current?.dispose();
      selection.current = null;
      chart.current?.dispose();
      chart.current = null;
    };
    // The chart instance is owned for the lifetime of this plot slot; spec
    // updates flow through the update effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const instance = chart.current;
    if (!instance || instance.isDisposed()) return;
    paint(instance, spec);
    selection.current?.update(spec, renderedSeries.current);
  }, [spec]);

  if (view.partial && view.curves.length === 0 && view.markers.length === 0) {
    return <div className="sim-muted">该图表没有可绘制的数据。</div>;
  }
  return (
    <div className="sim-plot">
      {view.label && <div className="sim-view-title">{view.label}</div>}
      <div
        ref={host}
        className="sim-plot-stage"
        style={compact ? { height: 150 } : undefined}
      />
      {view.partial && <div className="sim-muted sim-small">部分图表元素无法绘制。</div>}
    </div>
  );
}

function SceneFigure({
  view,
  compact,
}: {
  view: Extract<SampledView, { kind: 'scene' }>;
  compact?: boolean;
}) {
  const sceneRef = useRef<HTMLDivElement | null>(null);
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
  const ordered = useMemo(
    () => [
      ...primitives.filter((primitive) => primitive.kind !== 'text'),
      ...primitives.filter((primitive) => primitive.kind === 'text'),
    ],
    [primitives],
  );
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return undefined;
    return installVisualizationMath(scene);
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
    <div className="sim-scene" ref={sceneRef}>
      {view.label && <div className="sim-view-title">{view.label}</div>}
      <svg
        role="img"
        aria-label={view.label || '科学场景'}
        viewBox={`${x0} ${-y1} ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        className={compact ? 'sim-scene-svg sim-scene-compact' : 'sim-scene-svg'}
        style={{ aspectRatio: `${width} / ${height}` }}
      >
        {nodes}
      </svg>
      {view.shapes.length === 0 && <div className="sim-muted sim-small">此场景没有可绘制的内容。</div>}
      {view.partial && view.shapes.length > 0 && (
        <div className="sim-muted sim-small">部分场景对象无法绘制。</div>
      )}
    </div>
  );
}

function MetricsView({ view }: { view: Extract<SampledView, { kind: 'metrics' }> }) {
  if (!view.items.length) return null;
  return (
    <div className="sim-metrics-block">
      {view.label && <div className="sim-muted sim-small">{view.label}</div>}
      <div className="sim-metrics">
        {view.items.map((item, index) => {
          const formatted = formatMetricValue(item.value, item.digits);
          return (
            <div key={index} className="sim-metric">
              {item.label && <div className="sim-metric-label">{item.label}</div>}
              <div className="sim-metric-value">
                {formatted}
                {item.unit ? ` ${item.unit}` : ''}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SimulationView({
  view,
  comparison,
  expanded,
  compact,
}: {
  view: SampledView;
  comparison?: boolean;
  expanded?: boolean;
  compact?: boolean;
}) {
  switch (view.kind) {
    case 'note':
      return <NoteView view={view} />;
    case 'plot':
      return <PlotView view={view} comparison={comparison} expanded={expanded} compact={compact} />;
    case 'scene':
      return <SceneFigure view={view} compact={compact} />;
    case 'field':
      return <SimulationField view={view} />;
    case 'metrics':
      return <MetricsView view={view} />;
    default:
      return null;
  }
}
