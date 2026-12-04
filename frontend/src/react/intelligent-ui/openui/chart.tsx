import { SvgMathText } from '../../rn/SvgMathText';
import { MathText } from '../../rn/useInlineMath';
// Adapted from thesysdev/open-intelligent-ui (MIT); see LICENSE.
import { defineComponent, useIsStreaming } from '@openuidev/react-lang';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { i18n } from '../../../ui/legacyI18n';
import { z } from 'zod/v4';

type Row = Record<string, unknown>;
type Format = (value: number, compact?: boolean) => string;
type Spec = {
  type: 'bar' | 'line' | 'area' | 'pie' | 'donut' | 'scatter';
  rows: Row[];
  x: string;
  series: string[];
  stacked: boolean;
  height: number;
  format: Format;
};

const COLORS = 6;
const seriesColor = (i: number) => `var(--iui-chart-${(i % COLORS) + 1})`;
const num = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(1e100, Math.max(-1e100, number)) : 0;
};
const label = (row: Row, x: string) => String(row[x] ?? '');

function makeFormat(kind: string | undefined, currency: string | undefined): Format {
  const code =
    typeof currency === 'string' && /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : 'USD';
  // Axis ticks are compact ("$2B"); tooltips keep two decimals ("$1.24B").
  return (value, compact) => {
    if (kind === 'percent') return `${Number(value.toFixed(compact ? 1 : 2))}%`;
    const big = Math.abs(value) >= (compact ? 1000 : 1e6);
    const options: Intl.NumberFormatOptions = {
      minimumFractionDigits: 0,
      maximumFractionDigits: compact && big ? 1 : 2,
      ...(big ? { notation: 'compact' } : {}),
    };
    return value.toLocaleString(
      'en-US',
      kind === 'currency' ? { ...options, style: 'currency', currency: code } : options,
    );
  };
}

/** A bar with only its far end rounded, so stacked segments meet flush. */
function barPath(
  x: number,
  top: number,
  width: number,
  height: number,
  radius: number,
  roundTop: boolean,
) {
  const r = Math.max(0, Math.min(radius, width / 2, height));
  const f = (n: number) => n.toFixed(2);
  if (!r) return `M${f(x)},${f(top)}h${f(width)}v${f(height)}h${f(-width)}Z`;
  const right = x + width;
  const bottom = top + height;
  return roundTop
    ? `M${f(x)},${f(bottom)}V${f(top + r)}Q${f(x)},${f(top)} ${f(x + r)},${f(top)}H${f(right - r)}Q${f(right)},${f(top)} ${f(right)},${f(top + r)}V${f(bottom)}Z`
    : `M${f(x)},${f(top)}H${f(right)}V${f(bottom - r)}Q${f(right)},${f(bottom)} ${f(right - r)},${f(bottom)}H${f(x + r)}Q${f(x)},${f(bottom)} ${f(x)},${f(bottom - r)}Z`;
}

