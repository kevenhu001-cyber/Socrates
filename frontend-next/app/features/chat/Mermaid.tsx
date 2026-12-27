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

function hslFor([red, green, blue]: [number, number, number]) {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const maximum = Math.max(r, g, b);
  const minimum = Math.min(r, g, b);
  const lightness = (maximum + minimum) / 2;
  if (maximum === minimum) return [0, 0, lightness] as [number, number, number];
  const delta = maximum - minimum;
  const saturation =
    lightness > 0.5 ? delta / (2 - maximum - minimum) : delta / (maximum + minimum);
  let hue: number;
  if (maximum === r) {
    hue = ((g - b) / delta + (g < b ? 6 : 0)) * 60;
  } else if (maximum === g) {
    hue = ((b - r) / delta + 2) * 60;
  } else {
    hue = ((r - g) / delta + 4) * 60;
  }
  return [hue, saturation, lightness] as [number, number, number];
}

function hslColor(hue: number, saturation: number, lightness: number) {
  if (!saturation) {
    const gray = Math.round(lightness * 255);
    return `rgb(${gray}, ${gray}, ${gray})`;
  }
  const q =
    lightness < 0.5
      ? lightness * (1 + saturation)
      : lightness + saturation - lightness * saturation;
  const p = 2 * lightness - q;
  const channel = (offset: number) => {
    let value = hue / 360 + offset;
    if (value < 0) value += 1;
    if (value > 1) value -= 1;
    if (value < 1 / 6) return p + (q - p) * 6 * value;
    if (value < 1 / 2) return q;
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
    return p;
  };
  const channels = [channel(1 / 3), channel(0), channel(-1 / 3)].map((value) =>
    Math.round(value * 255),
  );
  return `rgb(${channels[0]}, ${channels[1]}, ${channels[2]})`;
}

function tonalColor(color: string, saturation: number, lightness: number) {
  const channels = colorChannels(color);
  if (!channels) return color;
  const [hue] = hslFor(channels);
  return hslColor(hue, saturation, lightness);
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
    const muted = readThemeColor('--muted', dark ? '#b3b3b3' : '#5c5c5c');
    const line = readThemeColor('--border', dark ? 'rgb(255 255 255 / 16%)' : 'rgb(0 0 0 / 12%)');
    const primary = readThemeColor('--sc-chart-primary', '#3e66bf');
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      htmlLabels: false,
      flowchart: { useMaxWidth: false },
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
        primaryColor: tonalColor(primary, dark ? 0.72 : 0.64, dark ? 0.18 : 0.94),
        primaryBorderColor: tonalColor(primary, dark ? 0.72 : 0.64, dark ? 0.18 : 0.94),
        primaryTextColor: tonalColor(primary, 0.72, dark ? 0.82 : 0.38),
        secondaryColor: tonalColor(primary, dark ? 0.58 : 0.52, dark ? 0.25 : 0.9),
        tertiaryColor: tonalColor(primary, dark ? 0.48 : 0.42, dark ? 0.32 : 0.86),
        lineColor: mixColor(muted, canvas, dark ? 0.52 : 0.62),
        clusterBkg: mixColor(primary, canvas, dark ? 0.08 : 0.04),
        clusterBorder: line,
        edgeLabelBackground: canvas,
      },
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
