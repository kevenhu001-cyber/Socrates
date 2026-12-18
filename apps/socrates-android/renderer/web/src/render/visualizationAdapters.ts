import { whenFontsReady } from './fonts.ts';
import { truncateLabel } from './visualizationLabels.ts';
import { VIZ_FONT_FAMILY } from './visualizationOptions.ts';
import { ensureMermaid, ensurePlotly } from '../vendor/lazy.ts';
import { reportSwallow } from '../util/reportSwallow.ts';
import type { VizSpec } from './visualizationSpec.ts';
import { STRUCTURE_TEMPLATES } from './visualizationRendererKind.ts';
import type { GeoGebraApi } from '../types/vendorRuntime.ts';

export interface SpecializedVisualizationResult {
  handled: boolean;
  chart?: {
    dispatchAction?: (action?: unknown) => void;
    getDataURL: (options?: unknown) => string | Promise<string>;
  } | null;
  cleanup?: () => void;
}

let plotlyPromise: ReturnType<typeof ensurePlotly> | null = null;
let mermaidPromise: ReturnType<typeof ensureMermaid> | null = null;
let threePromise: Promise<
  [typeof import('three'), typeof import('three/addons/controls/OrbitControls.js')]
> | null = null;
type GeoGebraAppletConstructor = new (
  options: Record<string, unknown> & { appletOnLoad?: (api: GeoGebraApi) => void },
  useBrowser: boolean,
) => { inject(target: HTMLElement | string): void };
interface GeoGebraWindow {
  GGBApplet?: GeoGebraAppletConstructor;
}
let geogebraPromise: Promise<GeoGebraAppletConstructor> | undefined;
let geogebraSequence = 0;

export function usesSpecializedRenderer(template: string) {
  /* `function` is not specialized: it draws through the shared ECharts option
     builder so a slider-driven curve updates in place instead of remounting. */
  return (
    template === 'paper_chart' ||
    template === 'math_construction' ||
    template === 'geometry_3d' ||
    template === 'whiteboard' ||
    STRUCTURE_TEMPLATES.has(template)
  );
}