function niceStep(span: number) {
  if (span <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(span));
  const n = span / power;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * power;
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

function Legend({ series }: { series: string[] }) {
  if (series.length < 2) return null;
  return (
    <div className="iui-chart-legend">
      {series.map((s, i) => (
        <span key={s}>
          <i style={{ background: seriesColor(i) }} />
          <MathText text={s} />
        </span>
      ))}
    </div>
  );
}

function CartesianBars({
  rows,
  series,
  stacked,
  tops,
  band,
  xAt,
  y,
}: {
  rows: Record<string, unknown>[];
  series: string[];
  stacked: boolean;
  tops: number[][];
  band: number;
  xAt: (i: number) => number;
  y: (v: number) => number;
}) {
  const inner = Math.min(band * 0.6, 44 * Math.max(1, stacked ? 1 : series.length));
  if (stacked) {
    return (
      <>
        {rows.map((_, i) =>
          series.map((s, si) => {
            const top = y(tops[i][si]);
            const base = y(tops[i][si - 1] ?? 0);
            return (
              <path
                key={`${i}-${s}`}
                d={barPath(
                  xAt(i) - inner / 2,
                  top,
                  inner,
                  Math.max(0, base - top),
                  3,
                  si === series.length - 1,
                )}
                fill={seriesColor(si)}
              />
            );
          }),
        )}
      </>
    );
  }
  const each = inner / series.length;
  return (
    <>
      {rows.map((row, i) =>
        series.map((s, si) => {
          const v = num(row[s]);
          return (
            <path
              key={`${i}-${s}`}
              d={barPath(
                xAt(i) - inner / 2 + each * si + 1,
                Math.min(y(v), y(0)),
                Math.max(1, each - 2),
                Math.abs(y(0) - y(v)),
                3,
                v >= 0,
              )}
              fill={seriesColor(si)}
            />
          );
        }),
      )}
    </>
  );
}

function CartesianLines({
  rows,
  series,
  type,
  stacked,
  tops,
  hover,
  xAt,
  y,
}: {
  rows: Record<string, unknown>[];
  series: string[];
  type: string;
  stacked: boolean;
  tops: number[][];
  hover: number | null;
  xAt: (i: number) => number;
  y: (v: number) => number;
}) {
  return (
    <>
      {series.map((s, si) => {
        const top = (i: number) => (stacked ? tops[i][si] : num(rows[i][s]));
        const base = (i: number) => (stacked ? (tops[i][si - 1] ?? 0) : 0);
        const points = rows.map((_, i) => `${xAt(i).toFixed(1)},${y(top(i)).toFixed(1)}`);
        const under = rows.map((_, i) => `${xAt(i).toFixed(1)},${y(base(i)).toFixed(1)}`).reverse();
        return (
          <g key={s}>
            {/* A flat translucent fill: no gradient bands at any zoom. */}
            {type === 'area' && rows.length > 1 && (
              <path
                d={`M${points.join('L')}L${under.join('L')}Z`}
                fill={seriesColor(si)}
                fillOpacity={stacked ? 0.32 : 0.12}
              />
            )}
            <path
              d={`M${points.join('L')}`}
              fill="none"
              stroke={seriesColor(si)}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {(rows.length <= 16 || hover !== null) &&
              rows.map((_, i) =>
                rows.length <= 16 || i === hover ? (
                  <circle
                    key={i}
                    cx={xAt(i)}
                    cy={y(top(i))}
                    r={i === hover ? 4.5 : 3}
                    fill={seriesColor(si)}
                    stroke="var(--iui-canvas)"
                    strokeWidth={1.5}
                  />
                ) : null,
              )}
          </g>
        );
      })}
    </>
  );
}

function CartesianGrid({
  ticks,
  padLeft,
  w,
  y,
  format,
}: {
  ticks: number[];
  padLeft: number;
  w: number;
  y: (v: number) => number;
  format: (v: number, tick?: boolean) => string;
}) {
  return (
    <>
      {ticks.map((t) => (
        <g key={t}>
          {/* Solid hairlines; the zero line carries the axis weight. */}
          <line
            x1={padLeft}
            x2={padLeft + w}
            y1={y(t)}
            y2={y(t)}
            className={t === 0 ? 'iui-chart-baseline' : 'iui-chart-grid'}
          />
          <text x={padLeft - 10} y={y(t) + 4} textAnchor="end" className="iui-chart-tick">
            {format(t, true)}
          </text>
        </g>
      ))}
    </>
  );
}

/** Clamp a measured tooltip, not an assumed 140px bubble. */
export function chartTooltipPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  tipWidth: number,
  tipHeight: number,
) {
  const gap = 4;
  return {
    left: Math.max(0, Math.min(Math.max(gap, x - tipWidth / 2), width - tipWidth - gap)),
    top: Math.max(0, Math.min(y, height - tipHeight - gap)),
  };
}

