import type { ChartInstance } from '../types/vendorRuntime.ts';
import type { VizSpec } from './visualizationSpec.ts';

export type NavigableSeries = { name?: string; data?: unknown[] };

export type HiddenChartItems = {
  series: ReadonlySet<number>;
  points: ReadonlyMap<number, ReadonlySet<number>>;
};

export type NavSelection = {
  series: number;
  point: number;
  ordinal: number;
  count: number;
};

export interface ChartSelectionController {
  update(nextSpec: VizSpec, nextSeries: NavigableSeries[]): void;
  dispose(): void;
}

type Translate = (key: string, fallback: string) => string;

const EXPLORATION_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'Escape',
]);

/* Rendered data indices that correspond to real data points. Cartesian
   function/demo plots draw helper artefacts — [x, null] separators and stem
   baseline/tip triplets — that must never be selectable. */
export function navigableIndices(
  spec: VizSpec,
  seriesIndex: number,
  data: unknown[] | undefined,
): number[] {
  if (!Array.isArray(data)) return [];
  const curves =
    spec.template === 'demonstrationPlot'
      ? (spec.payload.curves as Array<{ interpolation?: string }> | undefined)
      : undefined;
  const stem = curves?.[seriesIndex]?.interpolation === 'stem';
  const cartesian = spec.template === 'function' || spec.template === 'demonstrationPlot';
  const coordinateChart = cartesian || ['line', 'area', 'scatter', 'combo'].includes(spec.template);
  const out: number[] = [];
  for (let i = 0; i < data.length; i++) {
    if (stem && i % 3 !== 1) continue;
    const point = data[i];
    const item =
      point && typeof point === 'object' && !Array.isArray(point)
        ? (point as { value?: unknown })
        : undefined;
    const value = item && 'value' in item ? item.value : point;
    if (Array.isArray(value)) {
      if (spec.template === 'heatmap') {
        if (Number.isFinite(value[2])) out.push(i);
      } else if (coordinateChart) {
        if (Number.isFinite(value[0]) && Number.isFinite(value[1])) out.push(i);
      } else if (value.some((cell) => Number.isFinite(cell))) out.push(i);
    } else if (Number.isFinite(value)) out.push(i);
  }
  return out;
}

export function nextNavSelection(
  key: string,
  prior: { series: number; point: number } | null,
  series: ReadonlyArray<NavigableSeries>,
  spec: VizSpec,
  hidden?: HiddenChartItems,
): NavSelection | null {
  const baseValids = series.map((entry, i) => navigableIndices(spec, i, entry?.data));
  const valids = baseValids.map((indices, i) => {
    if (hidden?.series.has(i)) return [];
    const hiddenPoints = hidden?.points.get(i);
    return hiddenPoints ? indices.filter((index) => !hiddenPoints.has(index)) : indices;
  });
  const firstNonEmpty = valids.findIndex((list) => list.length > 0);
  if (firstNonEmpty < 0) return null;
  let si =
    prior && prior.series >= 0 && prior.series < series.length ? prior.series : firstNonEmpty;
  const priorOrdinal = prior ? (baseValids[prior.series]?.indexOf(prior.point) ?? -1) : -1;
  if (prior && (key === 'ArrowUp' || key === 'ArrowDown')) {
    const step = key === 'ArrowDown' ? 1 : -1;
    let candidate = si + step;
    while (candidate >= 0 && candidate < series.length && !valids[candidate].length)
      candidate += step;
    if (candidate >= 0 && candidate < series.length) si = candidate;
  }
  if (!valids[si].length) si = firstNonEmpty;
  const list = valids[si];
  let ordinal = prior && prior.series === si ? list.indexOf(prior.point) : -1;
  let insertionOnly = false;
  if (ordinal < 0 && prior && prior.series === si) {
    /* The selected datum may itself have been filtered out. Its position in
       the sorted rendered-data indices still tells us which visible datum
       follows it; restarting at zero would make ArrowRight jump backwards. */
    ordinal = 0;
    while (ordinal < list.length && list[ordinal] < prior.point) ordinal++;
    insertionOnly = true;
  }
  if (ordinal < 0) {
    if (
      prior &&
      prior.series !== si &&
      priorOrdinal >= 0 &&
      (key === 'ArrowUp' || key === 'ArrowDown')
    ) {
      ordinal = Math.min(list.length - 1, Math.max(0, priorOrdinal));
      return { series: si, point: list[ordinal], ordinal, count: list.length };
    }
  }
  if (ordinal < 0) ordinal = key === 'End' ? list.length - 1 : 0;
  else {
    if (key === 'ArrowRight')
      ordinal = Math.min(list.length - 1, ordinal + (insertionOnly ? 0 : 1));
    else if (key === 'ArrowLeft') ordinal = Math.max(0, ordinal - 1);
    else if (key === 'Home') ordinal = 0;
    else if (key === 'End') ordinal = list.length - 1;
    else ordinal = Math.min(list.length - 1, ordinal);
  }
  return { series: si, point: list[ordinal], ordinal, count: list.length };
}

