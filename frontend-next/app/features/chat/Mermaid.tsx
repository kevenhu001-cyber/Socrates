import { Button, Group, Text, useComputedColorScheme } from '@mantine/core';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';
import { useLanguage } from '../../lib/language';
import { VIZ_FONT_FAMILY } from './viz/options';
import { FigureStatus } from './viz/FigureCard';
import { dispatchPrompt } from './surface/runtime';
import styles from './chat.module.css';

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
export default function MermaidDiagram({ code, fill = false }: { code: string; fill?: boolean }) {
  const t = useLanguage();
  const scheme = useComputedColorScheme('light');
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
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: scheme === 'dark' ? 'dark' : 'neutral',
      htmlLabels: false,
      fontFamily: VIZ_FONT_FAMILY,
      themeVariables: { fontFamily: VIZ_FONT_FAMILY },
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
        <Group gap={6}>
          <Text size="xs" c="dimmed">
            {t({ en: 'Diagram syntax error', zh: '图表语法错误' })}
          </Text>
          <Button size="compact-xs" variant="subtle" onClick={repair}>
            {t({ en: 'Fix with AI', zh: '让 AI 修复' })}
          </Button>
        </Group>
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
