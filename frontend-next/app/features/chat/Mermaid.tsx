import { useComputedColorScheme } from '@mantine/core';
import { useEffect, useId, useState } from 'react';
import mermaid from 'mermaid';
import { useLanguage } from '../../lib/language';
import styles from './chat.module.css';

/** Renders a ```mermaid fence. Loaded through a lazy chunk, so the mermaid
 * bundle is only fetched when a conversation actually contains a diagram. */
export default function MermaidDiagram({ code }: { code: string }) {
  const t = useLanguage();
  const scheme = useComputedColorScheme('light', { getInitialValueInEffect: true });
  const [svg, setSvg] = useState('');
  const [failed, setFailed] = useState(false);
  const rawId = useId();
  const renderId = `mermaid-${rawId.replace(/[^a-zA-Z0-9-]/g, '')}`;

  useEffect(() => {
    let cancelled = false;
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: scheme === 'dark' ? 'dark' : 'default' });
    mermaid.render(renderId, code).then(
      ({ svg: rendered }) => { if (!cancelled) { setSvg(rendered); setFailed(false); } },
      () => { if (!cancelled) setFailed(true); },
    );
    return () => { cancelled = true; };
  }, [code, renderId, scheme]);

  if (failed) return <pre className={styles.mermaidFallback}><code>{code}</code></pre>;
  if (!svg) return <div className={`${styles.mermaidHost} ${styles.mermaidPending}`} role="status" aria-label={t({ en: 'Rendering diagram', zh: '正在渲染图表' })} />;
  /* Vendor SVG from the mermaid renderer; securityLevel 'strict' escapes labels. */
  return <div className={styles.mermaidHost} data-mermaid
    // dom-html: vendor — mermaid's renderer emits a document string, React cannot own it
    dangerouslySetInnerHTML={{ __html: svg }} />;
}
