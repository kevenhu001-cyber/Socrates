import { Button as HeroButton } from '@heroui/react/button';
import { useResolvedAppearance } from '../../lib/display';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';
import { useLanguage } from '../../lib/language';
import { VIZ_FONT_FAMILY } from './viz/options';
import { FigureFailure, FigureStatus } from './viz/FigureCard';
import { readThemeColor } from './viz/themeColors';
import { dispatchPrompt } from './surface/runtime';
import styles from './chat.module.css';

function colorChannels(color: string) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    const value = hex[1];
    const full =
      value.length === 3
        ? value
            .split('')
            .map((part) => part + part)
            .join('')
        : value;
    return [0, 2, 4].map((index) => Number.parseInt(full.slice(index, index + 2), 16)) as [
      number,
      number,
      number,
    ];
  }
  const rgb = /^rgba?\(\s*(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)/i.exec(color);
  if (!rgb) return null;
  return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] as [number, number, number];
}

function mixColor(accent: string, base: string, amount: number) {
  const source = colorChannels(accent);
  const target = colorChannels(base);
  if (!source || !target) return accent;
  const channels = source.map((channel, index) =>
    Math.round(channel * amount + target[index] * (1 - amount)),
  );
  return `rgb(${channels[0]}, ${channels[1]}, ${channels[2]})`;
}

function fitDiagramBounds(diagram: SVGSVGElement) {
  const box = diagram.viewBox.baseVal;
  if (!box.width || !box.height) return;
  const bounds = diagram.getBBox();
  if (
    !bounds.width ||
    !bounds.height ||
    ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)
  )
    return;
  const slack = 1;
  if (
    bounds.x >= box.x - slack &&
    bounds.y >= box.y - slack &&
    bounds.x + bounds.width <= box.x + box.width + slack &&
    bounds.y + bounds.height <= box.y + box.height + slack
  )
    return;

  // Mermaid's offscreen bounds can differ from the attached SVG. Frame
  // the painted artwork only when the vendor viewBox would clip it.
  const padding = 8;
  const width = Math.ceil(bounds.width + 2 * padding);
  const height = Math.ceil(bounds.height + 2 * padding);
  diagram.setAttribute('viewBox', `${bounds.x - padding} ${bounds.y - padding} ${width} ${height}`);
  diagram.style.maxWidth = `min(100%, ${width}px)`;
}

/** Renders a ```mermaid fence. Loaded through a lazy chunk, so the mermaid
 * bundle is only fetched when a conversation actually contains a diagram. */
