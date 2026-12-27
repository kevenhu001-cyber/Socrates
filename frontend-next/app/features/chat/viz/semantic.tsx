import { Typography } from '@heroui/react/typography';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLanguage } from '../../../lib/language';
import type { VizSpec } from './spec';
import { installVisualizationMath } from './typesetMath';
import { truncateLabel } from './labels';
import { VIZ_FONT_FAMILY } from './options';
import figureStyles from '../figureContent.module.css';

/**
 * Bespoke SVG layouts for the semantic templates (timeline, process,
 * comparison, number_line), ported from the legacy renderer
 * (`frontend/src/render/visualizationStatic.ts`).
 *
 * The drawings are laid out at the stage's own width so labels stay at full
 * size on a phone: the legacy client measured the stage and switched to a
 * narrow timeline below 560px. The same measurement happens here through a
 * ResizeObserver instead of a render-time width argument.
 */

interface SemanticItem {
  label: string;
  value?: string;
  detail?: string;
  numeric?: number;
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function textOf(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function semanticItems(payload: Record<string, unknown>): SemanticItem[] {
  const candidates = [payload.items, payload.entries, payload.steps, payload.events, payload.marks]
    .map((entry) => (Array.isArray(entry) ? entry : []))
    .filter((entry) => entry.length);
  const source: unknown[] = candidates[0] ?? [];
  return source
    .map((entry) => {
      const item = recordOf(entry);
      const numeric =
        typeof item.value === 'number'
          ? item.value
          : typeof item.at === 'number'
            ? item.at
            : undefined;
      return {
        label: textOf(item.label) || textOf(item.title) || textOf(item.name) || textOf(item.value),
        value: numeric == null ? textOf(item.value) || undefined : undefined,
        detail: textOf(item.detail) || textOf(item.description) || undefined,
        numeric,
      };
    })
    .filter((item) => item.label);
}

function displayValue(item: SemanticItem): string | undefined {
  if (item.value != null) return item.value;
  return item.numeric == null ? undefined : String(item.numeric);
}

function formattedNumber(value: number): string {
  return Number(Number(value).toPrecision(5)).toString();
}

const SEMANTIC_WIDTH = 760;
const NARROW_WIDTH = 560;

/** The stage width, so a narrow card can use a layout drawn at its own size. */
function useStageWidth() {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width ?? 0;
      if (next > 0) setWidth(next);
    });
    observer.observe(element);
    const initial = element.getBoundingClientRect().width;
    if (initial > 0) setWidth(initial);
    return () => observer.disconnect();
  }, []);
  return [host, width] as const;
}

function layoutWidthFor(width: number): number {
  if (!Number.isFinite(width) || width <= 0 || width >= NARROW_WIDTH) return SEMANTIC_WIDTH;
  return Math.max(280, Math.round(width));
}

function SvgFrame({
  label,
  width,
  height,
  children,
}: {
  label: string;
  width: number;
  height: number;
  children: ReactNode;
}) {
  return (
    <div className={figureStyles.semanticDiagram} role="img" aria-label={label || undefined}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
        style={{ fontFamily: VIZ_FONT_FAMILY }}
      >
        {children}
      </svg>
    </div>
  );
}

