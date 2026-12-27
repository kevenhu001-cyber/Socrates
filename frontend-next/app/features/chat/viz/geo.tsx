import { Typography } from '@heroui/react/typography';

import { NumberInput } from '../../../ui/NumberInput';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { sampleFunction } from '@socrates/core/visualizationMath';
import { installVisualizationMath } from './typesetMath';
import { useLanguage } from '../../../lib/language';
import type { VizSpec } from './spec';
import styles from '../chat.module.css';
import figureStyles from '../figureContent.module.css';

function arrayOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/* ──math_construction (GeoGebra commands, native SVG subset)──────────────
   The legacy client embeds the GeoGebra applet from a CDN. In this shell
   that fights the CSP/external-host posture, so the common construction
   vocabulary is interpreted directly: point assignments, Segment / Line /
   Ray / Circle / Polygon / Midpoint / Vector, dependent objects built on
   named lines and vectors (parallel / perpendicular lines, intersections,
   translations), and f(x)=… curves sampled by the shared expression
   evaluator. Anything outside the subset is listed under the figure
   instead of silently vanishing. */

type GeoPoint = { x: number; y: number };
type GeoLine = [GeoPoint, GeoPoint];

function direction([a, b]: GeoLine): GeoPoint | undefined {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  return length > 0 && Number.isFinite(length) ? { x: dx / length, y: dy / length } : undefined;
}

interface GeoScene {
  points: Map<string, GeoPoint & { label: string }>;
  free: Set<string>;
  segments: Array<[GeoPoint, GeoPoint]>;
  lines: Array<[GeoPoint, GeoPoint]>;
  rays: Array<[GeoPoint, GeoPoint]>;
  circles: Array<{ center: GeoPoint; radius: number }>;
  polygons: GeoPoint[][];
  vectors: Array<[GeoPoint, GeoPoint]>;
  curves: GeoPoint[][];
  unsupported: string[];
  omitted: number;
}