function cssColor(name: string, fallback: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

/* Charts bake theme colours into their SVG at mount time. Without a
   re-theme, a chart drawn in dark mode keeps near-white ticks and dark grid
   lines (Plotly) or dark-filled nodes (Mermaid) after the user switches to
   light, and vice versa. ECharts cards re-theme in visualization.js; this is
   the same hook for the specialised renderers. Returns a disconnect fn. */
function watchTheme(onChange: (mode: string | null) => void) {
  if (typeof MutationObserver === 'undefined') return;
  const themeKey = () =>
    ['data-mode', 'data-theme']
      .map((name) => document.documentElement.getAttribute(name))
      .join('|');
  let last = themeKey();
  const observer = new MutationObserver(() => {
    const mode = document.documentElement.getAttribute('data-mode');
    const next = themeKey();
    if (next === last) return;
    last = next;
    try {
      onChange(mode);
    } catch (error) {
      reportSwallow(error, 'visualizationAdapters.themeChange');
    }
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-mode', 'data-theme'],
  });
  return () => observer.disconnect();
}

function plotlyColors() {
  const isDark =
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-mode') === 'dark';
  return {
    text: cssColor('--ui-text-primary', isDark ? '#ededed' : '#1c2637'),
    muted: cssColor('--ui-text-tertiary', isDark ? '#a1a1a1' : '#68748a'),
    grid: isDark ? 'rgba(255, 255, 255, 0.08)' : '#edf1f5',
    primary: isDark ? '#3b82f6' : '#2563eb',
    secondary: isDark ? '#2dd4bf' : '#0d9488',
    comparison: isDark ? '#a78bfa' : '#7c3aed',
    highlight: isDark ? '#fbbf24' : '#f59e0b',
  };
}

/* Theme-dependent layout keys, flat so the same object feeds newPlot (via
   the nested form below) and Plotly.relayout. The modebar is pinned too:
   left to its default, Plotly derives it from paper_bgcolor 'transparent'
   and paints a 50% black bar with 30% white icons — a dark strip on every
   light chart (always visible on touch devices). */
function plotlyThemeUpdate(colors: {
  text: string;
  muted: string;
  grid: string;
  primary?: string;
}) {
  return {
    'font.color': colors.text,
    'xaxis.gridcolor': colors.grid,
    'xaxis.zerolinecolor': colors.muted,
    'yaxis.gridcolor': colors.grid,
    'yaxis.zerolinecolor': colors.muted,
    'modebar.bgcolor': 'rgba(0,0,0,0)',
    'modebar.color': colors.muted,
    'modebar.activecolor': colors.text,
  };
}

type ThreeGeometryObject = { type: string; size?: number[]; position?: number[] };
type ThreeRuntime = typeof import('three');
type ThreeGeometry = InstanceType<ThreeRuntime['SphereGeometry']>;
function geometryForThreeObject(THREE: ThreeRuntime, object: ThreeGeometryObject): ThreeGeometry {
  const size = object.size || [1, 1, 1];
  if (object.type === 'sphere') return new THREE.SphereGeometry(size[0] || 1, 40, 24);
  if (object.type === 'cylinder')
    return new THREE.CylinderGeometry(size[0] || 1, size[0] || 1, size[1] || 2, 36);
  if (object.type === 'cone') return new THREE.ConeGeometry(size[0] || 1, size[1] || 2, 36);
  return new THREE.BoxGeometry(size[0] || 1, size[1] || 1, size[2] || 1);
}

function addThreeObjects(
  THREE: ThreeRuntime,
  scene: InstanceType<ThreeRuntime['Object3D']>,
  material: InstanceType<ThreeRuntime['MeshStandardMaterial']>,
  objects: ThreeGeometryObject[],
) {
  objects.forEach((object) => {
    const mesh = new THREE.Mesh(geometryForThreeObject(THREE, object), material.clone());
    const position = object.position || [0, 0.5, 0];
    mesh.position.set(position[0] || 0, position[1] || 0, position[2] || 0);
    scene.add(mesh);
  });
}

export function plotlyTracesForVisualization(
  spec: VizSpec,
  _colors: {
    text?: string;
    muted?: string;
    grid?: string;
    primary: string;
    secondary?: string;
    comparison?: string;
    highlight?: string;
  },
) {
  /* Only `paper_chart` reaches Plotly. Ordinary curves, including every
     function graph, are drawn by the shared ECharts option builder; a second
     sampler here would be free to drift from it. */
  const categories = spec.payload.categories || [];
  return (spec.payload.series || []).map((series, index) => ({
    x: categories.length ? categories : series.data.map((_, i) => i + 1),
    y: series.data,
    type: series.kind === 'bar' ? 'bar' : 'scatter',
    mode:
      series.kind === 'scatter' ? 'markers' : series.kind === 'bar' ? undefined : 'lines+markers',
    name: series.name || `Series ${index + 1}`,
    line: { width: 2.2 },
  }));
}

function downloadSvgAdapter(stage: HTMLElement) {
  return {
    getDataURL() {
      const svg = stage.querySelector('svg');
      if (!svg) return '';
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    },
  };
}

async function mountPlotly(spec: VizSpec, stage: HTMLElement) {
  /* plotly UMD is copied as a static asset and
     injected only when a Plotly card mounts. */
  plotlyPromise ||= ensurePlotly().catch((error: unknown) => {
    plotlyPromise = null;
    throw error;
  });
  const Plotly = await plotlyPromise;
  const colors = plotlyColors();
  const traces = plotlyTracesForVisualization(spec, colors);
  const categories = spec.payload.categories || [];
  const longestCategory = categories.reduce<number>(
    (max, value) => Math.max(max, Array.from(String(value ?? '')).length),
    0,
  );
  const tickAngle =
    categories.length > 10 ? -40 : categories.length > 6 && longestCategory > 18 ? -28 : 0;
  await whenFontsReady('Inter');
  await Plotly.newPlot(
    stage,
    traces,
    {
      autosize: true,
      margin: { l: 58, r: 22, t: 24, b: tickAngle ? 96 : 58 },
      paper_bgcolor: 'transparent',
      plot_bgcolor: 'transparent',
      font: { family: VIZ_FONT_FAMILY, color: colors.text, size: 12 },
      xaxis: {
        title: { text: spec.payload.xLabel || 'x' },
        gridcolor: colors.grid,
        zerolinecolor: colors.muted,
        automargin: true,
        tickangle: tickAngle,
      },
      yaxis: {
        title: { text: spec.payload.yLabel || 'y' },
        gridcolor: colors.grid,
        zerolinecolor: colors.muted,
        automargin: true,
      },
      legend: { orientation: 'h', y: 1.08 },
      hovermode: 'closest',
      modebar: { bgcolor: 'rgba(0,0,0,0)', color: colors.muted, activecolor: colors.text },
    },
    {
      responsive: true,
      displaylogo: false,
      scrollZoom: true,
      modeBarButtonsToRemove: ['sendDataToCloud', 'lasso2d', 'select2d'],
    },
  );
  const stopWatchingTheme = watchTheme(() => {
    Plotly.relayout(stage, plotlyThemeUpdate(plotlyColors()));
  });
  return {
    handled: true,
    chart: {
      dispatchAction() {
        Plotly.relayout(stage, { 'xaxis.autorange': true, 'yaxis.autorange': true });
      },
      getDataURL() {
        return Plotly.toImage(stage, { format: 'png', width: 1400, height: 820, scale: 1 });
      },
    },
    cleanup() {
      stopWatchingTheme?.();
      Plotly.purge(stage);
    },
  };
}

function compactMermaidLabel(value: unknown, max = 48) {
  return truncateLabel(
    String(value ?? '')
      .replace(/\s+/g, ' ')
      .trim(),
    max,
  );
}

export function mermaidText(spec: VizSpec) {
  const payload = spec.payload || {};
  const nodes = payload.nodes || [];
  const edges = payload.edges || [];
  const safeId = (value: unknown) => `n_${String(value).replace(/[^a-zA-Z0-9_]/g, '_')}`;
  const safeLabel = (value: unknown) =>
    compactMermaidLabel(value)
      .replace(/[\r\n]/g, ' ')
      .replace(/[&<>;#"|]/g, (char) => `#${char.charCodeAt(0)};`);
  if (spec.template === 'sequence') {
    const participants = nodes.map(
      (node) => `participant ${safeId(node.id)} as ${safeLabel(node.label)}`,
    );
    const messages = edges.map(
      (edge) => `${safeId(edge.from)}->>${safeId(edge.to)}: ${safeLabel(edge.label || '')}`,
    );
    return ['sequenceDiagram', ...participants, ...messages].join('\n');
  }
  if (spec.template === 'state') {
    return [
      'stateDiagram-v2',
      ...nodes.map((node) => `state "${safeLabel(node.label)}" as ${safeId(node.id)}`),
      ...edges.map(
        (edge) =>
          `${safeId(edge.from)} --> ${safeId(edge.to)}${edge.label ? ` : ${safeLabel(edge.label)}` : ''}`,
      ),
    ].join('\n');
  }
  const direction =
    (payload as VizSpec['payload'] & { direction?: string }).direction === 'horizontal'
      ? 'LR'
      : 'TB';
  return [
    `flowchart ${direction}`,
    ...nodes.map((node) => `${safeId(node.id)}["${safeLabel(node.label)}"]`),
    ...edges.map(
      (edge) =>
        `${safeId(edge.from)} -->${edge.label ? `|"${safeLabel(edge.label)}"|` : ''} ${safeId(edge.to)}`,
    ),
  ].join('\n');
}

export function applyGeoGebraCommands(api: Pick<GeoGebraApi, 'evalCommand'>, commands: unknown) {
  if (commands === undefined || commands === null) return;
  if (!Array.isArray(commands)) throw new Error('Construction commands must be an array.');
  for (const [index, command] of commands.entries()) {
    if (typeof command !== 'string') throw new Error('Construction commands must be text.');
    const accepted = api.evalCommand(command);
    if (accepted === false)
      throw new Error(
        `Construction app rejected a command: ${command.slice(0, 120)} (command ${index + 1})`,
      );
  }
}

async function mountMermaid(
  spec: VizSpec,
  stage: HTMLElement,
): Promise<SpecializedVisualizationResult> {
  /* mermaid UMD is copied as a static asset and
     injected only when a mermaid card mounts. */
  mermaidPromise ||= ensureMermaid().catch((error: unknown) => {
    mermaidPromise = null;
    throw error;
  });
  const mermaid = await mermaidPromise;
  const text = mermaidText(spec);
  /* Mermaid bakes the theme into the SVG, so a theme switch re-renders.
     `generation` drops a render that finishes after a newer one started or
     after the card was cleaned up. */
  let generation = 0;
  let disposed = false;
  const draw = async () => {
    const mine = ++generation;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      htmlLabels: false,
      fontFamily: VIZ_FONT_FAMILY,
      theme: document.documentElement.getAttribute('data-mode') === 'dark' ? 'dark' : 'neutral',
      flowchart: { htmlLabels: false, curve: 'basis', useMaxWidth: true },
    });
    const id = `socrates-mermaid-${Math.random().toString(36).slice(2)}`;
    const { svg, bindFunctions } = await mermaid.render(id, text);
    if (disposed || mine !== generation) return;
    // dom-html: vendor — Mermaid returns a complete <svg> document
    stage.innerHTML = svg;
    /* Mermaid emits a fixed pixel height even when `useMaxWidth` makes the
       width responsive. Removing that height lets the viewBox determine the
       intrinsic height; the stage is marked content-sized in CSS so tall
       flowcharts are not clipped by the fixed chart viewport. */
    const renderedSvg = stage.querySelector('svg');
    if (renderedSvg) {
      stage.dataset.contentSized = 'true';
      renderedSvg.removeAttribute('height');
      renderedSvg.style.height = 'auto';
      renderedSvg.style.maxHeight = 'none';
      renderedSvg.style.display = 'block';
    }
    // Mermaid escapes its #NN; label syntax once more in SVG text mode.
    // Restore text nodes only: assigning HTML would reinterpret user labels.
    for (const label of stage.querySelectorAll('text')) {
      const walker = stage.ownerDocument.createTreeWalker(label, 4);
      let leaf: Text | null;
      while ((leaf = walker.nextNode() as Text | null)) {
        leaf.data = leaf.data.replace(/&#(\d{1,7});/g, (entity, digits: string) => {
          const point = Number(digits);
          return point <= 0x10ffff ? String.fromCodePoint(point) : entity;
        });
      }
    }
    bindFunctions?.(stage);
  };
  await whenFontsReady('Inter');
  await draw();
  const stopWatchingTheme = watchTheme(() => {
    draw().catch((error) => {
      reportSwallow(error, 'visualizationAdapters.mermaid.themeRender');
    });
  });
  return {
    handled: true,
    chart: downloadSvgAdapter(stage),
    cleanup() {
      disposed = true;
      stopWatchingTheme?.();
      delete stage.dataset.contentSized;
      stage.replaceChildren();
    },
  };
}