function Timeline({
  items,
  layoutWidth,
  label,
}: {
  items: SemanticItem[];
  layoutWidth: number;
  label: string;
}) {
  if (layoutWidth < NARROW_WIDTH) {
    const rowH = 58;
    const top = 26;
    const railX = 18;
    const textX = 38;
    const height = Math.max(1, items.length) * rowH + top;
    const chars = Math.max(6, Math.floor((layoutWidth - textX - 8) / 13));
    return (
      <SvgFrame label={label} width={layoutWidth} height={height}>
        {items.length > 1 && (
          <path
            className={figureStyles.semanticEdge}
            d={`M${railX} ${top} V${top + (items.length - 1) * rowH}`}
          />
        )}
        {items.map((item, index) => {
          const y = top + index * rowH;
          const value = displayValue(item);
          return (
            <g key={index} className={figureStyles.semanticNode}>
              <title>{[value, item.label, item.detail].filter(Boolean).join(' — ')}</title>
              <circle className={figureStyles.semanticMarker} cx={railX} cy={y} r={6} />
              <text dominantBaseline="middle" textAnchor="start" x={textX} y={y}>
                {truncateLabel(item.label, chars)}
              </text>
              {value && (
                <text
                  className={figureStyles.semanticNodeDetail}
                  dominantBaseline="middle"
                  textAnchor="start"
                  x={textX}
                  y={y + 19}
                >
                  {truncateLabel(value, chars + 4)}
                </text>
              )}
            </g>
          );
        })}
      </SvgFrame>
    );
  }

  const width = SEMANTIC_WIDTH;
  const height = 210;
  const axisY = 105;
  const left = 36;
  const right = width - 36;
  const gap = items.length > 1 ? (right - left) / (items.length - 1) : 0;
  return (
    <SvgFrame label={label} width={width} height={height}>
      <path className={figureStyles.semanticEdge} d={`M${left} ${axisY} H${right}`} />
      {items.map((item, index) => {
        const x = items.length === 1 ? width / 2 : left + index * gap;
        const top = index % 2 === 0;
        const markerY = top ? axisY - 20 : axisY + 20;
        const textY = top ? 36 : 176;
        const value = displayValue(item);
        return (
          <g key={index} className={figureStyles.semanticNode}>
            <title>{[value, item.label, item.detail].filter(Boolean).join(' — ')}</title>
            <circle className={figureStyles.semanticMarker} cx={x} cy={markerY} r={7} />
            <path className={figureStyles.semanticEdge} d={`M${x} ${markerY} V${axisY}`} />
            <text textAnchor="middle" x={x} y={textY}>
              {truncateLabel(item.label, items.length > 6 ? 14 : 22)}
            </text>
            {value && (
              <text className={figureStyles.semanticNodeDetail} textAnchor="middle" x={x} y={textY + 18}>
                {truncateLabel(value, 18)}
              </text>
            )}
          </g>
        );
      })}
    </SvgFrame>
  );
}

function Process({
  items,
  layoutWidth,
  label,
}: {
  items: SemanticItem[];
  layoutWidth: number;
  label: string;
}) {
  const rawId = useId();
  const markerId = `semantic-arrow-${rawId.replace(/[^a-zA-Z0-9-]/g, '')}`;
  const width = layoutWidth;
  /* Every step box is 152 wide: a narrow stage holds as many columns as fit
     at full size instead of shrinking four of them. */
  const fit = Math.max(1, Math.floor(width / 168));
  const columns = Math.max(
    1,
    Math.min(fit, 4, items.length, Math.ceil(Math.sqrt(items.length * 1.5))),
  );
  const rows = Math.ceil(items.length / columns);
  const cellW = width / columns;
  const nodeW = cellW >= 200 ? Math.min(220, Math.round(cellW - 32)) : 152;
  const halfW = nodeW / 2;
  const cellH = 88;
  const height = rows * cellH + 10;
  const positions = items.map((_, index) => {
    const row = Math.floor(index / columns);
    let col = index % columns;
    if (row % 2 === 1) col = columns - col - 1;
    return { x: col * cellW + cellW / 2, y: row * cellH + 46 };
  });
  return (
    <SvgFrame label={label} width={width} height={height}>
      <defs>
        <marker id={markerId} markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
          <path d="M0,0 L0,6 L7,3 z" fill="currentColor" />
        </marker>
      </defs>
      {items.slice(0, -1).map((_, index) => {
        const from = positions[index];
        const to = positions[index + 1];
        const sameRow = Math.floor(index / columns) === Math.floor((index + 1) / columns);
        const x1 = sameRow ? from.x + (to.x > from.x ? halfW : -halfW) : from.x;
        const y1 = sameRow ? from.y : from.y + 26;
        const x2 = sameRow ? to.x - (to.x > from.x ? halfW : -halfW) : to.x;
        const y2 = sameRow ? to.y : to.y - 26;
        /* A step directly below its predecessor joins with a straight line;
         offsetting the control points would bow the connector sideways. */
        const path =
          sameRow || Math.abs(x1 - x2) < 1
            ? `M${x1} ${y1} L${x2} ${y2}`
            : `M${x1} ${y1} C${x1 + 36} ${(y1 + y2) / 2}, ${x2 - 36} ${(y1 + y2) / 2}, ${x2} ${y2}`;
        return (
          <path
            key={index}
            className={figureStyles.semanticEdge}
            d={path}
            markerEnd={`url(#${markerId})`}
          />
        );
      })}
      {items.map((item, index) => {
        const point = positions[index];
        return (
          <g key={index} className={figureStyles.semanticNode}>
            <title>{[item.label, item.detail].filter(Boolean).join(' — ')}</title>
            <rect x={point.x - halfW} y={point.y - 26} width={nodeW} height={52} rx={12} />
            <circle
              className={figureStyles.semanticMarker}
              cx={point.x - halfW + 16}
              cy={point.y - 11}
              r={10}
            />
            <text
              className={figureStyles.semanticStepNumber}
              x={point.x - halfW + 16}
              y={point.y - 7}
              textAnchor="middle"
            >
              {index + 1}
            </text>
            <text dominantBaseline="middle" textAnchor="middle" x={point.x + 6} y={point.y - 4}>
              {truncateLabel(item.label, nodeW > 180 ? 22 : 18)}
            </text>
            {item.detail && (
              <text
                className={figureStyles.semanticNodeDetail}
                textAnchor="middle"
                x={point.x}
                y={point.y + 16}
              >
                {truncateLabel(item.detail, nodeW > 180 ? 28 : 22)}
              </text>
            )}
          </g>
        );
      })}
    </SvgFrame>
  );
}

