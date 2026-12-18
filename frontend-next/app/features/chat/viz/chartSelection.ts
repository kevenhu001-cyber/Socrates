import type { VizSpec } from './spec';

export type NavigableSeries = { name?: string; data?: unknown[] };

export type NavSelection = {
  series: number;
  /** Rendered data index — what ECharts highlight/showTip expect. */
  point: number;
  /** Position among the series' real points (0-based), for announcements. */
  ordinal: number;
  count: number;
};

/**
 * Rendered data indices that correspond to real data points. Cartesian
 * function/demo plots draw helper artefacts — [x, null] gap separators and
 * stem baseline/tip triplets — that must never be selectable; categorical
 * charts keep every slot.
 */
export function navigableIndices(
  spec: VizSpec,
  seriesIndex: number,
  data: unknown[] | undefined,
): number[] {
  if (!Array.isArray(data)) return [];
  if (spec.template !== 'function' && spec.template !== 'demonstrationPlot')
    return data.map((_, i) => i);
  const curves =
    spec.template === 'demonstrationPlot'
      ? (spec.payload.curves as Array<{ interpolation?: string }> | undefined)
      : undefined;
  const stem = curves?.[seriesIndex]?.interpolation === 'stem';
  const out: number[] = [];
  for (let i = 0; i < data.length; i++) {
    if (stem && i % 3 !== 1) continue; // baseline/gap artefacts, never the tip
    const point = data[i];
    /* Cartesian rows must be real finite [x, y] pairs — a drawn [x, null]
       separator or a malformed vertex is never selectable. */
    if (Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])) out.push(i);
  }
  return out;
}

/**
 * Arrow/Home/End navigation over the real points of each series. Vertical
 * arrows move between series that actually own selectable points; horizontal
 * and Home/End move within the current series' valid list and clamp at the
 * ends. Returns null when nothing is selectable.
 */
export function nextNavSelection(
  key: string,
  prior: { series: number; point: number } | null,
  series: ReadonlyArray<NavigableSeries>,
  spec: VizSpec,
): NavSelection | null {
  const valids = series.map((entry, i) => navigableIndices(spec, i, entry?.data));
  const firstNonEmpty = valids.findIndex((list) => list.length > 0);
  if (firstNonEmpty < 0) return null;
  let si =
    prior && prior.series >= 0 && prior.series < series.length ? prior.series : firstNonEmpty;
  if (!valids[si].length) si = firstNonEmpty;
  /* Keep the prior series' real ordinal so vertical moves land on the same
     sample position, clamped to the destination list. */
  const priorOrdinal = prior ? (valids[prior.series]?.indexOf(prior.point) ?? -1) : -1;
  if (prior && (key === 'ArrowUp' || key === 'ArrowDown')) {
    const step = key === 'ArrowDown' ? 1 : -1;
    let candidate = si + step;
    while (candidate >= 0 && candidate < series.length && !valids[candidate].length)
      candidate += step;
    if (candidate >= 0 && candidate < series.length) si = candidate;
  }
  const list = valids[si];
  let ordinal = prior && prior.series === si ? list.indexOf(prior.point) : -1;
  if (ordinal < 0) {
    if (prior && prior.series !== si && priorOrdinal >= 0) {
      ordinal = Math.min(list.length - 1, Math.max(0, priorOrdinal));
      return { series: si, point: list[ordinal], ordinal, count: list.length };
    }
  }
  if (ordinal < 0) {
    ordinal = key === 'End' ? list.length - 1 : 0;
  } else {
    if (key === 'ArrowRight') ordinal = Math.min(list.length - 1, ordinal + 1);
    else if (key === 'ArrowLeft') ordinal = Math.max(0, ordinal - 1);
    else if (key === 'Home') ordinal = 0;
    else if (key === 'End') ordinal = list.length - 1;
    else ordinal = Math.min(list.length - 1, ordinal);
  }
  return { series: si, point: list[ordinal], ordinal, count: list.length };
}
