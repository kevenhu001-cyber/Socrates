import { useResolvedAppearance } from '../../../lib/display';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLanguage } from '../../../lib/language';
import type { VizSpec } from './spec';
import { installVisualizationMath } from './typesetMath';
import { VIZ_FONT_FAMILY } from './options';
import { chartPalette } from './themeColors';
import { FigureStatus, FigureFailure } from './FigureCard';
import { Button as HeroButton } from '@heroui/react/button';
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

type DisposableMaterial = { dispose: () => void };

function disposeMaterial(material: DisposableMaterial | DisposableMaterial[]) {
  if (Array.isArray(material)) {
    for (const entry of material) entry.dispose();
    return;
  }
  material.dispose();
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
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
export function PlotlyChart({ spec }: Readonly<{ spec: VizSpec }>) {
  const host = useRef<HTMLDivElement>(null);
  const t = useLanguage();
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const dark = useResolvedAppearance() === 'dark';

  useEffect(() => {
    if (phase === 'ready' && host.current) return installVisualizationMath(host.current);
  }, [phase]);

  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    setPhase('loading');
    let cancelled = false;
    let Plotly: PlotlyLike | null = null;

    (async () => {
      /* The contract caps paper_chart at line/bar/scatter series, which the
         basic dist covers exactly (scatter traces carry both line and marker
         modes). The full dist cost 4.6 MB raw / 1.4 MB gzip for GL, map and
         finance traces the template never emits. */
      const module = await import('plotly.js-basic-dist-min');
      const plotly = module.default as unknown as PlotlyLike;
      Plotly = plotly;
      if (cancelled || !host.current) return;
      const palette = chartPalette(dark);
      const seriesColors = [
        palette.primary,
        palette.secondary,
        palette.comparison,
        palette.highlight,
        palette.baseline,
      ];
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
          const color = seriesColors[index % seriesColors.length];
          let mode: { mode?: string } = {};
          if (kind === 'scatter') mode = { mode: 'markers' };
          else if (kind !== 'bar') mode = { mode: 'lines+markers' };
          return {
            x: categories.length ? categories : data.map((_, i) => i + 1),
            y: data,
            type: kind === 'bar' ? 'bar' : 'scatter',
            ...mode,
            name: textOf(series.name) || `Series ${index + 1}`,
            line: { width: 2.2, color },
            marker: { color },
          };
        });
        layout = {
          xaxis: { title: { text: textOf(payload.xLabel) || 'x' }, automargin: true },
          yaxis: { title: { text: textOf(payload.yLabel) || 'y' }, automargin: true },
          legend: { orientation: 'h', y: 1.08 },
        };
      }
      const text = palette.text;
      const muted = palette.muted;
      const grid = palette.grid;
      const categories = arrayOf(payload.categories).map(textOf);
      const longestCategory = categories.reduce((max, value) => Math.max(max, value.length), 0);
      let tickangle = 0;
      if (categories.length > 10) tickangle = -40;
      else if (categories.length > 6 && longestCategory > 18) tickangle = -28;
      const themed = {
        autosize: true,
        margin: { l: 48, r: 16, t: 16, b: tickangle ? 76 : 44 },
        paper_bgcolor: 'transparent',
        plot_bgcolor: 'transparent',
        font: { family: VIZ_FONT_FAMILY, color: text, size: 12 },
        hovermode: 'closest',
        xaxis: { gridcolor: grid, zerolinecolor: muted, automargin: true, tickangle },
        yaxis: { gridcolor: grid, zerolinecolor: muted, automargin: true },
        legend: { orientation: 'h', y: 1.08 },
      };
      await plotly.newPlot(
        element,
        traces,
        {
          ...themed,
          ...layout,
          xaxis: { ...themed.xaxis, ...(layout.xaxis as Record<string, unknown> | undefined) },
          yaxis: { ...themed.yaxis, ...(layout.yaxis as Record<string, unknown> | undefined) },
        },
        {
          responsive: true,
          displaylogo: false,
          scrollZoom: true,
          displayModeBar: false,
        },
      );
      if (!cancelled) setPhase('ready');
    })().catch(() => {
      if (!cancelled) setPhase('error');
    });

    return () => {
      cancelled = true;
      try {
        Plotly?.purge(element);
      } catch {
        /* empty-catch: intentional — the Plotly element is already gone */
      }
    };
  }, [dark, spec, attempt]);

  return (
    <div className={styles.chartViewport}>
      <figure
        ref={host}
        className={styles.surfaceVizPlotly}
        data-render-pending={phase !== 'ready' || undefined}
        aria-label={spec.accessibilitySummary || spec.title || undefined}
      />
      {phase !== 'ready' &&
        (phase === 'loading' ? (
          <FigureStatus className={styles.chartStageStatus}>
            {t({ en: 'Drawing chart…', zh: '正在绘制图表…' })}
          </FigureStatus>
        ) : (
          <div className={styles.vizFail}>
            <FigureFailure
              actions={
              <HeroButton
                variant="ghost"
                size="sm"
                onPress={() => {
                  setPhase('loading');
                  setAttempt((value) => value + 1);
                }}
              >
                {t({ en: 'Retry', zh: '重试' })}
              </HeroButton>
            }
          >
            {t({ en: 'This chart could not be drawn.', zh: '该图表无法绘制。' })}
          </FigureFailure>
          </div>
        ))}
    </div>
  );
}