type ThreeModule = typeof import('three');
type ThreeControlsModule = typeof import('three/addons/controls/OrbitControls.js');

function initThreeLightingAndGrid(
  THREE: ThreeModule,
  scene: InstanceType<ThreeModule['Scene']>,
  invalidate: () => void,
) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x273149, 2.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.5);
  key.position.set(5, 8, 4);
  scene.add(key);
  const isDarkInitial =
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-mode') === 'dark';
  const gridHelper = new THREE.GridHelper(
    12,
    12,
    isDarkInitial ? 0x94a3b8 : 0x8893a5,
    isDarkInitial ? 0x334155 : 0xdbe2ea,
  );
  scene.add(gridHelper);
  return watchTheme((mode) => {
    const isDark = mode === 'dark';
    if (Array.isArray(gridHelper.material)) {
      gridHelper.material.forEach((mat) => {
        if ('color' in mat)
          (mat as { color: { setHex: (hex: number) => void } }).color.setHex(
            isDark ? 0x475569 : 0xdbe2ea,
          );
      });
    } else if ('color' in gridHelper.material) {
      (gridHelper.material as { color: { setHex: (hex: number) => void } }).color.setHex(
        isDark ? 0x475569 : 0xdbe2ea,
      );
    }
    invalidate();
  });
}

