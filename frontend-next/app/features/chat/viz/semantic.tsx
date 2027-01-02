import { Typography } from '@heroui/react/typography';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLanguage } from '../../../lib/language';
import type { VizSpec } from './spec';
import { MATH_LABEL_TRIGGER } from '../../../lib/latex';
import { installVisualizationMath } from './typesetMath';
import { VIZ_FONT_FAMILY } from './options';
import { RichText } from '../RichText';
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
  role?: string;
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
        role: textOf(item.role) || undefined,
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

/* Estimate rendered text width so labels truncate by the space they actually
   occupy: CJK glyphs are roughly square while Latin glyphs are narrower. */
function glyphWidth(char: string, fontSize: number) {
  const code = char.codePointAt(0) ?? 0;
  if (code >= 0x2e80) return fontSize;
  if (char === ' ') return fontSize * 0.3;
  if (/[ilI.,:;'|!]/.test(char)) return fontSize * 0.32;
  if (/[mwMW]/.test(char)) return fontSize * 0.9;
  return fontSize * 0.58;
}

function fitText(value: unknown, maxWidth: number, fontSize: number) {
  const source = textOf(value);
  /* Formula labels are typeset by the math overlay; truncating them would
     break their delimiters. */
  if (MATH_LABEL_TRIGGER.test(source)) return source;
  const chars = Array.from(source);
  if (!chars.length) return '';
  let width = 0;
  let out = '';
  for (const char of chars) {
    const next = width + glyphWidth(char, fontSize);
    if (next > maxWidth) {
      const trimmed = out.trimEnd();
      return trimmed.length ? `${trimmed}…` : `${char}…`;
    }
    out += char;
    width = next;
  }
  return out;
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
    const rowH = 64;
    const top = 28;
    const railX = 20;
    const textX = 42;
    const height = Math.max(1, items.length) * rowH + top;
    const maxWidth = Math.max(60, layoutWidth - textX - 12);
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
              <line
                className={figureStyles.semanticStem}
                x1={railX + 6}
                y1={y}
                x2={textX - 6}
                y2={y}
              />
              <circle className={figureStyles.semanticMarker} cx={railX} cy={y} r={5} />
              <text dominantBaseline="middle" textAnchor="start" x={textX} y={value ? y - 6 : y}>
                {fitText(item.label, maxWidth, 14)}
              </text>
              {value && (
                <text
                  className={figureStyles.semanticNodeDetail}
                  dominantBaseline="middle"
                  textAnchor="start"
                  x={textX}
                  y={y + 13}
                >
                  {fitText(value, maxWidth, 12)}
                </text>
              )}
            </g>
          );
        })}
      </SvgFrame>
    );
  }

  const width = SEMANTIC_WIDTH;
  const height = 188;
  const axisY = 94;
  const left = 56;
  const right = width - 56;
  const gap = items.length > 1 ? (right - left) / (items.length - 1) : 0;
  const maxWidth = items.length > 1 ? Math.max(64, gap - 14) : width - 96;
  return (
    <SvgFrame label={label} width={width} height={height}>
      <path className={figureStyles.semanticEdge} d={`M${left} ${axisY} H${right}`} />
      {items.map((item, index) => {
        const x = items.length === 1 ? width / 2 : left + index * gap;
        const top = index % 2 === 0;
        const value = displayValue(item);
        const stemEnd = top ? axisY - 26 : axisY + 26;
        const textY = top ? (value ? 40 : 54) : value ? 142 : 140;
        return (
          <g key={index} className={figureStyles.semanticNode}>
            <title>{[value, item.label, item.detail].filter(Boolean).join(' — ')}</title>
            <line
              className={figureStyles.semanticStem}
              x1={x}
              y1={top ? axisY - 6 : axisY + 6}
              x2={x}
              y2={stemEnd}
            />
            <circle className={figureStyles.semanticMarker} cx={x} cy={axisY} r={5.5} />
            <text textAnchor="middle" x={x} y={textY}>
              {fitText(item.label, maxWidth, 14)}
            </text>
            {value && (
              <text
                className={figureStyles.semanticNodeDetail}
                textAnchor="middle"
                x={x}
                y={textY + 18}
              >
                {fitText(value, maxWidth, 12)}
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
  const cellH = 92;
  const height = rows * cellH + 10;
  const positions = items.map((_, index) => {
    const row = Math.floor(index / columns);
    let col = index % columns;
    if (row % 2 === 1) col = columns - col - 1;
    return { x: col * cellW + cellW / 2, y: row * cellH + 48 };
  });
  return (
    <SvgFrame label={label} width={width} height={height}>
      <defs>
        <marker
          id={markerId}
          viewBox="0 0 8 8"
          refX="6.5"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path className={figureStyles.semanticArrow} d="M0.5,1 L6.5,4 L0.5,7 Z" />
        </marker>
      </defs>
      {items.slice(0, -1).map((_, index) => {
        const from = positions[index];
        const to = positions[index + 1];
        const sameRow = Math.floor(index / columns) === Math.floor((index + 1) / columns);
        const x1 = sameRow ? from.x + (to.x > from.x ? halfW : -halfW) : from.x;
        const y1 = sameRow ? from.y : from.y + 27;
        const x2 = sameRow ? to.x - (to.x > from.x ? halfW : -halfW) : to.x;
        const y2 = sameRow ? to.y : to.y - 27;
        /* A step directly below its predecessor joins with a straight line;
           otherwise route through a clean orthogonal rounded elbow instead of
           a skewed serpentine curve. */
        let path: string;
        if (sameRow || Math.abs(x1 - x2) < 1) {
          path = `M${x1} ${y1} L${x2} ${y2}`;
        } else {
          const midY = (y1 + y2) / 2;
          const dir = x2 > x1 ? 1 : -1;
          const r = Math.min(10, Math.abs(x2 - x1) / 2, Math.abs(midY - y1));
          path =
            `M${x1} ${y1} L${x1} ${midY - r}` +
            ` Q${x1} ${midY} ${x1 + dir * r} ${midY}` +
            ` L${x2 - dir * r} ${midY}` +
            ` Q${x2} ${midY} ${x2} ${midY + r}` +
            ` L${x2} ${y2}`;
        }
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
        const hasDetail = Boolean(item.detail);
        const badgeY = hasDetail ? point.y - 7 : point.y;
        const textX = point.x - halfW + 34;
        const textWidth = Math.max(48, nodeW - 34 - 12);
        return (
          <g key={index} className={figureStyles.semanticNode}>
            <title>{[item.label, item.detail].filter(Boolean).join(' — ')}</title>
            <rect x={point.x - halfW} y={point.y - 27} width={nodeW} height={54} rx={10} />
            <circle
              className={figureStyles.semanticStepBadge}
              cx={point.x - halfW + 19}
              cy={badgeY}
              r={9}
            />
            <text
              className={figureStyles.semanticStepNumber}
              dominantBaseline="middle"
              x={point.x - halfW + 19}
              y={badgeY}
              textAnchor="middle"
            >
              {index + 1}
            </text>
            <text
              dominantBaseline="middle"
              textAnchor="start"
              x={textX}
              y={hasDetail ? point.y - 7 : point.y}
            >
              {fitText(item.label, textWidth, 14)}
            </text>
            {item.detail && (
              <text
                className={figureStyles.semanticNodeDetail}
                dominantBaseline="middle"
                textAnchor="start"
                x={textX}
                y={point.y + 10}
              >
                {fitText(item.detail, textWidth, 12)}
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
  const cellH = 116;
  const height = rows * cellH + 4;
  const innerW = Math.max(60, cellW - 16 - 28);
  return (
    <SvgFrame label={label} width={width} height={height}>
      {items.map((item, index) => {
        const x = (index % columns) * cellW + 8;
        const y = Math.floor(index / columns) * cellH + 2;
        const cardW = cellW - 16;
        const value = displayValue(item);
        return (
          <g key={index} className={figureStyles.semanticNode}>
            <title>{[item.label, value, item.detail].filter(Boolean).join(' — ')}</title>
            <rect x={x} y={y} width={cardW} height={108} rx={12} />
            {index === 0 && (
              <line
                className={figureStyles.semanticCardAccent}
                x1={x + 14}
                y1={y + 1}
                x2={x + Math.min(48, cardW - 14)}
                y2={y + 1}
              />
            )}
            <text className={figureStyles.semanticNodeLabel} x={x + 16} y={y + 26}>
              {fitText(item.label, innerW, 12)}
            </text>
            {value && (
              <>
                <line
                  className={figureStyles.semanticCardDivider}
                  x1={x + 16}
                  y1={y + 36}
                  x2={x + cardW - 16}
                  y2={y + 36}
                />
                <text className={figureStyles.semanticValue} x={x + 16} y={y + 62}>
                  {fitText(value, innerW, 18)}
                </text>
              </>
            )}
            {item.detail && (
              <text
                className={figureStyles.semanticNodeDetail}
                x={x + 16}
                y={y + 86}
              >
                {fitText(item.detail, innerW, 12)}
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
  const height = 196;
  const left = narrow ? 20 : 36;
  const right = width - left;
  const axisY = 98;
  /* Labels in one lane keep this much room; a narrow axis packs them tighter. */
  const spacing = narrow ? 72 : 112;
  const xAt = (value: number) => left + ((value - min) / (max - min)) * (right - left);
  /* Prefer inner lanes first and pack greedily by actual horizontal clearance
     so crowded marks never overlap or cross needlessly. */
  const laneOrder = [1, 2, 0, 3];
  const lanes: Array<Array<{ item: SemanticItem; pointX: number; labelX: number }>> = [
    [],
    [],
    [],
    [],
  ];
  entries.forEach((entry) => {
    const px = xAt(entry.value);
    let chosen = laneOrder[0];
    for (const laneIndex of laneOrder) {
      const last = lanes[laneIndex][lanes[laneIndex].length - 1];
      if (!last || px - last.pointX >= spacing) {
        chosen = laneIndex;
        break;
      }
    }
    lanes[chosen].push({ item: entry.item, pointX: px, labelX: px });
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
  const textWidth = spacing - 10;
  return (
    <SvgFrame label={label} width={width} height={height}>
      <path className={figureStyles.semanticEdge} d={`M${left} ${axisY} H${right}`} />
      {entries.map((entry, index) => {
        const point = layout.get(entry.item);
        if (!point) return null;
        const top = point.lane < 2;
        const labelY = [32, 62, 142, 172][point.lane];
        const stemStartY = top ? axisY - 6 : axisY + 6;
        const stemEndY = top ? labelY + 21 : labelY - 12;
        const dx = point.labelX - point.pointX;
        const elbowY = top ? Math.min(stemStartY - 8, stemEndY + 8) : Math.max(stemStartY + 8, stemEndY - 8);
        const leaderPath =
          Math.abs(dx) < 2
            ? `M${point.pointX} ${stemStartY} V${stemEndY}`
            : `M${point.pointX} ${stemStartY} V${elbowY} H${point.labelX} V${stemEndY}`;
        return (
          <g key={index} className={figureStyles.semanticNode}>
            <title>{`${entry.item.label}: ${formattedNumber(entry.value)}`}</title>
            <path className={figureStyles.semanticStem} d={leaderPath} />
            <path
              className={figureStyles.semanticTick}
              d={`M${point.pointX} ${axisY - 6} V${axisY + 6}`}
            />
            <circle className={figureStyles.semanticMarker} cx={point.pointX} cy={axisY} r={4.5} />
            <text textAnchor="middle" x={point.labelX} y={labelY}>
              {fitText(entry.item.label, textWidth, 13)}
            </text>
            <text
              className={figureStyles.semanticNodeDetail}
              textAnchor="middle"
              x={point.labelX}
              y={labelY + 16}
            >
              {fitText(formattedNumber(entry.value), textWidth, 12)}
            </text>
          </g>
        );
      })}
    </SvgFrame>
  );
}

interface GraphNode {
  id: string;
  label: string;
  detail?: string;
  role?: string;
}

interface GraphEdge {
  from: string;
  to: string;
  label?: string;
}

function graphData(payload: Record<string, unknown>): {
  nodes: GraphNode[];
  edges: GraphEdge[];
} {
  const nodes = (Array.isArray(payload.nodes) ? payload.nodes : [])
    .map((raw, index) => {
      const node = recordOf(raw);
      const id = textOf(node.id) || `node_${index}`;
      const label = textOf(node.label) || textOf(node.title) || id;
      return {
        id,
        label,
        detail: textOf(node.detail) || textOf(node.description) || undefined,
        role: textOf(node.role) || undefined,
      } satisfies GraphNode;
    })
    .filter((node) => node.label);
  const ids = new Set(nodes.map((node) => node.id));
  const edges = (Array.isArray(payload.edges) ? payload.edges : [])
    .map((raw) => {
      const edge = recordOf(raw);
      return {
        from: textOf(edge.from),
        to: textOf(edge.to),
        label: textOf(edge.label) || textOf(edge.relation) || undefined,
      } satisfies GraphEdge;
    })
    .filter((edge) => ids.has(edge.from) && ids.has(edge.to) && edge.from !== edge.to);
  return { nodes, edges };
}

function estimateTextWidth(value: string, fontSize: number) {
  return [...value].reduce((sum, char) => sum + glyphWidth(char, fontSize), 0);
}

function KnowledgeGraph({
  payload,
  layoutWidth,
  label,
}: {
  payload: Record<string, unknown>;
  layoutWidth: number;
  label: string;
}) {
  const { nodes, edges } = graphData(payload);
  if (!nodes.length) return null;
  const visible = nodes.slice(0, 16);
  const ids = new Set(visible.map((node) => node.id));
  const visibleEdges = edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to));
  const adjacency = new Map<string, string[]>();
  const degree = new Map<string, number>();
  for (const node of visible) {
    adjacency.set(node.id, []);
    degree.set(node.id, 0);
  }
  for (const edge of visibleEdges) {
    adjacency.get(edge.from)?.push(edge.to);
    adjacency.get(edge.to)?.push(edge.from);
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
  }
  const root =
    visible.find((node) => /^(root|core|main|center)$/i.test(node.role ?? '')) ??
    [...visible].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))[0]!;

  const level = new Map<string, number>([[root.id, 0]]);
  const queue = [root.id];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor]!;
    const nextLevel = (level.get(current) ?? 0) + 1;
    for (const neighbor of adjacency.get(current) ?? []) {
      if (level.has(neighbor)) continue;
      level.set(neighbor, nextLevel);
      queue.push(neighbor);
    }
  }
  let maxLevel = Math.max(0, ...level.values());
  for (const node of visible) {
    if (level.has(node.id)) continue;
    level.set(node.id, maxLevel + 1);
  }
  maxLevel = Math.max(maxLevel, ...level.values());

  const width = layoutWidth;
  const height = Math.max(280, Math.min(480, 200 + maxLevel * 72));
  const cx = width / 2;
  const cy = height / 2;
  const rings = new Map<number, GraphNode[]>();
  for (const node of visible) {
    const depth = level.get(node.id) ?? 0;
    const group = rings.get(depth) ?? [];
    group.push(node);
    rings.set(depth, group);
  }
  const positions = new Map<string, { x: number; y: number }>();
  for (let depth = 0; depth <= maxLevel; depth += 1) {
    const group = rings.get(depth) ?? [];
    if (depth === 0) {
      for (const node of group) positions.set(node.id, { x: cx, y: cy });
      continue;
    }
    const rx = Math.min(width * 0.37, 94 + depth * 66);
    const ry = Math.min(height * 0.36, 62 + depth * 44);
    group.forEach((node, index) => {
      const angle =
        -Math.PI / 2 + (index / Math.max(1, group.length)) * Math.PI * 2 + depth * 0.24;
      positions.set(node.id, {
        x: cx + Math.cos(angle) * rx,
        y: cy + Math.sin(angle) * ry,
      });
    });
  }

  return (
    <SvgFrame label={label} width={width} height={height}>
      {visibleEdges.map((edge, index) => {
        const from = positions.get(edge.from);
        const to = positions.get(edge.to);
        if (!from || !to) return null;
        const rootEdge = edge.from === root.id || edge.to === root.id;
        const midX = (from.x + to.x) / 2;
        const midY = (from.y + to.y) / 2;
        return (
          <g key={`${edge.from}:${edge.to}:${index}`}>
            <line
              className={
                rootEdge ? `${figureStyles.kgEdge} ${figureStyles.kgEdgeRoot}` : figureStyles.kgEdge
              }
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
            />
            {edge.label && (
              <text className={figureStyles.kgEdgeLabel} x={midX} y={midY - 5} textAnchor="middle">
                {fitText(edge.label, 110, 11)}
              </text>
            )}
          </g>
        );
      })}
      {visible.map((node) => {
        const point = positions.get(node.id);
        if (!point) return null;
        const isRoot = node.id === root.id;
        const text = fitText(node.label, 132, 13);
        const boxWidth = Math.min(160, Math.max(60, Math.round(estimateTextWidth(text, 13)) + 28));
        return (
          <g
            key={node.id}
            className={
              isRoot ? `${figureStyles.kgNode} ${figureStyles.kgNodeRoot}` : figureStyles.kgNode
            }
          >
            <title>{node.detail ? `${node.label} — ${node.detail}` : node.label}</title>
            <rect
              x={point.x - boxWidth / 2}
              y={point.y - 16}
              width={boxWidth}
              height={32}
              rx={16}
            />
            <text x={point.x} y={point.y} dominantBaseline="middle" textAnchor="middle">
              {text}
            </text>
          </g>
        );
      })}
    </SvgFrame>
  );
}

function ExerciseSet({
  items,
  label,
}: {
  items: SemanticItem[];
  label: string;
}) {
  const t = useLanguage();
  return (
    <div className={figureStyles.exerciseSet} role="group" aria-label={label || undefined}>
      {items.map((item, index) => (
        <article key={`${index}:${item.label}`} className={figureStyles.exerciseItem}>
          <span className={figureStyles.exerciseNumber} aria-hidden>
            {index + 1}
          </span>
          <div className={figureStyles.exerciseBody}>
            <div className={figureStyles.exerciseQuestion}>
              <RichText inline text={item.label} />
            </div>
            {item.value ? <span className={figureStyles.exerciseTag}>{item.value}</span> : null}
            {item.detail ? (
              <details className={figureStyles.exerciseAnswer}>
                <summary>{t({ en: 'Answer', zh: '查看答案' })}</summary>
                <div className={figureStyles.exerciseAnswerBody}>
                  <RichText text={item.detail} />
                </div>
              </details>
            ) : null}
          </div>
        </article>
      ))}
    </div>
  );
}

function TypographyLayout({
  items,
  label,
}: {
  items: SemanticItem[];
  label: string;
}) {
  return (
    <div className={figureStyles.editorial} role="group" aria-label={label || undefined}>
      {items.map((item, index) => {
        const role = item.role?.toLowerCase();
        if (role === 'lead') {
          return (
            <div key={`${index}:${item.label}`} className={figureStyles.editorialLead}>
              <RichText text={item.detail || item.label} />
            </div>
          );
        }
        if (role === 'quote') {
          return (
            <figure key={`${index}:${item.label}`} className={figureStyles.editorialQuote}>
              <RichText text={item.detail || item.label} />
              {item.detail ? <figcaption>{item.label}</figcaption> : null}
            </figure>
          );
        }
        if (role === 'note') {
          return (
            <aside key={`${index}:${item.label}`} className={figureStyles.editorialNote}>
              <strong>{item.label}</strong>
              {item.detail ? <RichText text={item.detail} /> : null}
            </aside>
          );
        }
        return (
          <section key={`${index}:${item.label}`} className={figureStyles.editorialSection}>
            <h3>{item.label}</h3>
            {item.detail ? <RichText text={item.detail} /> : null}
          </section>
        );
      })}
    </div>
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
  let body: ReactNode;
  if (spec.template === 'knowledge_graph') {
    body = <KnowledgeGraph payload={spec.payload || {}} layoutWidth={layoutWidth} label={label} />;
  } else if (!items.length) {
    body = (
      <Typography.Paragraph size="sm" color="muted">
        {t({ en: 'This figure has no readable data.', zh: '该图形没有可读数据。' })}
      </Typography.Paragraph>
    );
  } else if (spec.template === 'number_line') {
    body = <NumberLine items={items} layoutWidth={layoutWidth} label={label} />;
  } else if (spec.template === 'process') {
    body = <Process items={items} layoutWidth={layoutWidth} label={label} />;
  } else if (spec.template === 'comparison') {
    body = <Comparison items={items} layoutWidth={layoutWidth} label={label} />;
  } else if (spec.template === 'exercises') {
    body = <ExerciseSet items={items} label={label} />;
  } else if (spec.template === 'typography') {
    body = <TypographyLayout items={items} label={label} />;
  } else {
    body = <Timeline items={items} layoutWidth={layoutWidth} label={label} />;
  }
  return <div ref={host}>{body}</div>;
}