function PlotTooltip({
  x,
  y,
  width,
  height,
  children,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const w = element.offsetWidth;
      const h = element.offsetHeight;
      setSize((old) => (old.width === w && old.height === h ? old : { width: w, height: h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className="iui-chart-tooltip"
      style={{
        ...chartTooltipPosition(x, y, width, height, size.width, size.height),
        visibility: size.width ? undefined : 'hidden',
      }}
      aria-hidden="true"
    >
      {children}
    </div>
  );
}

function nextPoint(event: KeyboardEvent<SVGSVGElement>, current: number | null, count: number) {
  if (!count || (event.key === 'Escape' && current === null)) return undefined;
  let next: number | null;
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      next = current === null ? 0 : Math.min(count - 1, current + 1);
      break;
    case 'ArrowLeft':
    case 'ArrowUp':
      next = current === null ? count - 1 : Math.max(0, current - 1);
      break;
    case 'Home':
      next = 0;
      break;
    case 'End':
      next = count - 1;
      break;
    case 'Escape':
      next = null;
      break;
    default:
      return undefined;
  }
  event.preventDefault();
  if (event.key === 'Escape' && current !== null) event.stopPropagation();
  return next;
}

function exploreHint() {
  return i18n(
    'viz.chartExplore',
    'Use arrow keys to explore data points. Press Escape to clear the selection.',
  );
}

function CartesianTooltip({
  tip,
  series,
  x,
  hover,
  xAt,
  width,
  padTop,
  height,
  format,
}: {
  tip: Record<string, unknown>;
  series: string[];
  x: string;
  hover: number;
  xAt: (i: number) => number;
  width: number;
  padTop: number;
  height: number;
  format: (v: number) => string;
}) {
  return (
    <PlotTooltip x={xAt(hover)} y={padTop} width={width} height={height}>
      <strong>
        <MathText text={label(tip, x)} />
      </strong>
      {series.map((s, si) => (
        <span key={s}>
          <i style={{ background: seriesColor(si) }} />
          {series.length > 1 ? <MathText text={`${s} `} /> : ''}
          <b>{format(num(tip[s]))}</b>
        </span>
      ))}
    </PlotTooltip>
  );
}

function Cartesian({ spec, width }: { spec: Spec; width: number }) {
  const [selected, setHover] = useState<number | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const { rows, series, type, height, format, x } = spec;
  const hover = selected !== null && selected < rows.length ? selected : null;
  useEffect(() => {
    if (selected !== null && hover === null) setHover(null);
  }, [hover, selected]);
  const stacked = spec.stacked && type !== 'line';
  const tops = rows.map((row) => {
    let total = 0;
    return series.map((s) => (total += Math.max(0, num(row[s]))));
  });
  const values = stacked
    ? tops.map((t) => t[t.length - 1] ?? 0)
    : rows.flatMap((row) => series.map((s) => num(row[s])));
  const step = niceStep((Math.max(0, ...values) - Math.min(0, ...values)) / 5);
  const lo = Math.floor(Math.min(0, ...values) / step) * step;
  const hi = Math.max(lo + step, Math.ceil(Math.max(0, ...values) / step) * step);
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, k) => lo + k * step);
  const left = Math.max(...ticks.map((t) => format(t, true).length)) * 6.4 + 12;
  const pad = { top: 10, right: 4, bottom: 26, left };
  const w = Math.max(10, width - pad.left - pad.right);
  const h = Math.max(10, height - pad.top - pad.bottom);
  const band = w / Math.max(1, rows.length);
  const xAt = (i: number) => pad.left + band * i + band / 2;
  const y = (v: number) => pad.top + h - ((v - lo) / (hi - lo)) * h;
  // Label every nth category so the labels never overlap.
  const longest = Math.max(1, ...rows.map((r) => label(r, x).length));
  const every = Math.max(1, Math.ceil((longest * 6.6 + 10) / band));
  const shown = (i: number) => i % every === 0;
  const onMove = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const i = Math.floor((event.clientX - box.left - pad.left) / band);
    setKeyboard(false);
    setHover(i >= 0 && i < rows.length ? i : null);
  };
  const tip = hover === null ? null : rows[hover];
  return (
    <div className="iui-chart-plot" style={{ height }}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={`${type} chart of ${series.join(', ')} by ${x}`}
        tabIndex={0}
        aria-description={exploreHint()}
        onPointerMove={(event) => {
          if (event.pointerType !== 'touch') onMove(event);
        }}
        onPointerDown={onMove}
        onPointerLeave={(event) => {
          if (event.pointerType !== 'touch' && !keyboard) setHover(null);
        }}
        onBlur={() => {
          if (keyboard) setHover(null);
          setKeyboard(false);
        }}
        onKeyDown={(event) => {
          const next = nextPoint(event, hover, rows.length);
          if (next !== undefined) {
            setKeyboard(true);
            setHover(next);
          }
        }}
      >
        <CartesianGrid ticks={ticks} padLeft={pad.left} w={w} y={y} format={format} />
        {rows.map((row, i) =>
          shown(i) ? (
            <SvgMathText
              key={i}
              x={xAt(i)}
              y={height - 6}
              anchor="middle"
              width={Math.max(40, band * every)}
              className="iui-chart-category"
              text={label(row, x)}
            />
          ) : null,
        )}
        {hover !== null && type === 'bar' && (
          <rect
            x={pad.left + band * hover}
            y={pad.top}
            width={band}
            height={h}
            className="iui-chart-hover"
          />
        )}
        {type === 'bar' && (
          <CartesianBars
            rows={rows}
            series={series}
            stacked={Boolean(stacked)}
            tops={tops}
            band={band}
            xAt={xAt}
            y={y}
          />
        )}
        {(type === 'line' || type === 'area') && (
          <CartesianLines
            rows={rows}
            series={series}
            type={type}
            stacked={Boolean(stacked)}
            tops={tops}
            hover={hover}
            xAt={xAt}
            y={y}
          />
        )}
        {hover !== null && type !== 'bar' && (
          <line
            x1={xAt(hover)}
            x2={xAt(hover)}
            y1={pad.top}
            y2={pad.top + h}
            className="iui-chart-guide"
          />
        )}
      </svg>
      {tip && (
        <CartesianTooltip
          tip={tip}
          series={series}
          x={x}
          hover={hover!}
          xAt={xAt}
          width={width}
          padTop={pad.top}
          height={height}
          format={format}
        />
      )}
      <span className="sr-only" role="status">
        {keyboard && tip
          ? [label(tip, x), ...series.map((s) => `${s}: ${format(num(tip[s]))}`)].join(', ')
          : ''}
      </span>
    </div>
  );
}

