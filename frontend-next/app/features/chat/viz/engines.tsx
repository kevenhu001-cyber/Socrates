import { Box, Group, Stack, Text } from '@mantine/core';
import { useEffect, useRef } from 'react';
import { useLanguage } from '../../../lib/language';
import type { VizSpec } from './spec';
import styles from '../chat.module.css';

/* Minimal Plotly surface: only the calls the paper_chart renderer makes.
   `plotly.js-dist-min` ships no types, so the used slice is declared here
   rather than importing the full (large) typings. */
interface PlotlyLike {
  newPlot: (
    element: HTMLElement,
    data: Record<string, unknown>[],
    layout: Record<string, unknown>,
    config: Record<string, unknown>,
  ) => Promise<unknown>;
  purge: (element: HTMLElement) => void;
}

/* The dist-min package ships its own (strict) typings; the renderer only
   needs newPlot/purge, so the import is narrowed through unknown. */
import type * as ThreeTypes from 'three';

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function arrayOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function textOf(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

/** `paper_chart`: publication-style Plotly figure. Accepts both the shared
 *  spec shape ({categories, series:[{data,kind,name}], xLabel, yLabel}) and
 *  a native Plotly {data, layout} payload. */
export function PlotlyChart({ spec }: { spec: VizSpec }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let cancelled = false;
    let Plotly: PlotlyLike | null = null;

    (async () => {
      const module = await import('plotly.js-dist-min');
      const plotly = module.default as unknown as PlotlyLike;
      Plotly = plotly;
      if (cancelled || !host.current) return;
      const payload = spec.payload;
      let traces: Record<string, unknown>[];
      let layout: Record<string, unknown>;
      if (Array.isArray(payload.data)) {
        traces = payload.data.map(recordOf);
        layout = { ...recordOf(payload.layout) };
      } else {
        const categories = arrayOf(payload.categories).map(textOf);
        traces = arrayOf(payload.series).map((entry, index) => {
          const series = recordOf(entry);
          const data = arrayOf(series.data);
          const kind = textOf(series.kind);
          return {
            x: categories.length ? categories : data.map((_, i) => i + 1),
            y: data,
            type: kind === 'bar' ? 'bar' : 'scatter',
            ...(kind === 'scatter' ? { mode: 'markers' } : kind === 'bar' ? {} : { mode: 'lines+markers' }),
            name: textOf(series.name) || `Series ${index + 1}`,
            line: { width: 2.2 },
          };
        });
        layout = {
          xaxis: { title: { text: textOf(payload.xLabel) || 'x' }, automargin: true },
          yaxis: { title: { text: textOf(payload.yLabel) || 'y' }, automargin: true },
          legend: { orientation: 'h', y: 1.08 },
        };
      }
      await plotly.newPlot(element, traces, {
        autosize: true,
        margin: { l: 48, r: 16, t: 16, b: 44 },
        paper_bgcolor: 'transparent',
        plot_bgcolor: 'transparent',
        font: { size: 12 },
        hovermode: 'closest',
        ...layout,
      }, {
        responsive: true,
        displaylogo: false,
        scrollZoom: true,
        modeBarButtonsToRemove: ['sendDataToCloud', 'lasso2d', 'select2d'],
      });
    })().catch(() => {
      // The card keeps its title/caption; a failed engine load degrades to
      // the figure frame instead of an unhandled rejection in the turn.
    });

    return () => {
      cancelled = true;
      try { Plotly?.purge(element); } catch { /* already gone */ }
    };
  }, [spec]);

  return <div ref={host} className={styles.surfaceVizPlotly} role="img"
    aria-label={spec.accessibilitySummary || spec.title || undefined} />;
}

/** `geometry_3d`: orbitable Three.js scene built from payload objects
 *  ({type:'box'|'sphere'|'cylinder'|'cone', size:[w,h,d], position:[x,y,z]}). */
