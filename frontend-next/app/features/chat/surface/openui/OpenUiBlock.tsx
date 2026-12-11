import { createParser, Renderer } from '@openuidev/react-lang';
import { split, tokenize } from '@openuidev/lang-core';
import { openUiProgramIssues } from '@socrates/core/openUiProgram';
import { Component, useContext, useMemo, useState, type ReactNode } from 'react';
import { Button } from '@mantine/core';
import { useLanguage } from '../../../../lib/language';
import { TranscriptReadOnlyContext } from '../../sessionContext';
import { dispatchPrompt, openSafeUrl } from '../runtime';
import { FigureStatus } from '../../viz/FigureCard';
import styles from '../../chat.module.css';
import { openUiLibrary, openUiSchema } from './library';

const parser = createParser(openUiSchema, 'Col');

function canRender(source: string) {
  if (!source.trim() || source.length > 50_000 || source.includes(']]>')) return false;
  try {
    const parsed = parser.parse(source);
    return openUiProgramIssues(parsed, split(tokenize(source)).map(({ id }) => id)).length === 0;
  } catch { return false; }
}

function Source({ source }: { source: string }) {
  const t = useLanguage();
  return <details className={styles.surfaceAccordionItem}><summary>{t({ en: 'OpenUI source', zh: 'OpenUI 源码' })}</summary>
    <div className={styles.surfaceAccordionBody}><pre className={styles.vizFallback}><code>{source}</code></pre></div></details>;
}

function OpenUiFallback({ source }: { source: string }) {
  const t = useLanguage();
  const readOnly = useContext(TranscriptReadOnlyContext);
  return <>
    <FigureStatus pending={false}>{t({ en: 'This OpenUI result could not be rendered.', zh: '无法渲染此 OpenUI 结果。' })}</FigureStatus>
    {!readOnly && <Button size="compact-sm" variant="subtle" onClick={() => dispatchPrompt(
      t({ en: 'Repair the latest interactive result in this conversation and show the corrected component.',
        zh: '修复当前对话中最近无法显示的交互结果，并展示修正后的组件。' }),
    )}>{t({ en: 'Fix with AI', zh: '让 AI 修复' })}</Button>}
    <Source source={source} />
  </>;
}

class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function Program({ source }: { source: string }) {
  const readOnly = useContext(TranscriptReadOnlyContext);
  const t = useLanguage();
  const [hasErrors, setHasErrors] = useState(false);
  return <section className={styles.surface} data-openui aria-label={t({ en: 'Interactive OpenUI result', zh: 'OpenUI 交互结果' })}>
    <Renderer response={source} library={openUiLibrary} publishObservability={false}
      onError={(errors) => setHasErrors(errors.some((error) => error.severity !== 'warning'))}
      onAction={(event) => {
        if (event.type === 'open_url' && typeof event.params.url === 'string') openSafeUrl(event.params.url);
        if (event.type === 'continue_conversation' && !readOnly) {
          const prompt = typeof event.params.context === 'string' ? event.params.context : event.humanFriendlyMessage;
          const form = event.formState && Object.keys(event.formState).length ? `\n\n${JSON.stringify(event.formState)}` : '';
          if (prompt) dispatchPrompt(`${prompt}${form}`);
        }
      }} />
    {hasErrors ? <OpenUiFallback source={source} /> : <Source source={source} />}
  </section>;
}

export default function OpenUiBlock({ source }: { source: string }) {
  const valid = useMemo(() => canRender(source), [source]);
  if (!valid) return <OpenUiFallback source={source} />;
  return <Boundary key={source} fallback={<OpenUiFallback source={source} />}><Program source={source} /></Boundary>;
}