function axis(values: number[], zero: boolean) {
  const min = Math.min(...values, ...(zero ? [0] : []));
  const max = Math.max(...values, ...(zero ? [0] : []));
  const step = niceStep((max - min || Math.abs(max) || 1) / 5);
  const lo = Math.floor(min / step) * step;
  const hi = Math.max(lo + step, Math.ceil(max / step) * step);
  return {
    lo,
    hi,
    ticks: Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, k) => lo + k * step),
  };
}

/** Points with a numeric x; each series is a color. The first text key names a point in its tooltip. */
function Scatter({ spec, width }: { spec: Spec; width: number }) {
  const [selected, setHover] = useState<{ i: number; si: number } | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const { rows, series, height, format, x } = spec;
  const hover =
    selected && selected.i < rows.length && selected.si < series.length ? selected : null;
  useEffect(() => {
    if (selected !== null && hover === null) setHover(null);
  }, [hover, selected]);
  const name = rows[0]
    ? Object.keys(rows[0]).find((k) => k !== x && typeof rows[0][k] === 'string')
    : undefined;
  const ya = axis(
    rows.flatMap((r) => series.map((s) => num(r[s]))),
    false,
  );
  const xa = axis(
    rows.map((r) => num(r[x])),
    false,
  );
  const left = Math.max(...ya.ticks.map((t) => format(t, true).length)) * 6.4 + 12;
  const pad = { top: 10, right: 8, bottom: 26, left };
  const w = Math.max(10, width - pad.left - pad.right);
  const h = Math.max(10, height - pad.top - pad.bottom);
  const px = (v: number) => pad.left + ((v - xa.lo) / (xa.hi - xa.lo)) * w;
  const py = (v: number) => pad.top + h - ((v - ya.lo) / (ya.hi - ya.lo)) * h;
  const every = Math.max(1, Math.ceil((xa.ticks.length * 44) / w));
  const tip = hover && rows[hover.i];
  return (
    <div className="iui-chart-plot" style={{ height }}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={`scatter chart of ${series.join(', ')} by ${x}`}
        tabIndex={0}
        aria-description={exploreHint()}
        onPointerLeave={(event) => {
          if (event.pointerType !== 'touch' && !keyboard) setHover(null);
        }}
        onBlur={() => {
          if (keyboard) setHover(null);
          setKeyboard(false);
        }}
        onKeyDown={(event) => {
          const next = nextPoint(
            event,
            hover ? hover.i * series.length + hover.si : null,
            rows.length * series.length,
          );
          if (next !== undefined) {
            setKeyboard(true);
            setHover(
              next === null
                ? null
                : { i: Math.floor(next / series.length), si: next % series.length },
            );
          }
        }}
      >
        {ya.ticks.map((t) => (
          <g key={`y${t}`}>
            <line
              x1={pad.left}
              x2={pad.left + w}
              y1={py(t)}
              y2={py(t)}
              className="iui-chart-grid"
            />
            <text x={pad.left - 10} y={py(t) + 4} textAnchor="end" className="iui-chart-tick">
              {format(t, true)}
            </text>
          </g>
        ))}
        {xa.ticks.map((t, k) =>
          k % every === 0 ? (
            <text
              key={`x${t}`}
              x={px(t)}
              y={height - 6}
              textAnchor="middle"
              className="iui-chart-tick"
            >
              {Number(t.toFixed(6)).toLocaleString('en-US', {
                notation: Math.abs(t) >= 1e4 ? 'compact' : 'standard',
              })}
            </text>
          ) : null,
        )}
        {series.map((s, si) =>
          rows.map((r, i) => (
            <circle
              key={`${si}-${i}`}
              cx={px(num(r[x]))}
              cy={py(num(r[s]))}
              r={hover?.i === i && hover.si === si ? 6.5 : 5}
              fill={seriesColor(si)}
              fillOpacity={0.78}
              stroke="var(--iui-canvas)"
              strokeWidth={1.5}
              onPointerEnter={() => {
                setKeyboard(false);
                setHover({ i, si });
              }}
              onPointerDown={() => {
                setKeyboard(false);
                setHover({ i, si });
              }}
            />
          )),
        )}
      </svg>
      {tip && hover && (
        <PlotTooltip
          x={px(num(tip[x]))}
          y={Math.max(0, py(num(tip[series[hover.si]])) - 70)}
          width={width}
          height={height}
        >
          <strong>
            <MathText text={name ? String(tip[name]) : series[hover.si]} />
          </strong>
          <span>
            <MathText text={x} />{' '}
            <b>{num(tip[x]).toLocaleString('en-US', { maximumFractionDigits: 2 })}</b>
          </span>
          <span>
            <i style={{ background: seriesColor(hover.si) }} />
            <MathText text={series[hover.si]} /> <b>{format(num(tip[series[hover.si]]))}</b>
          </span>
        </PlotTooltip>
      )}
      <span className="sr-only" role="status">
        {keyboard && tip && hover
          ? `${name ? String(tip[name]) + ', ' : ''}${x}: ${num(tip[x])}, ${series[hover.si]}: ${format(num(tip[series[hover.si]]))}`
          : ''}
      </span>
    </div>
  );
}

