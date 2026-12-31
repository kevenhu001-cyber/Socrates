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
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      htmlLabels: false,
      flowchart: { useMaxWidth: false, curve: 'basis', nodeSpacing: 36, rankSpacing: 48, padding: 12 },
      sequence: { useMaxWidth: false },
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
        background: 'transparent',
        /* Neutral surfaces keep the diagram in the product's monochrome
           language: a quiet node fill, hairline border and ordinary ink.
           The accent stays available for real data, not for boxes. */
        primaryColor: surface,
        primaryBorderColor: line,
        primaryTextColor: foreground,
        nodeTextColor: foreground,
        titleColor: foreground,
        secondaryColor: surfaceStrong,
        tertiaryColor: canvas,
        lineColor: mixColor(muted, canvas, dark ? 0.52 : 0.62),
        edgeLabelBackground: canvas,
        clusterBkg: mixColor(surface, canvas, dark ? 0.35 : 0.25),
        clusterBorder: line,
      },
      themeCSS: `
        .node rect, .node polygon, .node circle, .node ellipse { stroke-width: 1.3px; }
        .edgePath path, .flowchart-link { stroke-width: 1.4px; }
        .edgeLabel { font-size: 12px; }
        .nodeLabel, .label { font-size: 13px; }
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