function parseGeoCommands(
  commands: unknown,
  overrides: ReadonlyMap<string, GeoPoint>,
  curveCache: Map<string, GeoPoint[][]>,
): GeoScene {
  const rawCommands = arrayOf(commands);
  const scene: GeoScene = {
    points: new Map(),
    free: new Set(),
    segments: [],
    lines: [],
    rays: [],
    circles: [],
    polygons: [],
    vectors: [],
    curves: [],
    unsupported: [],
    omitted: Math.max(0, rawCommands.length - 120),
  };
  const pointOf = (name: string) => scene.points.get(name.trim());
  const argsOf = (body: string) => body.split(',').map((part) => part.trim());
  const namedLines = new Map<string, GeoLine>();
  const namedVectors = new Map<string, GeoLine>();

  for (const raw of rawCommands.slice(0, 120)) {
    if (typeof raw !== 'string') continue;
    const command = raw.trim();
    if (!command) continue;
    if (command.length > 512) {
      scene.unsupported.push(`${command.slice(0, 120)}…`);
      continue;
    }
    /* f(x)=… curves: the shared sampler marks poles and steep jumps, so a
       run only breaks where the function itself does. */
    const fnAssignment = /^[A-Za-z][\w']*\s*\(\s*x\s*\)\s*=\s*([\s\S]+)$/i.exec(command);
    if (fnAssignment) {
      const saved = curveCache.get(fnAssignment[1]);
      if (saved) {
        scene.curves.push(...saved);
        if (!saved.length) scene.unsupported.push(command);
        continue;
      }
      const curves: GeoPoint[][] = [];
      try {
        const { points } = sampleFunction(fnAssignment[1]!, [-10, 10], 160);
        let run: GeoPoint[] = [];
        const flush = () => {
          if (run.length > 1) curves.push(run);
          run = [];
        };
        for (const [px, py] of points) {
          if (py == null || Math.abs(py) > 40) {
            flush();
            continue;
          }
          run.push({ x: px, y: py });
        }
        flush();
      } catch {
        /* empty-catch: intentional — a curve with no valid samples is listed below */
      }
      curveCache.set(fnAssignment[1], curves);
      scene.curves.push(...curves);
      if (!curves.length) scene.unsupported.push(command);
      continue;
    }
    const assignment = /^([A-Za-z][\w']*)\s*=\s*([\s\S]+)$/.exec(command);
    const lhs = assignment?.[1];
    const rhs = assignment?.[2].trim() ?? command;
    const saveLine = (line: GeoLine) => {
      scene.lines.push(line);
      if (lhs) namedLines.set(lhs, line);
    };

    const coordinate = /^\((-?[\d.]+)\s*,\s*(-?[\d.]+)\)$/.exec(rhs);
    if (lhs && coordinate) {
      const x = Number(coordinate[1]);
      const y = Number(coordinate[2]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        scene.unsupported.push(command);
        continue;
      }
      scene.free.add(lhs);
      scene.points.set(lhs, { label: lhs, ...(overrides.get(lhs) ?? { x, y }) });
      continue;
    }
    const fn = /^([A-Za-z]+)\(([\s\S]*)\)$/.exec(rhs);
    if (!fn) {
      scene.unsupported.push(command);
      continue;
    }
    const name = fn[1]!.toLowerCase();
    const body = fn[2]!;
    const args = argsOf(body);
    const [first, second] = args;
    const anchor = pointOf(first ?? '');
    const base = namedLines.get(second ?? '');
    if ((name === 'line' && base) || name === 'parallelline' || name === 'perpendicularline') {
      const d = base && direction(base);
      if (!anchor || !d || args.length !== 2) {
        scene.unsupported.push(command);
        continue;
      }
      const offset = name === 'perpendicularline' ? { x: -d.y, y: d.x } : d;
      saveLine([anchor, { x: anchor.x + offset.x, y: anchor.y + offset.y }]);
      continue;
    }
    if (name === 'intersect') {
      const a = namedLines.get(first ?? '');
      const u = a && direction(a);
      const v = base && direction(base);
      if (!lhs || !a || !base || !u || !v || args.length !== 2) {
        scene.unsupported.push(command);
        continue;
      }
      const cross = (p: GeoPoint, q: GeoPoint) => p.x * q.y - p.y * q.x;
      const den = cross(u, v);
      if (Math.abs(den) < 1e-10) {
        scene.unsupported.push(command);
        continue;
      }
      const k = cross({ x: base[0].x - a[0].x, y: base[0].y - a[0].y }, v) / den;
      const x = a[0].x + k * u.x;
      const y = a[0].y + k * u.y;
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        scene.unsupported.push(command);
        continue;
      }
      scene.points.set(lhs, { label: lhs, x, y });
      continue;
    }
    if (name === 'translate') {
      const vector = namedVectors.get(second ?? '');
      if (!lhs || !anchor || !vector || args.length !== 2) {
        scene.unsupported.push(command);
        continue;
      }
      const x = anchor.x + (vector[1].x - vector[0].x);
      const y = anchor.y + (vector[1].y - vector[0].y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        scene.unsupported.push(command);
        continue;
      }
      scene.points.set(lhs, { label: lhs, x, y });
      continue;
    }
    if (name === 'rotate' || name === 'dilate') {
      const raw = (second ?? '').trim();
      const factor = Number(raw.endsWith('°') ? raw.slice(0, -1) : raw);
      const center = args[2] ? pointOf(args[2]) : { x: 0, y: 0 };
      if (!lhs || !anchor || !raw || !Number.isFinite(factor) || !center || args.length > 3) {
        scene.unsupported.push(command);
        continue;
      }
      const dx = anchor.x - center.x;
      const dy = anchor.y - center.y;
      const angle = raw.endsWith('°') ? (factor * Math.PI) / 180 : factor;
      const x =
        center.x + (name === 'dilate' ? dx * factor : dx * Math.cos(angle) - dy * Math.sin(angle));
      const y =
        center.y + (name === 'dilate' ? dy * factor : dx * Math.sin(angle) + dy * Math.cos(angle));
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        scene.unsupported.push(command);
        continue;
      }
      scene.points.set(lhs, { label: lhs, x, y });
      continue;
    }
    if (name === 'segment' || name === 'line' || name === 'ray' || name === 'vector') {
      const [a, b] = args;
      const pa = a ? pointOf(a) : undefined;
      const pb = b ? pointOf(b) : undefined;
      if (args.length !== 2 || !pa || !pb) {
        scene.unsupported.push(command);
        continue;
      }
      if (name === 'segment') scene.segments.push([pa, pb]);
      else if (name === 'line') saveLine([pa, pb]);
      else if (name === 'ray') scene.rays.push([pa, pb]);
      else {
        scene.vectors.push([pa, pb]);
        if (lhs) namedVectors.set(lhs, [pa, pb]);
      }
      continue;
    }
    if (name === 'circle') {
      if (args.length !== 2) {
        scene.unsupported.push(command);
        continue;
      }
      const [centerName, second] = args;
      const center = centerName ? pointOf(centerName) : undefined;
      if (!center || !second) {
        scene.unsupported.push(command);
        continue;
      }
      const onCircle = pointOf(second);
      const radius = onCircle
        ? Math.hypot(onCircle.x - center.x, onCircle.y - center.y)
        : Number(second);
      if (!Number.isFinite(radius) || radius <= 0) {
        scene.unsupported.push(command);
        continue;
      }
      scene.circles.push({ center, radius });
      continue;
    }
    if (name === 'polygon') {
      const vertices = args.map(pointOf);
      if (
        vertices.length >= 3 &&
        vertices.every((p): p is GeoPoint & { label: string } => Boolean(p))
      ) {
        scene.polygons.push(vertices);
      } else {
        scene.unsupported.push(command);
      }
      continue;
    }
    if (name === 'midpoint') {
      const [a, b] = args;
      const pa = a ? pointOf(a) : undefined;
      const pb = b ? pointOf(b) : undefined;
      if (args.length !== 2 || !pa || !pb) {
        scene.unsupported.push(command);
        continue;
      }
      const label = lhs ?? `M${scene.points.size + 1}`;
      scene.points.set(label, { label, x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 });
      continue;
    }
    scene.unsupported.push(command);
  }
  return scene;
}

export function GeoConstruction({ spec }: { spec: VizSpec }) {
  const key = JSON.stringify(spec.payload.commands ?? []);
  return <Construction key={key} spec={spec} />;
}

function Construction({ spec }: { spec: VizSpec }) {
  const t = useLanguage();
  const arrowId = `geo-arrow-${useId()}`;
  const [overrides, setOverrides] = useState(new Map<string, GeoPoint>());
  const [curveCache] = useState(() => new Map<string, GeoPoint[][]>());
  const base = useMemo(
    () => parseGeoCommands(spec.payload.commands, new Map(), curveCache),
    [spec.payload.commands, curveCache],
  );
  const scene = overrides.size
    ? parseGeoCommands(spec.payload.commands, overrides, curveCache)
    : base;
  const svgRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (svgRef.current) return installVisualizationMath(svgRef.current);
  }, [spec]);
  const drag = useRef<{ point: string; pointer: number } | null>(null);
  const allPoints: GeoPoint[] = [
    ...base.points.values(),
    ...base.segments.flat(),
    ...base.lines.flat(),
    ...base.rays.flat(),
    ...base.vectors.flat(),
    ...base.polygons.flat(),
    ...base.circles.flatMap(({ center, radius }) => [
      { x: center.x - radius, y: center.y - radius },
      { x: center.x + radius, y: center.y + radius },
    ]),
    ...base.curves.flat(),
  ];
  if (!allPoints.length) {
    return (
      <Typography.Paragraph size="sm" color="muted">
        {t({
          en: 'This construction uses GeoGebra commands this renderer does not cover yet.',
          zh: '该构造包含当前渲染器暂不支持的 GeoGebra 命令。',
        })}
      </Typography.Paragraph>
    );
  }
  const xs = allPoints.map((p) => p.x);
  const ys = allPoints.map((p) => p.y);
  const pad = (values: number[]) => {
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    return { center: min + (max - min) / 2, span: span * 1.3 };
  };
  const xRange = pad(xs);
  const yRange = pad(ys);
  const width = 640;
  const height = 400;
  // One unit must have the same length in both directions to preserve angles.
  const scale = Math.min(width / xRange.span, height / yRange.span);
  const sx = (x: number) => width / 2 + (x - xRange.center) * scale;
  const sy = (y: number) => height / 2 - (y - yRange.center) * scale;
  const changePoint = (label: string, point: GeoPoint) => {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    setOverrides((previous) => new Map(previous).set(label, point));
  };
  const extension = Math.hypot(width, height) / scale;
  const extendLine = ([a, b]: [GeoPoint, GeoPoint]) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const reach = extension / (Math.hypot(dx, dy) || 1);
    return [
      { x: a.x - dx * reach, y: a.y - dy * reach },
      { x: a.x + dx * reach, y: a.y + dy * reach },
    ] as const;
  };

  return (
    <div className={styles.surfaceSemantic}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        focusable="false"
        aria-label={
          spec.accessibilitySummary ||
          spec.title ||
          t({ en: 'Geometric construction', zh: '几何构造' })
        }
        className={figureStyles.geoSvg}
        onPointerMove={(event) => {
          const active = drag.current;
          if (!active || event.pointerId !== active.pointer) return;
          const matrix = svgRef.current?.getScreenCTM();
          if (!matrix) return;
          const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
            matrix.inverse(),
          );
          const x = Math.max(0, Math.min(width, point.x));
          const y = Math.max(0, Math.min(height, point.y));
          changePoint(active.point, {
            x: xRange.center + (x - width / 2) / scale,
            y: yRange.center - (y - height / 2) / scale,
          });
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        {scene.polygons.map((polygon, index) => (
          <polygon
            key={`poly-${index}`}
            className={styles.geoPolygon}
            points={polygon.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')}
          />
        ))}
        {scene.circles.map((circle, index) => (
          <circle
            key={`circle-${index}`}
            className={figureStyles.geoShape}
            cx={sx(circle.center.x)}
            cy={sy(circle.center.y)}
            r={circle.radius * scale}
          />
        ))}
        {scene.lines.map(([a, b], index) => {
          const [p, q] = extendLine([a, b]);
          return (
            <line
              key={`line-${index}`}
              className={figureStyles.geoStroke}
              x1={sx(p.x)}
              y1={sy(p.y)}
              x2={sx(q.x)}
              y2={sy(q.y)}
            />
          );
        })}
        {scene.rays.map(([a, b], index) => {
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const reach = extension / (Math.hypot(dx, dy) || 1);
          return (
            <line
              key={`ray-${index}`}
              className={figureStyles.geoStroke}
              x1={sx(a.x)}
              y1={sy(a.y)}
              x2={sx(a.x + dx * reach)}
              y2={sy(a.y + dy * reach)}
            />
          );
        })}
        {scene.segments.map(([a, b], index) => (
          <line
            key={`seg-${index}`}
            className={figureStyles.geoStroke}
            x1={sx(a.x)}
            y1={sy(a.y)}
            x2={sx(b.x)}
            y2={sy(b.y)}
          />
        ))}
        {scene.vectors.map(([a, b], index) => (
          <line
            key={`vec-${index}`}
            className={figureStyles.geoVector}
            x1={sx(a.x)}
            y1={sy(a.y)}
            x2={sx(b.x)}
            y2={sy(b.y)}
            markerEnd={`url(#${arrowId})`}
          />
        ))}
        {scene.curves.map((curve, index) => (
          <path
            key={`curve-${index}`}
            className={figureStyles.geoCurve}
            data-geo-curve
            d={curve
              .map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`)
              .join(' ')}
          />
        ))}
        {[...scene.points.values()].map((point) => (
          <g key={point.label}>
            <circle className={figureStyles.geoPoint} cx={sx(point.x)} cy={sy(point.y)} r={4} />
            <text className={figureStyles.geoLabel} x={sx(point.x) + 7} y={sy(point.y) - 7}>
              {point.label}
            </text>
            {scene.free.has(point.label) && (
              <circle
                className={figureStyles.geoPointHandle}
                cx={sx(point.x)}
                cy={sy(point.y)}
                r={14}
                fill="transparent"
                onPointerDown={(event) => {
                  if (!event.isPrimary || event.button !== 0) return;
                  event.preventDefault();
                  svgRef.current?.setPointerCapture(event.pointerId);
                  drag.current = { point: point.label, pointer: event.pointerId };
                }}
              />
            )}
          </g>
        ))}
        <defs>
          <marker
            id={arrowId}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="10"
            markerHeight="10"
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path d="M0,0 L10,5 L0,10 z" className={figureStyles.geoArrowHead} />
          </marker>
        </defs>
      </svg>
      {scene.free.size > 0 && (
        <details className={styles.surfaceAccordionItem}>
          <summary>{t({ en: 'Point coordinates', zh: '点坐标' })}</summary>
          <div className={styles.surfaceAccordionBody}>
            {[...scene.free].map((label) => {
              const point = scene.points.get(label);
              if (!point) return null;
              return (
                <div className="flex items-center flex-wrap" style={{ gap: 8 }} key={label}>
                  <Typography.Paragraph size="sm">{label}</Typography.Paragraph>
                  {(['x', 'y'] as const).map((axis) => (
                    <NumberInput
                      key={axis}
                      size="xs"
                      w={106}
                      aria-label={label + ' ' + axis}
                      value={Number(point[axis].toPrecision(6))}
                      hideControls
                      onChange={(value) => {
                        if (typeof value === 'number' && Math.abs(value) <= 1e9)
                          changePoint(label, { ...point, [axis]: value });
                      }}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </details>
      )}
      {scene.unsupported.length > 0 && (
        <Typography.Paragraph size="xs" color="muted" style={{ marginTop: 4 }}>
          {t({ en: 'Not drawn: ', zh: '未绘制：' })}
          {scene.unsupported.slice(0, 3).join(' · ')}
        </Typography.Paragraph>
      )}
      {scene.omitted > 0 && (
        <Typography.Paragraph size="xs" color="muted">
          {t({
            en: `Only the first 120 construction commands are shown (${scene.omitted} omitted).`,
            zh: `仅显示前 120 条构造指令（已省略 ${scene.omitted} 条）。`,
          })}
        </Typography.Paragraph>
      )}
    </div>
  );
}