function Comparison({
  items,
  layoutWidth,
  label,
}: {
  items: SemanticItem[];
  layoutWidth: number;
  label: string;
}) {
  const width = layoutWidth;
  const columns = Math.max(1, Math.min(4, items.length, Math.floor(width / 190)));
  const rows = Math.ceil(items.length / columns);
  const cellW = width / columns;
  const cellH = 128;
  const height = rows * cellH + 8;
  return (
    <SvgFrame label={label} width={width} height={height}>
      {items.map((item, index) => {
        const x = (index % columns) * cellW + 8;
        const y = Math.floor(index / columns) * cellH + 4;
        const value = displayValue(item);
        return (
          <g key={index} className={figureStyles.semanticNode}>
            <title>{[item.label, value, item.detail].filter(Boolean).join(' — ')}</title>
            <rect x={x} y={y} width={cellW - 16} height={118} rx={12} />
            <text textAnchor="middle" x={x + (cellW - 16) / 2} y={y + 28}>
              {truncateLabel(item.label, columns > 2 ? 16 : 24)}
            </text>
            {value && (
              <text
                className={figureStyles.semanticValue}
                textAnchor="middle"
                x={x + (cellW - 16) / 2}
                y={y + 62}
              >
                {truncateLabel(value, 20)}
              </text>
            )}
            {item.detail && (
              <text
                className={figureStyles.semanticNodeDetail}
                textAnchor="middle"
                x={x + (cellW - 16) / 2}
                y={y + 92}
              >
                {truncateLabel(item.detail, columns > 2 ? 22 : 34)}
              </text>
            )}
          </g>
        );
      })}
    </SvgFrame>
  );
}