export function ThreeScene({ spec }: { spec: VizSpec }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let disposed = false;
    let frame = 0;
    let cleanup: (() => void) | undefined;

    (async () => {
      const [THREE, controlsModule] = await Promise.all([
        import('three'),
        import('three/addons/controls/OrbitControls.js'),
      ]);
      if (disposed || !host.current) return;
      const width = Math.max(element.clientWidth, 320);
      const height = 320;
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 1000);
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
      element.appendChild(renderer.domElement);

      scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 2.1));
      const key = new THREE.DirectionalLight(0xffffff, 2.5);
      key.position.set(5, 8, 4);
      scene.add(key);
      scene.add(new THREE.GridHelper(12, 12, 0x8893a5, 0x475569));

      const material = new THREE.MeshStandardMaterial({
        color: 0x4f78dd, roughness: 0.42, metalness: 0.05, transparent: true, opacity: 0.92,
      });
      const group = new THREE.Group();
      for (const raw of arrayOf(spec.payload.objects)) {
        const object = recordOf(raw);
        const size = arrayOf(object.size).map((value) => Number(value) || 1);
        let geometry: ThreeTypes.BufferGeometry;
        if (object.type === 'sphere') geometry = new THREE.SphereGeometry(size[0] || 1, 40, 24);
        else if (object.type === 'cylinder') geometry = new THREE.CylinderGeometry(size[0] || 1, size[0] || 1, size[1] || 2, 36);
        else if (object.type === 'cone') geometry = new THREE.ConeGeometry(size[0] || 1, size[1] || 2, 36);
        else geometry = new THREE.BoxGeometry(size[0] || 1, size[1] || 1, size[2] || 1);
        const mesh = new THREE.Mesh(geometry, material.clone());
        const position = arrayOf(object.position).map((value) => Number(value) || 0);
        mesh.position.set(position[0] || 0, position[1] || 0.5, position[2] || 0);
        group.add(mesh);
      }
      scene.add(group);
      material.dispose();

      const bounds = new THREE.Box3().setFromObject(group);
      const sphere = bounds.getBoundingSphere(new THREE.Sphere());
      const distance = Math.max(sphere.radius, 0.1) / Math.sin((42 * Math.PI) / 360) * 1.15;
      camera.position
        .copy(sphere.center)
        .add(new THREE.Vector3(6, 5, 8).normalize().multiplyScalar(distance));
      camera.lookAt(sphere.center);

      const controls = new controlsModule.OrbitControls(camera, renderer.domElement);
      controls.target.copy(sphere.center);
      const draw = () => {
        frame = 0;
        if (!disposed) {
          controls.update();
          renderer.render(scene, camera);
        }
      };
      const invalidate = () => { if (!frame && !document.hidden) frame = requestAnimationFrame(draw); };
      controls.addEventListener('change', invalidate);
      const resize = new ResizeObserver(() => {
        const nextWidth = element.clientWidth;
        if (!nextWidth) return;
        camera.aspect = nextWidth / height;
        camera.updateProjectionMatrix();
        renderer.setSize(nextWidth, height, false);
        invalidate();
      });
      resize.observe(element);
      invalidate();

      cleanup = () => {
        resize.disconnect();
        controls.dispose();
        cancelAnimationFrame(frame);
        scene.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.geometry.dispose();
            const materialRef = child.material;
            if (Array.isArray(materialRef)) materialRef.forEach((entry) => entry.dispose());
            else materialRef.dispose();
          }
        });
        renderer.dispose();
        renderer.domElement.remove();
      };
    })().catch(() => {
      // Same degradation contract as PlotlyChart above.
    });

    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [spec]);

  return <div ref={host} className={styles.surfaceVizThree} role="img"
    aria-label={spec.accessibilitySummary || spec.title || undefined} />;
}

interface SemanticItem {
  label: string;
  value?: string;
  detail?: string;
  numeric?: number;
}