function printableValue(result: unknown) {
  if (typeof result === 'string') return result;
  if (typeof result === 'number' && Number.isFinite(result))
    return String(Number(result.toPrecision(6)));
  if (typeof result === 'boolean' || typeof result === 'bigint') return String(result);
  return '';
}

function chartPointAnnouncement(
  entry: NavigableSeries,
  selection: NavSelection,
  spec: VizSpec,
) {
  const raw = entry.data?.[selection.point];
  const seriesName = printableValue(entry.name);
  const ordinal = `${selection.ordinal + 1} / ${selection.count}`;
  const item =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as { name?: unknown; value?: unknown })
      : undefined;
  const value = item && 'value' in item ? item.value : raw;
  if (spec.template === 'heatmap' && Array.isArray(value)) {
    const xName = printableValue(spec.payload.xCategories?.[Number(value[0])]) || String(value[0]);
    const yName = printableValue(spec.payload.yCategories?.[Number(value[1])]) || String(value[1]);
    return [seriesName, `${yName} · ${xName}`, printableValue(value[2]) || '–']
      .filter(Boolean)
      .join(' · ');
  }
  if (spec.template === 'radar' && item && Array.isArray(item.value)) {
    const indicators = spec.payload.indicators || [];
    const values = item.value
      .map((cell, index) => {
        const name = printableValue(indicators[index]?.name) || String(index + 1);
        const text = printableValue(cell);
        return text ? `${name}: ${text}` : '';
      })
      .filter(Boolean)
      .join(', ');
    return [printableValue(item.name), ordinal, values || '–'].filter(Boolean).join(' · ');
  }
  if (
    Array.isArray(value) &&
    (spec.template === 'function' ||
      spec.template === 'demonstrationPlot' ||
      spec.template === 'scatter' ||
      spec.template === 'line' ||
      spec.template === 'area' ||
      spec.template === 'combo')
  ) {
    const xLabel = printableValue(spec.payload.xLabel) || 'x';
    const yLabel = printableValue(spec.payload.yLabel) || 'y';
    return [
      seriesName,
      ordinal,
      `${xLabel}: ${printableValue(value[0])}`,
      `${yLabel}: ${printableValue(value[1])}`,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  const category =
    item?.name ??
    spec.payload.categories?.[selection.point] ??
    spec.payload.indicators?.[selection.point]?.name;
  const categoryLabel = printableValue(category) || ordinal;
  const valueLabel = Array.isArray(value)
    ? value.map(printableValue).filter(Boolean).join(', ')
    : printableValue(value);
  return [seriesName, categoryLabel, valueLabel || '–'].filter(Boolean).join(' · ');
}

let selectionCounter = 0;

/* Keyboard and tap point inspection for every native ECharts card. The
   controller deliberately lives outside option generation because ECharts
   highlight/showTip are actions on the mounted chart, not declarative data. */
export function installChartSelection(
  chart: ChartInstance,
  stage: HTMLElement,
  initialSpec: VizSpec,
  initialSeries: NavigableSeries[],
  translate: Translate,
): ChartSelectionController {
  let spec = initialSpec;
  let series = initialSeries;
  let selected: { series: number; point: number } | null = null;
  let disposed = false;

  const instructions = document.createElement('span');
  instructions.className = 'sr-only chart-selection-instructions';
  instructions.id = `chart-explore-${++selectionCounter}`;
  instructions.textContent = translate(
    'viz.chartExplore',
    'Use arrow keys to explore data points. Press Escape to clear the selection.',
  );
  const announcement = document.createElement('span');
  announcement.className = 'sr-only chart-selection-live';
  announcement.setAttribute('aria-live', 'polite');
  stage.insertAdjacentElement('afterend', announcement);
  stage.insertAdjacentElement('afterend', instructions);
  stage.tabIndex = 0;
  stage.setAttribute('role', 'application');
  stage.setAttribute('aria-describedby', instructions.id);
  /* ECharts' aria module writes role="img" whenever it renders or resizes.
     Keep the interactive role authoritative without fighting every individual
     chart update path. */
  const restoreInteractiveRole = () => {
    if (!disposed && stage.getAttribute('role') !== 'application')
      stage.setAttribute('role', 'application');
  };
  const roleObserver =
    typeof MutationObserver === 'undefined' ? null : new MutationObserver(restoreInteractiveRole);
  roleObserver?.observe(stage, { attributes: true, attributeFilter: ['role'] });

  function announce(text: string) {
    announcement.textContent = text;
  }

  function applySelection(selection: NavSelection | null) {
    if (disposed || chart.isDisposed()) return;
    if (selected)
      chart.dispatchAction({
        type: 'downplay',
        seriesIndex: selected.series,
        dataIndex: selected.point,
      });
    if (!selection) {
      selected = null;
      announce('');
      chart.dispatchAction({ type: 'hideTip' });
      return;
    }
    const entry = series[selection.series];
    if (!entry) return;
    selected = { series: selection.series, point: selection.point };
    chart.dispatchAction({
      type: 'highlight',
      seriesIndex: selection.series,
      dataIndex: selection.point,
    });
    chart.dispatchAction({
      type: 'showTip',
      seriesIndex: selection.series,
      dataIndex: selection.point,
    });
    announce(chartPointAnnouncement(entry, selection, spec));
  }

  function hiddenChartItems(): HiddenChartItems {
    const withOption = chart as ChartInstance & {
      getOption?: () => { legend?: Array<{ selected?: Record<string, boolean> }> };
    };
    const selected = withOption.getOption?.().legend?.[0]?.selected;
    const hiddenSeries = new Set<number>();
    const hiddenPoints = new Map<number, Set<number>>();
    if (!selected) return { series: hiddenSeries, points: hiddenPoints };
    const itemLegendChart = ['radar', 'pie', 'donut', 'funnel'].includes(spec.template);
    series.forEach((entry, index) => {
      if (itemLegendChart) {
        /* Radar and share charts put every category/profile inside one
           ECharts series while the legend toggles individual named data
           items. Never compare those item names with the synthetic series
           fallback: hiding a profile literally named "Series 1" must not
           make every sibling profile unreachable. */
        entry.data?.forEach((point, pointIndex) => {
          const item =
            point && typeof point === 'object' && !Array.isArray(point)
              ? (point as { name?: unknown })
              : undefined;
          const itemName = printableValue(item?.name);
          if (itemName && selected[itemName] === false) {
            if (!hiddenPoints.has(index)) hiddenPoints.set(index, new Set());
            hiddenPoints.get(index)?.add(pointIndex);
          }
        });
        return;
      }
      const name = printableValue(entry.name) || `Series ${index + 1}`;
      if (selected[name] === false) hiddenSeries.add(index);
    });
    return { series: hiddenSeries, points: hiddenPoints };
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (disposed || chart.isDisposed() || !series.some((entry) => entry.data?.length)) return;
    const key = event.key;
    if (!EXPLORATION_KEYS.has(key)) return;
    if (key === 'Escape' && !selected) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === 'Escape') applySelection(null);
    else applySelection(nextNavSelection(key, selected, series, spec, hiddenChartItems()));
  };
  stage.addEventListener('keydown', onKeyDown);

  const onTap = (event: { offsetX: number; offsetY: number }) => {
    if (
      disposed ||
      chart.isDisposed() ||
      spec.template !== 'demonstrationPlot' ||
      !chart.containPixel({ gridIndex: 0 }, [event.offsetX, event.offsetY])
    )
      return;
    let best: NavSelection | null = null;
    let bestDistance = Infinity;
    const hidden = hiddenChartItems();
    series.forEach((entry, seriesIndex) => {
      if (hidden.series.has(seriesIndex)) return;
      const valids = navigableIndices(spec, seriesIndex, entry.data);
      valids.forEach((pointIndex, ordinal) => {
        const raw = entry.data?.[pointIndex];
        if (!Array.isArray(raw)) return;
        const x = Number(raw[0]);
        const y = Number(raw[1]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        const pixel = chart.convertToPixel({ gridIndex: 0 }, [x, y]);
        if (!Array.isArray(pixel) || !chart.containPixel({ gridIndex: 0 }, pixel)) return;
        const distance = (pixel[0] - event.offsetX) ** 2 + (pixel[1] - event.offsetY) ** 2;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = { series: seriesIndex, point: pointIndex, ordinal, count: valids.length };
        }
      });
    });
    if (!best) return;
    const hit: NavSelection = best;
    applySelection(
      selected && selected.series === hit.series && selected.point === hit.point ? null : hit,
    );
  };
  chart.getZr().on('click', onTap);

  return {
    update(nextSpec, nextSeries) {
      if (selected) applySelection(null);
      spec = nextSpec;
      series = nextSeries;
    },
    dispose() {
      disposed = true;
      roleObserver?.disconnect();
      stage.removeEventListener('keydown', onKeyDown);
      chart.getZr().off('click', onTap);
      stage.removeAttribute('role');
      stage.removeAttribute('tabindex');
      stage.removeAttribute('aria-describedby');
      instructions.remove();
      announcement.remove();
    },
  };
}