function bindThreeVisibilityAndResize(
  renderer: InstanceType<ThreeModule['WebGLRenderer']>,
  camera: InstanceType<ThreeModule['PerspectiveCamera']>,
  controls: InstanceType<ThreeControlsModule['OrbitControls']>,
  stage: HTMLElement,
  invalidate: () => void,
  suspend: () => void,
) {
  const onVisibilityChange = () => {
    if (document.hidden) suspend();
    else invalidate();
  };
  controls.update();
  controls.addEventListener('change', invalidate);
  renderer.domElement.addEventListener('webglcontextrestored', invalidate);
  document.addEventListener('visibilitychange', onVisibilityChange);
  let visible = typeof IntersectionObserver !== 'function';
  const visibility =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(([entry]) => {
          visible = Boolean(entry?.isIntersecting);
          if (visible) invalidate();
          else suspend();
        })
      : null;
  visibility?.observe(stage);
  invalidate();
  let lastWidth = 0,
    lastHeight = 0;
  const resize = new ResizeObserver(() => {
    const width = Math.max(stage.clientWidth, 1),
      height = Math.max(stage.clientHeight, 1);
    if (width === lastWidth && height === lastHeight) return;
    lastWidth = width;
    lastHeight = height;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    invalidate();
  });
  resize.observe(stage);

  return {
    isVisible: () => visible,
    disconnect: () => {
      visible = false;
      suspend();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      renderer.domElement.removeEventListener('webglcontextrestored', invalidate);
      controls.removeEventListener('change', invalidate);
      resize.disconnect();
      visibility?.disconnect();
    },
  };
}