/** `geometry_3d`: orbitable Three.js scene built from payload objects
 *  ({type:'box'|'sphere'|'cylinder'|'cone', size:[w,h,d], position:[x,y,z]}). */
export function ThreeScene({ spec }: Readonly<{ spec: VizSpec }>) {
  const host = useRef<HTMLDivElement>(null);
  const dark = useResolvedAppearance() === 'dark';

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
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';

      scene.add(new THREE.HemisphereLight(0xffffff, dark ? 0x273149 : 0xdbe2ea, dark ? 2.1 : 1.7));
      const key = new THREE.DirectionalLight(0xffffff, 2.5);
      key.position.set(5, 8, 4);
      scene.add(key);
      scene.add(
        new THREE.GridHelper(12, 12, dark ? 0x8893a5 : 0xb8c0cc, dark ? 0x475569 : 0xd7dde6),
      );

      const material = new THREE.MeshStandardMaterial({
        color: 0x4f78dd,
        roughness: 0.42,
        metalness: 0.05,
        transparent: true,
        opacity: 0.92,
      });
      const group = new THREE.Group();
      for (const raw of arrayOf(spec.payload.objects)) {
        const object = recordOf(raw);
        const size = arrayOf(object.size).map((value) => Number(value) || 1);
        let geometry: ThreeTypes.BufferGeometry;
        if (object.type === 'sphere') geometry = new THREE.SphereGeometry(size[0] || 1, 40, 24);
        else if (object.type === 'cylinder')
          geometry = new THREE.CylinderGeometry(size[0] || 1, size[0] || 1, size[1] || 2, 36);
        else if (object.type === 'cone')
          geometry = new THREE.ConeGeometry(size[0] || 1, size[1] || 2, 36);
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
      const distance = (Math.max(sphere.radius, 0.1) / Math.sin((42 * Math.PI) / 360)) * 1.15;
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
      const invalidate = () => {
        if (!frame && !document.hidden) frame = requestAnimationFrame(draw);
      };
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
      draw();
      element.appendChild(renderer.domElement);

      cleanup = () => {
        resize.disconnect();
        controls.dispose();
        renderer.domElement.removeEventListener('socrates-capture-figure', capture);
        cancelAnimationFrame(frame);
        scene.traverse((child) => {
          if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
            child.geometry.dispose();
            disposeMaterial(child.material);
          }
        });
        renderer.dispose();
        renderer.forceContextLoss();
        renderer.domElement.remove();
      };
    })().catch(() => {
      // Keep the figure frame when WebGL is unavailable.
    });

    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [dark, spec]);

  return (
    <figure
      ref={host}
      className={styles.surfaceVizThree}
      aria-label={spec.accessibilitySummary || spec.title || undefined}
    />
  );
}