function semanticItems(payload: Record<string, unknown>): SemanticItem[] {
  const candidates = [payload.items, payload.entries, payload.steps, payload.events, payload.marks]
    .map(arrayOf)
    .filter((entry) => entry.length);
  const source: unknown[] = candidates[0] ?? [];
  return source.map((entry) => {
    const item = recordOf(entry);
    const numeric = typeof item.value === 'number' ? item.value
      : typeof item.at === 'number' ? item.at : undefined;
    return {
      label: textOf(item.label) || textOf(item.title) || textOf(item.name) || textOf(item.value),
      value: numeric == null ? textOf(item.value) || undefined : undefined,
      detail: textOf(item.detail) || textOf(item.description) || undefined,
      numeric,
    };
  }).filter((item) => item.label);
}

/** Semantic SVG templates (timeline/process/comparison/number_line). The
 *  legacy client drew bespoke SVG layouts; this renders the same payloads
 *  as accessible HTML so no figure degrades to a placeholder. */
export function SemanticFigure({ spec }: { spec: VizSpec }) {
  const t = useLanguage();
  const items = semanticItems(spec.payload);
  if (!items.length) {
    return <Text size="sm" c="dimmed">
      {t({ en: 'This figure has no readable data.', zh: '该图形没有可读数据。' })}
    </Text>;
  }

  if (spec.template === 'number_line') {
    const values = items.map((item) => item.numeric).filter((value): value is number => value != null);
    const declaredMin = Number(spec.payload.min);
    const declaredMax = Number(spec.payload.max);
    const min = Number.isFinite(declaredMin) ? declaredMin : Math.min(...values, 0);
    const max = Number.isFinite(declaredMax) ? declaredMax : Math.max(...values, 1);
    const span = max - min || 1;
    return <Box className={styles.surfaceSemantic} role="img"
      aria-label={spec.accessibilitySummary || spec.title || undefined}>
      <div className={styles.semanticNumberLine}>
        <div className={styles.semanticAxis} aria-hidden />
        {items.map((item, index) => {
          const value = item.numeric ?? min;
          const left = `${Math.min(100, Math.max(0, ((value - min) / span) * 100))}%`;
          return <span key={index} className={styles.semanticTick} style={{ left }}>
            <span className={styles.semanticTickMark} aria-hidden />
            <span className={styles.semanticTickLabel}>{item.label}</span>
          </span>;
        })}
      </div>
      <Text size="xs" c="dimmed">{min} – {max}</Text>
    </Box>;
  }

  if (spec.template === 'process') {
    return <Group gap="xs" className={styles.surfaceSemantic} role="img"
      aria-label={spec.accessibilitySummary || spec.title || undefined}>
      {items.map((item, index) => (
        <Group key={index} gap="xs" wrap="nowrap">
          {index > 0 && <Text aria-hidden c="dimmed">→</Text>}
          <Box className={styles.semanticStep}>
            <Text size="sm" fw={600}>{item.label}</Text>
            {item.detail && <Text size="xs" c="dimmed">{item.detail}</Text>}
            {item.value && <Text size="xs">{item.value}</Text>}
          </Box>
        </Group>
      ))}
    </Group>;
  }

  if (spec.template === 'comparison') {
    return <div className={styles.surfaceSemantic} role="img"
      aria-label={spec.accessibilitySummary || spec.title || undefined}>
      <div className={styles.semanticCompare}>
        {items.map((item, index) => (
          <Box key={index} className={styles.semanticCompareCard}>
            <Text size="sm" fw={600}>{item.label}</Text>
            {item.value && <Text size="sm">{item.value}</Text>}
            {item.detail && <Text size="xs" c="dimmed">{item.detail}</Text>}
          </Box>
        ))}
      </div>
    </div>;
  }

  /* timeline (default) */
  return <Stack gap={0} className={styles.surfaceSemantic} role="img"
    aria-label={spec.accessibilitySummary || spec.title || undefined}>
    {items.map((item, index) => (
      <div key={index} className={styles.semanticTimelineRow} data-last={index === items.length - 1 || undefined}>
        <span className={styles.semanticTimelineDot} aria-hidden />
        <div>
          <Text size="sm">{item.label}{item.value ? ` — ${item.value}` : ''}</Text>
          {item.detail && <Text size="xs" c="dimmed">{item.detail}</Text>}
        </div>
      </div>
    ))}
  </Stack>;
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
      scene.points.set(lhs, { label: lhs, x: Number(coordinate[1]), y: Number(coordinate[2]) });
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
      if (!Number.isFinite(radius)) { scene.unsupported.push(command); continue; }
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
  const scene = parseGeoCommands(spec.payload.commands);
  const allPoints: GeoPoint[] = [
    ...scene.points.values(),
    ...scene.segments.flat(),
    ...scene.lines.flat(),
    ...scene.circles.map((c) => c.center),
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
    const min = Math.min(...values, 0);
    const max = Math.max(...values, 0);
    const span = max - min || 1;
    return { min: min - span * 0.15, max: max + span * 0.15 };
  };
  const xRange = pad(xs);
  const yRange = pad(ys);
  const width = 640;
  const height = 400;
  const sx = (x: number) => ((x - xRange.min) / (xRange.max - xRange.min || 1)) * width;
  const sy = (y: number) => height - ((y - yRange.min) / (yRange.max - yRange.min || 1)) * height;
  const extendLine = ([a, b]: [GeoPoint, GeoPoint]) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const scale = 1000 / Math.max(Math.hypot(dx, dy), 1e-9);
    return [
      { x: a.x - dx * scale, y: a.y - dy * scale },
      { x: a.x + dx * 2 * scale, y: a.y + dy * 2 * scale },
    ] as const;
  };

  return <Box className={styles.surfaceSemantic} role="img"
    aria-label={spec.accessibilitySummary || spec.title || undefined}>
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet"
      className={styles.geoSvg}>
      {scene.polygons.map((polygon, index) => (
        <polygon key={`poly-${index}`} className={styles.geoPolygon}
          points={polygon.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')} />
      ))}
      {scene.circles.map((circle, index) => (
        <circle key={`circle-${index}`} className={styles.geoShape}
          cx={sx(circle.center.x)} cy={sy(circle.center.y)}
          r={(circle.radius / (xRange.max - xRange.min || 1)) * width} />
      ))}
      {scene.lines.map(([a, b], index) => {
        const [p, q] = extendLine([a, b]);
        return <line key={`line-${index}`} className={styles.geoStroke}
          x1={sx(p.x)} y1={sy(p.y)} x2={sx(q.x)} y2={sy(q.y)} />;
      })}
      {scene.rays.map(([a, b], index) => {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const scale = 1000 / Math.max(Math.hypot(dx, dy), 1e-9);
        return <line key={`ray-${index}`} className={styles.geoStroke}
          x1={sx(a.x)} y1={sy(a.y)} x2={sx(a.x + dx * scale)} y2={sy(a.y + dy * scale)} />;
      })}
      {scene.segments.map(([a, b], index) => (
        <line key={`seg-${index}`} className={styles.geoStroke}
          x1={sx(a.x)} y1={sy(a.y)} x2={sx(b.x)} y2={sy(b.y)} />
      ))}
      {scene.vectors.map(([a, b], index) => (
        <line key={`vec-${index}`} className={styles.geoVector}
          x1={sx(a.x)} y1={sy(a.y)} x2={sx(b.x)} y2={sy(b.y)} markerEnd="url(#socrates-geo-arrow)" />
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
        <marker id="socrates-geo-arrow" viewBox="0 0 10 10" refX="9" refY="5"
          markerWidth="7" markerHeight="7" orient="auto-start-reverse">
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