async function mountThree(
  spec: VizSpec,
  stage: HTMLElement,
): Promise<SpecializedVisualizationResult> {
  threePromise ||= Promise.all([
    import('three'),
    import('three/addons/controls/OrbitControls.js'),
  ]).catch((error: unknown) => {
    threePromise = null;
    throw error;
  });
  const [THREE, controlsModule] = await threePromise;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    42,
    Math.max(stage.clientWidth, 1) / Math.max(stage.clientHeight, 1),
    0.1,
    1000,
  );
  camera.position.set(6, 5, 8);
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(
    Math.min((typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1, 2),
  );
  renderer.setSize(Math.max(stage.clientWidth, 1), Math.max(stage.clientHeight, 1), false);
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
  stage.appendChild(renderer.domElement);

  let frame = 0;
  /* Controls update and the theme subscription can ask for a frame while
     `bindThreeVisibilityAndResize` is still constructing `life`. Treat the
     pre-bind state as visible: the first draw is exactly what the initial
     `invalidate()` is for, and reading an uninitialised const here is a
     temporal-dead-zone crash. */
  const lifeRef: { current?: { isVisible(): boolean } } = {};
  function invalidate() {
    const visible = lifeRef.current ? lifeRef.current.isVisible() : true;
    if (!frame && visible && !document.hidden) frame = requestAnimationFrame(draw);
  }
  function suspend() {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  function draw() {
    frame = 0;
    controls.update();
    renderer.render(scene, camera);
  }

  const stopWatchingTheme = initThreeLightingAndGrid(THREE, scene, invalidate);
  const material = new THREE.MeshStandardMaterial({
    color: 0x4f78dd,
    roughness: 0.42,
    metalness: 0.05,
    transparent: true,
    opacity: 0.9,
  });
  const objects = new THREE.Group();
  scene.add(objects);
  addThreeObjects(
    THREE,
    objects,
    material,
    (spec.payload.objects as ThreeGeometryObject[] | undefined) || [],
  );
  material.dispose(); // each mesh owns its clone
  const bounds = new THREE.Box3().setFromObject(objects);
  const sphere = bounds.getBoundingSphere(new THREE.Sphere());
  const center = sphere.center;
  const fitCamera = () => {
    const angle = Math.min(
      (camera.fov * Math.PI) / 360,
      Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect),
    );
    const distance = (Math.max(sphere.radius, 0.1) / Math.sin(angle)) * 1.15;
    camera.position
      .copy(center)
      .add(new THREE.Vector3(6, 5, 8).normalize().multiplyScalar(distance));
    camera.near = Math.max(0.01, distance / 1000);
    camera.far = Math.max(1000, distance * 10);
    camera.updateProjectionMatrix();
  };
  fitCamera();
  const controls = new controlsModule.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.target.copy(center);

  const life = bindThreeVisibilityAndResize(renderer, camera, controls, stage, invalidate, suspend);
  lifeRef.current = life;
  return {
    handled: true,
    chart: {
      dispatchAction() {
        fitCamera();
        controls.target.copy(center);
        controls.update();
        invalidate();
      },
      getDataURL() {
        renderer.render(scene, camera);
        return renderer.domElement.toDataURL('image/png');
      },
    },
    cleanup() {
      life.disconnect();
      controls.dispose();
      stopWatchingTheme?.();
      scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh || object instanceof THREE.LineSegments)) return;
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((item) => item.dispose());
      });
      renderer.dispose();
      renderer.forceContextLoss();
      scene.clear();
      renderer.domElement.remove();
    },
  };
}

