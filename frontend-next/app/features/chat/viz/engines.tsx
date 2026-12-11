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
      const capture = () => renderer.render(scene, camera);
      renderer.domElement.addEventListener('socrates-capture-figure', capture);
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
        renderer.domElement.removeEventListener('socrates-capture-figure', capture);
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