export default function MermaidDiagram({
  code,
  fill = false,
}: Readonly<{ code: string; fill?: boolean }>) {
  const t = useLanguage();
  const scheme = useResolvedAppearance();
  const [svg, setSvg] = useState('');
  const [failed, setFailed] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const rawId = useId();
  const renderId = `mermaid-${rawId.replace(/[^a-zA-Z0-9-]/g, '')}`;

  useEffect(() => {
    let cancelled = false;
    const measurementHost = document.createElement('div');
    measurementHost.style.cssText =
      'position:fixed;top:0;left:-10000px;width:1024px;pointer-events:none;visibility:hidden';
    document.body.appendChild(measurementHost);
    const dark = scheme === 'dark';
    const canvas = readThemeColor('--background', dark ? '#000000' : '#ffffff');
    const foreground = readThemeColor('--foreground', dark ? '#ededed' : '#0d0d0d');
    const muted = readThemeColor('--muted', dark ? '#b3b3b3' : '#5c5c5c');
    const line = readThemeColor('--border', dark ? 'rgb(255 255 255 / 16%)' : 'rgb(0 0 0 / 12%)');
    const surface = readThemeColor('--surface-secondary', dark ? '#2f2f2f' : '#f3f3f3');
    const surfaceStrong = readThemeColor('--surface-tertiary', dark ? '#414141' : '#e8e8e8');
    const accent = readThemeColor('--sc-chart-primary', dark ? '#79b8ff' : '#2f6fdb');
    /* Quiet, low-contrast fills keep boxes secondary to their labels; the
       canvas itself carries the diagram instead of a grid of grey cards. */
    const nodeSurface = mixColor(surface, canvas, dark ? 0.56 : 0.55);
    const softSurface = mixColor(surfaceStrong, canvas, dark ? 0.5 : 0.5);
    const rootSurface = mixColor(accent, canvas, dark ? 0.14 : 0.08);
    const rootBorder = mixColor(accent, line, dark ? 0.65 : 0.58);
    const edgeColor = mixColor(muted, canvas, dark ? 0.58 : 0.68);
    const lifelineColor = mixColor(muted, canvas, dark ? 0.42 : 0.52);
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      look: 'classic',
      htmlLabels: false,
      flowchart: {
        useMaxWidth: false,
        curve: 'basis',
        nodeSpacing: 44,
        rankSpacing: 54,
        padding: 12,
        diagramPadding: 8,
      },
      sequence: {
        useMaxWidth: false,
        width: 132,
        height: 40,
        actorMargin: 56,
        messageMargin: 38,
        diagramMarginX: 8,
        diagramMarginY: 12,
        boxMargin: 8,
        noteMargin: 10,
        bottomMarginAdj: 8,
      },
      class: { useMaxWidth: false },
      state: { useMaxWidth: false },
      er: { useMaxWidth: false },
      gantt: { useMaxWidth: false },
      journey: { useMaxWidth: false },
      timeline: { useMaxWidth: false },
      mindmap: { useMaxWidth: false },
      gitGraph: { useMaxWidth: false },
      sankey: { useMaxWidth: false },
      fontFamily: VIZ_FONT_FAMILY,
      themeVariables: {
        fontFamily: VIZ_FONT_FAMILY,
        fontSize: '14px',
        background: 'transparent',
        /* Neutral surfaces keep the diagram in the product's monochrome
           language: a quiet node fill, hairline border and ordinary ink.
           The accent stays available for real data, not for boxes. */
        primaryColor: nodeSurface,
        primaryBorderColor: line,
        primaryTextColor: foreground,
        nodeTextColor: foreground,
        titleColor: foreground,
        secondaryColor: softSurface,
        tertiaryColor: canvas,
        lineColor: edgeColor,
        arrowheadColor: edgeColor,
        edgeLabelBackground: canvas,
        clusterBkg: mixColor(surface, canvas, dark ? 0.35 : 0.25),
        clusterBorder: line,
        actorBkg: nodeSurface,
        actorBorder: line,
        actorTextColor: foreground,
        actorLineColor: lifelineColor,
        signalColor: edgeColor,
        signalTextColor: foreground,
        labelBoxBkgColor: nodeSurface,
        labelBoxBorderColor: line,
        labelTextColor: foreground,
        loopTextColor: foreground,
        noteBkgColor: softSurface,
        noteBorderColor: line,
        noteTextColor: foreground,
        activationBkgColor: softSurface,
        activationBorderColor: line,
        sequenceNumberColor: muted,
        transitionColor: edgeColor,
        transitionLabelColor: foreground,
        stateBkg: nodeSurface,
        stateBorder: line,
        compositeBackground: canvas,
        compositeTitleBackground: canvas,
        compositeBorder: line,
        innerEndBackground: nodeSurface,
        specialStateColor: edgeColor,
        altBackground: canvas,
      },
      themeCSS: `
        .node rect, .node polygon, .node circle, .node ellipse, .node path { stroke-width: 1px; }
        .node rect, .node polygon { rx: 10px; ry: 10px; }
        .node.scRoot rect, .node.scRoot polygon, .node.scRoot circle, .node.scRoot ellipse, .section-root rect, .section-root path {
          fill: ${rootSurface} !important;
          stroke: ${rootBorder} !important;
          stroke-width: 1.4px !important;
        }
        .node.scRoot .nodeLabel, .node.scRoot text { font-weight: 600; }
        .edgePath path, .flowchart-link { stroke-width: 1.25px; }
        .marker, .marker.cross, defs [id$="-barbEnd"] { fill: ${edgeColor} !important; stroke: ${edgeColor} !important; }
        .edgeLabel { font-size: 12px; }
        .edgeLabel rect { fill: ${canvas} !important; stroke: ${line} !important; stroke-width: 0.75px !important; rx: 6px; ry: 6px; }
        .edgeLabel .label text, .edgeLabel p { fill: ${muted}; color: ${muted}; }
        .nodeLabel, .label { font-size: 14px; }
        .mindmap-node rect, .mindmap-node circle, .mindmap-node path {
          fill: ${nodeSurface};
          stroke: ${line};
          stroke-width: 1px;
        }
        .mindmap-node.section-root circle, .mindmap-node.section-root rect {
          fill: ${rootSurface} !important;
          stroke: ${rootBorder} !important;
          stroke-width: 1.4px !important;
        }
        .mindmap-edges path { stroke: ${edgeColor}; stroke-width: 1.25px; }
        .actor { fill: ${nodeSurface} !important; stroke: ${line} !important; rx: 8px; ry: 8px; }
        .actor.actor-bottom { fill: transparent !important; stroke: transparent !important; }
        g:has(> .actor-bottom) text { fill: ${muted} !important; font-size: 12px !important; }
        .actor-box, .messageText, .loopText { font-size: 13px; fill: ${foreground} !important; }
        .actor-line { stroke: ${lifelineColor} !important; stroke-dasharray: 3 3; stroke-width: 1px; }
        .messageLine0, .messageLine1 { stroke: ${edgeColor} !important; stroke-width: 1.25px !important; }
        .loopLine { stroke: ${edgeColor} !important; }
        .labelBox { fill: ${nodeSurface} !important; stroke: ${line} !important; }
        .note { fill: ${softSurface} !important; stroke: ${line} !important; }
        .transition { stroke-width: 1.25px; }
        .stateLabel text, .stateLabel .box { font-size: 13px; }
        .cluster-label text { font-size: 12px; }
      `,
    });
    mermaid
      .render(renderId, code, measurementHost)
      .then(
        ({ svg: rendered }) => {
          if (!cancelled) {
            setSvg(rendered);
            setFailed(false);
          }
        },
        () => {
          if (!cancelled) setFailed(true);
        },
      )
      .finally(() => measurementHost.remove());
    return () => {
      cancelled = true;
      measurementHost.remove();
    };
  }, [code, renderId, scheme]);

  useLayoutEffect(() => {
    const diagram = host.current?.querySelector('svg');
    if (!diagram) return;
    fitDiagramBounds(diagram);
    if (fill && diagram.viewBox.baseVal.width > 0) diagram.style.removeProperty('max-width');
  }, [failed, fill, svg]);

  /* A syntax error keeps the source visible and offers the same repair
     action as the legacy error card. */
  const repair = () =>
    dispatchPrompt(
      t({
        en: `This Mermaid diagram has a syntax error. Fix it and return one complete, self-contained \`mermaid\` code block:\n\n\`\`\`mermaid\n${code.slice(0, 1500)}\n\`\`\``,
        zh: `这个 Mermaid 图表有语法错误。请修复它，并返回一个完整、自包含的 \`mermaid\` 代码块：\n\n\`\`\`mermaid\n${code.slice(0, 1500)}\n\`\`\``,
      }),
    );
  if (failed)
    return (
      <>
        <pre className={styles.mermaidFallback}>
          <code>{code}</code>
        </pre>
        <FigureFailure
          actions={
            <HeroButton variant="ghost" size="sm" onPress={repair}>
              {t({ en: 'Fix with AI', zh: '让 AI 修复' })}
            </HeroButton>
          }
        >
          {t({ en: 'Diagram syntax error', zh: '图表语法错误' })}
        </FigureFailure>
      </>
    );
  if (!svg)
    return (
      <div className={styles.mermaidHost}>
        <FigureStatus>{t({ en: 'Rendering diagram', zh: '正在渲染图表' })}</FigureStatus>
      </div>
    );
  /* Vendor SVG from the mermaid renderer; securityLevel 'strict' escapes labels. */
  return (
    <div
      className={styles.mermaidHost}
      data-mermaid
      ref={host}
      // dom-html: vendor — mermaid's renderer emits a document string, React cannot own it
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