function getGGBApplet(): GeoGebraAppletConstructor | undefined {
  return typeof window !== 'undefined'
    ? (window as unknown as GeoGebraWindow).GGBApplet
    : undefined;
}

function loadGeoGebra(): Promise<GeoGebraAppletConstructor> {
  const existing = getGGBApplet();
  if (existing) return Promise.resolve(existing);
  geogebraPromise ||= new Promise<GeoGebraAppletConstructor>((resolve, reject) => {
    const script = document.createElement('script');
    /* A stalled CDN connection never fires onerror — the card would
       sit in "mounting" forever. Treat silence past the deadline as a
       load failure so the fallback UI (Retry / Fix with AI) shows. */
    const timer = setTimeout(() => {
      script.remove();
      reject(new Error('GeoGebra CDN unreachable (deployggb.js load timed out)'));
    }, 15000);
    script.src = 'https://www.geogebra.org/apps/deployggb.js';
    script.async = true;
    script.onload = () => {
      clearTimeout(timer);
      const applet = getGGBApplet();
      if (applet) {
        resolve(applet);
      } else {
        script.remove();
        reject(new Error('GeoGebra loaded without GGBApplet'));
      }
    };
    script.onerror = () => {
      clearTimeout(timer);
      script.remove();
      reject(new Error('GeoGebra CDN unreachable (deployggb.js failed to load)'));
    };
    document.head.appendChild(script);
  }).catch((error) => {
    /* a failed CDN load used to poison this cache
       forever (`||=` keeps the rejected promise), so the card's local Retry
       replayed the same rejection instead of re-requesting the script.
       Drop the cache so the next attempt starts a fresh load. */
    geogebraPromise = undefined;
    throw error;
  });
  return geogebraPromise!;
}