function NumberLine({
  items,
  layoutWidth,
  label,
}: {
  items: SemanticItem[];
  layoutWidth: number;
  label: string;
}) {
  const entries = items
    .map((item, index) => {
      const parsed = item.numeric ?? Number(item.value);
      return { item, value: Number.isFinite(parsed) ? parsed : index };
    })
    .sort((a, b) => a.value - b.value);
  const values = entries.map((entry) => entry.value);
  let min = Math.min(...values);
  let max = Math.max(...values);
  const spread = max - min || 2;
  min -= spread * 0.12;
  max += spread * 0.12;
  const narrow = layoutWidth < NARROW_WIDTH;
  const width = layoutWidth;
  const height = 204;
  const left = narrow ? 20 : 36;
  const right = width - left;
  const axisY = 102;
  /* Labels in one lane keep this much room; a narrow axis packs them tighter. */
  const spacing = narrow ? 72 : 112;
  const xAt = (value: number) => left + ((value - min) / (max - min)) * (right - left);
  const lanes: Array<Array<{ item: SemanticItem; pointX: number; labelX: number }>> = [
    [],
    [],
    [],
    [],
  ];
  entries.forEach((entry, index) => {
    lanes[index % 4].push({ item: entry.item, pointX: xAt(entry.value), labelX: xAt(entry.value) });
  });
  lanes.forEach((lane) => {
    lane.sort((a, b) => a.labelX - b.labelX);
    for (let i = 1; i < lane.length; i++)
      lane[i].labelX = Math.max(lane[i].labelX, lane[i - 1].labelX + spacing);
    for (let j = lane.length - 1; j >= 0; j--) {
      const maxX = right - 20 - (lane.length - 1 - j) * spacing;
      lane[j].labelX = Math.min(lane[j].labelX, maxX);
    }
    for (let k = 1; k < lane.length; k++)
      lane[k].labelX = Math.max(lane[k].labelX, lane[k - 1].labelX + spacing);
  });
  const layout = new Map<SemanticItem, { pointX: number; labelX: number; lane: number }>();
  lanes.forEach((lane, laneIndex) => {
    lane.forEach((entry) => layout.set(entry.item, { ...entry, lane: laneIndex }));
  });
  return (
    <SvgFrame label={label} width={width} height={height}>
      <path className={figureStyles.semanticEdge} d={`M${left} ${axisY} H${right}`} />
      {entries.map((entry, index) => {
        const point = layout.get(entry.item);
        if (!point) return null;
        const top = point.lane < 2;
        const labelY = [32, 62, 148, 178][point.lane];
        const lineY = top ? labelY + 26 : labelY - 12;
        return (
          <g key={index} className={figureStyles.semanticNode}>
            <title>{`${entry.item.label}: ${formattedNumber(entry.value)}`}</title>
            <path
              d={`M${point.pointX} ${axisY - 8} V${axisY + 8}`}
              stroke="currentColor"
              strokeWidth={2}
            />
            <circle className={figureStyles.semanticMarker} cx={point.pointX} cy={axisY} r={5} />
            <text textAnchor="middle" x={point.labelX} y={labelY}>
              {truncateLabel(entry.item.label, narrow ? 8 : 14)}
            </text>
            <text
              className={figureStyles.semanticNodeDetail}
              textAnchor="middle"
              x={point.labelX}
              y={top ? labelY + 18 : labelY + 17}
            >
              {formattedNumber(entry.value)}
            </text>
            <path
              className={figureStyles.semanticEdge}
              d={`M${point.pointX} ${top ? axisY - 8 : axisY + 8} L${point.labelX} ${lineY}`}
            />
          </g>
        );
      })}
    </SvgFrame>
  );
}

export function SemanticFigure({ spec }: { spec: VizSpec }) {
  const t = useLanguage();
  const [host, width] = useStageWidth();
  useEffect(() => {
    if (host.current) return installVisualizationMath(host.current);
  }, [host]);
  const items = semanticItems(spec.payload);
  const layoutWidth = layoutWidthFor(width);
  const label = spec.accessibilitySummary || spec.title || '';
  const body = !items.length ? (
    <Typography.Paragraph size="sm" color="muted">
      {t({ en: 'This figure has no readable data.', zh: '该图形没有可读数据。' })}
    </Typography.Paragraph>
  ) : spec.template === 'number_line' ? (
    <NumberLine items={items} layoutWidth={layoutWidth} label={label} />
  ) : spec.template === 'process' ? (
    <Process items={items} layoutWidth={layoutWidth} label={label} />
  ) : spec.template === 'comparison' ? (
    <Comparison items={items} layoutWidth={layoutWidth} label={label} />
  ) : (
    <Timeline items={items} layoutWidth={layoutWidth} label={label} />
  );
  return <div ref={host}>{body}</div>;
}
