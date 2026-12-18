import type { ChartInstance } from '../types/vendorRuntime.ts';
import { colorFor, type FunctionPlot, type VizColors } from './visualizationOptions.ts';

const NUMBER_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

type Translate = (key: string, fallback: string) => string;

export interface FunctionReadoutController {
  update(next: FunctionPlot): void;
  dispose(): void;
}

/** Evaluate-at-x strip under a function chart. The exact evaluators come
 * from the same normalization pass that drew the series; entering x never
 * re-samples the curve. */
export function installFunctionReadout(
  chart: ChartInstance,
  stage: HTMLElement,
  initialPlot: FunctionPlot,
  palette: () => VizColors,
  translate: Translate,
): FunctionReadoutController {
  let plot = initialPlot;
  let raw = '';
  let disposed = false;

  const layer = document.createElement('div');
  layer.className = 'function-probe-layer';
  layer.setAttribute('aria-hidden', 'true');
  stage.appendChild(layer);

  const strip = document.createElement('div');
  strip.className = 'function-readout';
  const inputWrap = document.createElement('label');
  inputWrap.className = 'function-readout-input';
  const equals = document.createElement('span');
  equals.className = 'function-readout-equals';
  equals.textContent = 'x =';
  const input = document.createElement('input');
  input.value = raw;
  input.inputMode = 'decimal';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.placeholder = translate('viz.function.enterX', 'Enter x');
  input.setAttribute('aria-label', translate('viz.function.evaluateAtX', 'Evaluate at x'));
  inputWrap.append(equals, input);
  const values = document.createElement('div');
  values.className = 'function-readout-values';
  values.setAttribute('aria-live', 'polite');
  strip.append(inputWrap, values);
  stage.parentElement?.insertBefore(strip, stage.nextSibling);

  const trimmed = () => raw.trim();
  const valid = () =>
    trimmed() !== '' && NUMBER_PATTERN.test(trimmed()) && Number.isFinite(Number(trimmed()));
  const x = () => (valid() ? Number(trimmed()) : NaN);

  function rows() {
    const colors = palette();
    const xv = x();
    const isValid = valid();
    return plot.series.map((item, index) => {
      const color = colorFor(item.role, index, colors);
      if (!isValid) return { name: item.name, color, state: 'idle' as const, text: '', y: undefined };
      if (
        item.authoredDomain &&
        (xv < item.authoredDomain[0] || xv > item.authoredDomain[1])
      )
        return {
          name: item.name,
          color,
          state: 'outside' as const,
          text: translate('viz.function.outsideDomain', 'Outside domain'),
          y: undefined,
        };
      let y: number;
      try {
        y = item.evaluator(xv);
      } catch {
        y = NaN;
      }
      return Number.isFinite(y)
        ? {
            name: item.name,
            color,
            state: 'value' as const,
            text: String(Number(y.toPrecision(12))),
            y,
          }
        : {
            name: item.name,
            color,
            state: 'undefined' as const,
            text: translate('viz.function.undefined', 'Undefined'),
            y: undefined,
          };
    });
  }

  function renderRows() {
    values.replaceChildren();
    const currentRows = rows();
    if (trimmed() === '') {
      const hint = document.createElement('span');
      hint.className = 'function-readout-muted';
      hint.textContent = translate('viz.function.tapPlot', 'Or tap the plot');
      values.appendChild(hint);
      return currentRows;
    }
    if (!valid()) {
      const hint = document.createElement('span');
      hint.className = 'function-readout-muted';
      hint.textContent = translate('viz.function.invalidNumber', 'Enter a valid number');
      values.appendChild(hint);
      return currentRows;
    }
    for (const row of currentRows) {
      const item = document.createElement('span');
      item.className = 'function-readout-item';
      const dot = document.createElement('span');
      dot.className = 'function-readout-dot';
      dot.setAttribute('aria-hidden', 'true');
      dot.style.background = row.color;
      const name = document.createElement('span');
      name.className = 'function-readout-name';
      name.textContent = row.name;
      const value = document.createElement('span');
      value.className =
        row.state === 'value' ? 'function-readout-value' : 'function-readout-muted';
      value.textContent = row.text;
      item.append(dot, name, value);
      values.appendChild(item);
    }
    return currentRows;
  }

  function placeDots(currentRows = rows()) {
    layer.replaceChildren();
    if (disposed || chart.isDisposed() || !valid()) return;
    const xv = x();
    for (const row of currentRows) {
      if (row.state !== 'value' || row.y === undefined) continue;
      const pixel = chart.convertToPixel({ gridIndex: 0 }, [xv, row.y]);
      if (
        !Array.isArray(pixel) ||
        !Number.isFinite(pixel[0]) ||
        !Number.isFinite(pixel[1]) ||
        !chart.containPixel({ gridIndex: 0 }, pixel)
      )
        continue;
      const dot = document.createElement('span');
      dot.className = 'chart-probe-dot';
      dot.style.left = `${pixel[0]}px`;
      dot.style.top = `${pixel[1]}px`;
      dot.style.background = row.color;
      layer.appendChild(dot);
    }
  }

  function refresh() {
    input.setAttribute('aria-invalid', trimmed() !== '' && !valid() ? 'true' : 'false');
    placeDots(renderRows());
  }

  const onInput = () => {
    raw = input.value;
    refresh();
  };
  input.addEventListener('input', onInput);
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      input.value = '';
      raw = '';
      refresh();
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
    }
  });

  const zr = chart.getZr();
  const onTap = (event: { offsetX: number; offsetY: number }) => {
    if (disposed || chart.isDisposed()) return;
    const pixel = [event.offsetX, event.offsetY];
    if (!chart.containPixel({ gridIndex: 0 }, pixel)) return;
    const point = chart.convertFromPixel({ gridIndex: 0 }, pixel);
    const xv = Array.isArray(point) ? point[0] : NaN;
    if (!Number.isFinite(xv)) return;
    raw = String(Number(xv.toPrecision(9)));
    input.value = raw;
    refresh();
  };
  zr.on('click', onTap);
  const repaint = () => placeDots();
  chart.on('finished', repaint);
  chart.on('datazoom', repaint);
  const themeObserver =
    typeof MutationObserver === 'undefined'
      ? null
      : new MutationObserver(() => {
          refresh();
        });
  themeObserver?.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-mode', 'data-theme'],
  });
  refresh();

  return {
    update(next) {
      plot = next;
      refresh();
    },
    dispose() {
      disposed = true;
      themeObserver?.disconnect();
      zr.off('click', onTap);
      chart.off('finished', repaint);
      chart.off('datazoom', repaint);
      layer.remove();
      strip.remove();
    },
  };
}
