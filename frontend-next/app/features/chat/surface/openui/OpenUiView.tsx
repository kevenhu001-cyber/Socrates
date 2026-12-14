import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { useLanguage } from '../../../../lib/language';
import styles from '../../chat.module.css';

type OpenUiModule = typeof import('./OpenUiBlock');
let moduleRequest: Promise<OpenUiModule> | undefined;
const load = () => moduleRequest ??= import('./OpenUiBlock');
const Renderer = lazy(load);

export function OpenUiSource({ source }: { source: string }) {
  const t = useLanguage();
  return <details className={styles.surfaceAccordionItem}>
    <summary>{t({ en: 'OpenUI source', zh: 'OpenUI 源码' })}</summary>
    <div className={styles.surfaceAccordionBody}><pre className={styles.vizFallback}><code>{source}</code></pre></div>
  </details>;
}

class LoadBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

/** Wait locally without marking the entire transcript as typesetting. The
 *  bundle can download alongside streaming text; incomplete code never runs. */
export default function OpenUiView({ source, streaming = false }: { source: string; streaming?: boolean }) {
  const t = useLanguage();
  useEffect(() => {
    if (streaming) void load().catch(() => { /* The boundary handles the rejection once settled. */ });
  }, [streaming]);
  const pending = <output className={styles.inlineSurfacePending}>
    {t({ en: 'Preparing interactive result…', zh: '正在准备交互结果…' })}
  </output>;
  if (streaming) return pending;
  const fallback = <>
    <p role="status" className={styles.inlineSurfacePending}>
      {t({ en: 'The interactive viewer could not load. You can still view the source.',
        zh: '交互结果加载失败，仍可查看源码。' })}
    </p>
    <OpenUiSource source={source} />
  </>;
  return <LoadBoundary key={source} fallback={fallback}>
    <Suspense fallback={pending}><Renderer source={source} /></Suspense>
  </LoadBoundary>;
}
