import { Box, Text } from '@mantine/core';
import { useId } from 'react';
import { useLanguage } from '../../../lib/language';
import type { VizSpec } from './spec';
import styles from '../chat.module.css';

function arrayOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function textOf(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

/* ──math_construction (GeoGebra commands, native SVG subset)──────────────
   The legacy client embeds the GeoGebra applet from a CDN. In this shell
   that fights the CSP/external-host posture, so the common construction
   vocabulary is interpreted directly: point assignments, Segment / Line /
   Ray / Circle / Polygon / Midpoint / Vector, and f(x)=… curves sampled
   from a small arithmetic evaluator. Anything outside the subset is
   listed under the figure instead of silently vanishing. */

type GeoPoint = { x: number; y: number };

function evalArithmetic(source: string, xValue: number): number | null {
  const tokens: Array<number | string> = [];
  const pattern = /\s*(\d+(?:\.\d+)?|\.\d+|[xX+\-*/^()])/g;
  let match: RegExpExecArray | null;
  let consumed = 0;
  while ((match = pattern.exec(source))) {
    consumed = pattern.lastIndex;
    const raw = match[1]!;
    tokens.push(raw === 'x' || raw === 'X' ? xValue : /^[0-9.]/.test(raw) ? Number(raw) : raw);
  }
  if (source.slice(consumed).trim()) return null;
  let position = 0;
  const peek = () => tokens[position];
  function parseExpression(): number {
    let value = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = tokens[position++];
      const rhs = parseTerm();
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  }
  function parseTerm(): number {
    let value = parseUnary();
    while (peek() === '*' || peek() === '/') {
      const op = tokens[position++];
      const rhs = parseUnary();
      value = op === '*' ? value * rhs : value / rhs;
    }
    return value;
  }
  function parseUnary(): number {
    if (peek() === '-') { position++; return -parseUnary(); }
    if (peek() === '+') { position++; return parseUnary(); }
    return parsePower();
  }
  function parsePower(): number {
    const base = parseAtom();
    if (peek() === '^') {
      position++;
      return Math.pow(base, parseUnary());
    }
    return base;
  }
  function parseAtom(): number {
    const token = tokens[position++];
    if (token === '(') {
      const value = parseExpression();
      if (tokens[position++] !== ')') throw new Error('unbalanced');
      return value;
    }
    if (typeof token === 'number') return token;
    throw new Error('bad token');
  }
  try {
    const value = parseExpression();
    return position === tokens.length && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

interface GeoScene {
  points: Map<string, GeoPoint & { label: string }>;
  segments: Array<[GeoPoint, GeoPoint]>;
  lines: Array<[GeoPoint, GeoPoint]>;
  rays: Array<[GeoPoint, GeoPoint]>;
  circles: Array<{ center: GeoPoint; radius: number }>;
  polygons: GeoPoint[][];
  vectors: Array<[GeoPoint, GeoPoint]>;
  curves: GeoPoint[][];
  unsupported: string[];
}

function parseGeoCommands(commands: unknown): GeoScene {
  const scene: GeoScene = {
    points: new Map(), segments: [], lines: [], rays: [],
    circles: [], polygons: [], vectors: [], curves: [], unsupported: [],
  };
  const pointOf = (name: string) => scene.points.get(name.trim());
  const argsOf = (body: string) => body.split(',').map((part) => part.trim());

  for (const raw of arrayOf(commands)) {
    if (typeof raw !== 'string') continue;
    const command = raw.trim();
    if (!command) continue;
    const assignment = /^([A-Za-z][\w']*)\s*=\s*([\s\S]+)$/.exec(command);
    const lhs = assignment?.[1];
    const rhs = assignment?.[2].trim() ?? command;

    const coordinate = /^\((-?[\d.]+)\s*,\s*(-?[\d.]+)\)$/.exec(rhs);
    if (lhs && coordinate) {
      const x = Number(coordinate[1]);
      const y = Number(coordinate[2]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) { scene.unsupported.push(command); continue; }
      scene.points.set(lhs, { label: lhs, x, y });
      continue;
    }
    const fn = /^([A-Za-z]+)\(([\s\S]*)\)$/.exec(rhs);
    if (!fn) {
      scene.unsupported.push(command);
      continue;
    }
    const name = fn[1]!.toLowerCase();
    const body = fn[2]!;
    if (name === 'segment' || name === 'line' || name === 'ray' || name === 'vector') {
      const [a, b] = argsOf(body);
      const pa = a ? pointOf(a) : undefined;
      const pb = b ? pointOf(b) : undefined;
      if (!pa || !pb) { scene.unsupported.push(command); continue; }
      if (name === 'segment') scene.segments.push([pa, pb]);
      else if (name === 'line') scene.lines.push([pa, pb]);
      else if (name === 'ray') scene.rays.push([pa, pb]);
      else scene.vectors.push([pa, pb]);
      continue;
    }
    if (name === 'circle') {
      const [centerName, second] = argsOf(body);
      const center = centerName ? pointOf(centerName) : undefined;
      if (!center || !second) { scene.unsupported.push(command); continue; }
      const onCircle = pointOf(second);
      const radius = onCircle
        ? Math.hypot(onCircle.x - center.x, onCircle.y - center.y)
        : Number(second);
      if (!Number.isFinite(radius) || radius <= 0) { scene.unsupported.push(command); continue; }
      scene.circles.push({ center, radius });
      continue;
    }
    if (name === 'polygon') {
      const vertices = argsOf(body).map(pointOf).filter((p): p is GeoPoint & { label: string } => Boolean(p));
      if (vertices.length >= 3) scene.polygons.push(vertices);
      else scene.unsupported.push(command);
      continue;
    }
    if (name === 'midpoint') {
      const [a, b] = argsOf(body);
      const pa = a ? pointOf(a) : undefined;
      const pb = b ? pointOf(b) : undefined;
      if (!pa || !pb) { scene.unsupported.push(command); continue; }
      const label = lhs ?? `M${scene.points.size + 1}`;
      scene.points.set(label, { label, x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 });
      continue;
    }
    scene.unsupported.push(command);
  }

  /* Function assignments f(x)=expr (also a bare f(x) command). */
  for (const raw of arrayOf(commands)) {
    if (typeof raw !== 'string') continue;
    const fn = /^(?:[A-Za-z][\w']*)\s*\(\s*x\s*\)\s*=\s*([\s\S]+)$/i.exec(raw.trim());
    if (!fn) continue;
    const expression = fn[1]!;
    const samples: GeoPoint[] = [];
    for (let step = 0; step <= 80; step++) {
      const x = -10 + step * 0.25;
      const y = evalArithmetic(expression, x);
      if (y != null && Math.abs(y) <= 40) samples.push({ x, y });
    }
    if (samples.length > 1) scene.curves.push(samples);
  }
  return scene;
}

export function GeoConstruction({ spec }: { spec: VizSpec }) {
  const t = useLanguage();
  const arrowId = `geo-arrow-${useId()}`;
  const scene = parseGeoCommands(spec.payload.commands);
  const allPoints: GeoPoint[] = [
    ...scene.points.values(),
    ...scene.segments.flat(),
    ...scene.lines.flat(),
    ...scene.rays.flat(),
    ...scene.vectors.flat(),
    ...scene.polygons.flat(),
    ...scene.circles.flatMap(({ center, radius }) => [
      { x: center.x - radius, y: center.y - radius }, { x: center.x + radius, y: center.y + radius },
    ]),
    ...scene.curves.flat(),
  ];
  if (!allPoints.length) {
    return <Text size="sm" c="dimmed">
      {t({ en: 'This construction uses GeoGebra commands this renderer does not cover yet.', zh: '该构造包含当前渲染器暂不支持的 GeoGebra 命令。' })}
    </Text>;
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

  return <Box className={styles.surfaceSemantic}>
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" role="img" focusable="false"
      aria-label={spec.accessibilitySummary || spec.title || t({ en: 'Geometric construction', zh: '几何构造' })}
      className={styles.geoSvg}>
      {scene.polygons.map((polygon, index) => (
        <polygon key={`poly-${index}`} className={styles.geoPolygon}
          points={polygon.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')} />
      ))}
      {scene.circles.map((circle, index) => (
        <circle key={`circle-${index}`} className={styles.geoShape}
          cx={sx(circle.center.x)} cy={sy(circle.center.y)}
          r={circle.radius * scale} />
      ))}
      {scene.lines.map(([a, b], index) => {
        const [p, q] = extendLine([a, b]);
        return <line key={`line-${index}`} className={styles.geoStroke}
          x1={sx(p.x)} y1={sy(p.y)} x2={sx(q.x)} y2={sy(q.y)} />;
      })}
      {scene.rays.map(([a, b], index) => {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const reach = extension / (Math.hypot(dx, dy) || 1);
        return <line key={`ray-${index}`} className={styles.geoStroke}
          x1={sx(a.x)} y1={sy(a.y)} x2={sx(a.x + dx * reach)} y2={sy(a.y + dy * reach)} />;
      })}
      {scene.segments.map(([a, b], index) => (
        <line key={`seg-${index}`} className={styles.geoStroke}
          x1={sx(a.x)} y1={sy(a.y)} x2={sx(b.x)} y2={sy(b.y)} />
      ))}
      {scene.vectors.map(([a, b], index) => (
        <line key={`vec-${index}`} className={styles.geoVector}
          x1={sx(a.x)} y1={sy(a.y)} x2={sx(b.x)} y2={sy(b.y)} markerEnd={`url(#${arrowId})`} />
      ))}
      {scene.curves.map((curve, index) => (
        <path key={`curve-${index}`} className={styles.geoCurve}
          d={curve.map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ')} />
      ))}
      {[...scene.points.values()].map((point) => (
        <g key={point.label}>
          <circle className={styles.geoPoint} cx={sx(point.x)} cy={sy(point.y)} r={4} />
          <text className={styles.geoLabel} x={sx(point.x) + 7} y={sy(point.y) - 7}>
            {point.label}
          </text>
        </g>
      ))}
      <defs>
        <marker id={arrowId} viewBox="0 0 10 10" refX="9" refY="5"
          markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" className={styles.geoArrowHead} />
        </marker>
      </defs>
    </svg>
    {scene.unsupported.length > 0 && (
      <Text size="xs" c="dimmed" mt={4}>
        {t({ en: 'Not drawn: ', zh: '未绘制：' })}
        {scene.unsupported.slice(0, 3).join(' · ')}
      </Text>
    )}
  </Box>;
}

/** `whiteboard`: the legacy client seeds a tldraw board with the payload's
 *  notes. In a transcript column a grid of the same sticky notes reads
 *  better and loads instantly; colors cycle like the board's presets. */
const WHITEBOARD_COLORS = [
  'var(--mantine-color-yellow-2)',
  'var(--mantine-color-blue-2)',
  'var(--mantine-color-green-2)',
  'var(--mantine-color-violet-2)',
] as const;

export function WhiteboardNotes({ spec }: { spec: VizSpec }) {
  const t = useLanguage();
  const seeds = arrayOf(spec.payload.nodes).length ? spec.payload.nodes : spec.payload.items;
  const notes = arrayOf(seeds).map((entry, index) => {
    const item = recordOf(entry);
    return {
      text: textOf(item.label) || textOf(item.detail) || textOf(item.title),
      detail: textOf(item.detail) && textOf(item.label) ? textOf(item.detail) : undefined,
      color: WHITEBOARD_COLORS[index % WHITEBOARD_COLORS.length]!,
    };
  }).filter((note) => note.text);
  if (!notes.length) {
    return <Text size="sm" c="dimmed">
      {t({ en: 'This whiteboard has no notes yet.', zh: '该白板还没有便签。' })}
    </Text>;
  }
  return <div className={styles.surfaceSemantic} role="img"
    aria-label={spec.accessibilitySummary || spec.title || undefined}>
    <div className={styles.whiteboardGrid}>
      {notes.map((note, index) => (
        <div key={index} className={styles.whiteboardNote} style={{ background: note.color }}>
          <Text size="sm" fw={note.detail ? 600 : 400}>{note.text}</Text>
          {note.detail && <Text size="xs" c="dimmed">{note.detail}</Text>}
        </div>
      ))}
    </div>
  </div>;
}