function Pie({ spec, width }: { spec: Spec; width: number }) {
  const key = spec.series[0];
  const items = spec.rows.map((row) => ({
    label: label(row, spec.x),
    value: Math.max(0, num(key ? row[key] : 0)),
  }));
  const total = items.reduce((sum, item) => sum + item.value, 0) || 1;
  const size = Math.max(80, Math.min(200, width < 420 ? width * 0.62 : 200));
  const r = size / 2;
  const inner = spec.type === 'donut' ? r * 0.62 : 0;
  let angle = -Math.PI / 2;
  const point = (radius: number, a: number) =>
    `${(r + radius * Math.cos(a)).toFixed(2)},${(r + radius * Math.sin(a)).toFixed(2)}`;
  return (
    <div className="iui-pie">
      <svg
        width={size}
        height={size}
        role="img"
        aria-label={`${spec.type} chart of ${key ?? 'values'} by ${spec.x}`}
      >
        {items.map((item, i) => {
          const sweep = (item.value / total) * Math.PI * 2;
          const a0 = angle;
          const a1 = (angle += sweep);
          const large = sweep > Math.PI ? 1 : 0;
          if (sweep >= Math.PI * 2 - 1e-6)
            return inner ? (
              <circle
                key={i}
                cx={r}
                cy={r}
                r={(r + inner) / 2}
                fill="none"
                stroke={seriesColor(i)}
                strokeWidth={r - inner}
              />
            ) : (
              <circle key={i} cx={r} cy={r} r={r} fill={seriesColor(i)} />
            );
          const d = inner
            ? `M${point(r, a0)}A${r},${r} 0 ${large} 1 ${point(r, a1)}L${point(inner, a1)}A${inner},${inner} 0 ${large} 0 ${point(inner, a0)}Z`
            : `M${r},${r}L${point(r, a0)}A${r},${r} 0 ${large} 1 ${point(r, a1)}Z`;
          return (
            <path key={i} d={d} fill={seriesColor(i)} stroke="var(--iui-canvas)" strokeWidth={2}>
              <title>{`${item.label}: ${spec.format(item.value)}`}</title>
            </path>
          );
        })}
      </svg>
      <div className="iui-pie-legend">
        {items.map((item, i) => (
          <div key={i}>
            <i style={{ background: seriesColor(i) }} />
            <span>
              <MathText text={item.label} />
            </span>
            <b>{`${Math.round((item.value / total) * 1000) / 10}%`}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

const chartProps = z.object({
  type: z.enum(['bar', 'line', 'area', 'pie', 'donut', 'scatter']),
  data: z.array(z.record(z.string(), z.union([z.string(), z.number()]))),
  x: z.string().optional(),
  series: z.array(z.string()).optional(),
  format: z.enum(['number', 'currency', 'percent']).optional(),
  currency: z.string().optional(),
  stacked: z.boolean().optional(),
  height: z.number().optional(),
});

function toSpec(props: z.infer<typeof chartProps>): Spec | null {
  const rows = ((Array.isArray(props.data) ? props.data : []) as unknown[])
    .slice(0, 200)
    .filter((r): r is Row => !!r && typeof r === 'object' && !Array.isArray(r));
  const first = rows[0];
  if (!first) return null;
  const x =
    (props.x && props.x in first ? props.x : null) ??
    Object.keys(first).find((k) =>
      props.type === 'scatter' ? typeof first[k] === 'number' : typeof first[k] === 'string',
    ) ??
    Object.keys(first)[0];
  const series = [
    ...new Set(
      props.series?.length
        ? props.series.filter(
            (s) =>
              typeof s === 'string' &&
              s !== x &&
              rows.some((row) => Object.prototype.hasOwnProperty.call(row, s)),
          )
        : Object.keys(first).filter((k) => k !== x && typeof first[k] === 'number'),
    ),
  ].slice(0, 8);
  if (!series.length) return null;
  const type = (['bar', 'line', 'area', 'pie', 'donut', 'scatter'] as const).includes(props.type)
    ? props.type
    : 'bar';
  return {
    type,
    rows,
    x,
    series,
    stacked: !!props.stacked,
    height: Math.min(480, Math.max(140, props.height ?? 240)),
    format: makeFormat(props.format, props.currency),
  };
}

/** The height the drawn plot will take, known before its rows are complete. */
function reservedHeight(
  spec: Spec | null,
  type: string,
  height: number | undefined,
  width: number,
) {
  if (type === 'pie' || type === 'donut')
    return Math.max(80, Math.min(200, width > 0 && width < 420 ? width * 0.62 : 200));
  return spec?.height ?? Math.min(480, Math.max(140, height ?? 240));
}

export const Chart = defineComponent({
  name: 'Chart',
  props: chartProps,
  description:
    'Rows of data; x is the category key (a number key for scatter), series the value keys (default: every number key). percent values are like 45; currency is a code like "EUR".',
  component: function ChartView({ props }) {
    const [ref, width] = useWidth();
    const streaming = useIsStreaming();
    const spec = toSpec(props);
    const pie = spec?.type === 'pie' || spec?.type === 'donut';
    /* Half-streamed rows would rescale the axes on every token. Hold the
       plot's footprint (and the legend row, once the series are known) and
       draw once the data is complete. */
    const ready = spec && width > 0 && !streaming;
    const reserved = reservedHeight(spec, props.type, props.height, width);
    return (
      <figure className="iui-chart" ref={ref} aria-busy={streaming || undefined}>
        {ready ? (
          pie ? (
            <Pie spec={spec} width={width} />
          ) : spec.type === 'scatter' ? (
            <Scatter spec={spec} width={width} />
          ) : (
            <Cartesian spec={spec} width={width} />
          )
        ) : !streaming && !spec ? (
          <div className="iui-chart-empty" style={{ minHeight: reserved }} role="status">
            {i18n('common.noData', 'No data')}
          </div>
        ) : (
          <div className="iui-chart-pending" style={{ height: reserved }} aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
        )}
        {spec && !pie && <Legend series={spec.series} />}
      </figure>
    );
  },
});