async function mountGeoGebra(
  spec: VizSpec,
  stage: HTMLElement,
): Promise<SpecializedVisualizationResult> {
  const GGBApplet = await loadGeoGebra();
  let api: GeoGebraApi | undefined;
  let width = stage.clientWidth || 320;
  let height = stage.clientHeight || 300;
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(
      () => finish(new Error('GeoGebra applet did not finish loading.')),
      20000,
    );
    const finish = (error?: Error | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const applet = new GGBApplet(
      {
        id: `socratesGgb${++geogebraSequence}`,
        appName: spec.payload.appName || 'geometry',
        width,
        height,
        showToolBar: true,
        showAlgebraInput: true,
        showMenuBar: false,
        appletOnLoad(ggbApi) {
          if (settled) {
            ggbApi.remove?.();
            return;
          }
          api = ggbApi;
          try {
            applyGeoGebraCommands(ggbApi, spec.payload.commands);
            finish();
          } catch (error) {
            finish(
              error instanceof Error ? error : new Error('GeoGebra construction command failed.'),
            );
          }
        },
      },
      true,
    );
    try {
      applet.inject(stage);
    } catch (error) {
      finish(error instanceof Error ? error : new Error('GeoGebra applet could not be started.'));
    }
  }).catch((error) => {
    api?.remove?.();
    stage.replaceChildren();
    throw error;
  });
  const resize = new ResizeObserver(() => {
    const nextWidth = stage.clientWidth;
    const nextHeight = stage.clientHeight;
    if (!nextWidth || !nextHeight || (nextWidth === width && nextHeight === height)) return;
    width = nextWidth;
    height = nextHeight;
    api?.setSize?.(width, height);
  });
  resize.observe(stage);
  return {
    handled: true,
    chart: {
      dispatchAction() {
        api?.setCoordSystem?.(-10, 10, -8, 8);
      },
      getDataURL() {
        return api?.getPNGBase64 ? `data:image/png;base64,${api.getPNGBase64(1, false, 96)}` : '';
      },
    },
    cleanup() {
      resize.disconnect();
      api?.remove?.();
      stage.replaceChildren();
    },
  };
}

/**
 * Unified adapter contract — every branch returns
 *   { handled: boolean, chart: { dispatchAction?, getDataURL } | null, cleanup(): void }
 * `cleanup` releases every resource the adapter created (ResizeObserver, RAF,
 * OrbitControls, WebGL context, tldraw root, message listeners) and is invoked
 * through `disposeCard`, which guards against double disposal. The React host
 * only ever calls mount / dispose; it never inspects which library ran.
 */
export async function mountSpecializedVisualization(
  spec: VizSpec,
  stage: HTMLElement,
  _helpers: { sampleFunction: typeof import('@socrates/core/visualizationMath').sampleFunction },
): Promise<SpecializedVisualizationResult> {
  if (spec.template === 'paper_chart') return mountPlotly(spec, stage);
  if (STRUCTURE_TEMPLATES.has(spec.template)) return mountMermaid(spec, stage);
  if (spec.template === 'geometry_3d') return mountThree(spec, stage);
  if (spec.template === 'math_construction') return mountGeoGebra(spec, stage);
  if (spec.template === 'whiteboard') {
    // tldraw (and its Vite-only `?url` asset imports) lives in its own module so
    // bundles that never draw whiteboards, such as the Android tool renderer,
    // can leave it external instead of resolving the whole editor.
    const { mountWhiteboard } = await import('./visualizationWhiteboard.ts');
    return mountWhiteboard(spec, stage);
  }
  return { handled: false };
}
