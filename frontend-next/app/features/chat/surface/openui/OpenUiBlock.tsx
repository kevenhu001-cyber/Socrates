import { createParser, Renderer } from '@openuidev/react-lang';
import { split, tokenize } from '@openuidev/lang-core';
import { openUiProgramIssues } from '@socrates/core/openUiProgram';
import { Component, useContext, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Button } from '@mantine/core';
import { useLanguage } from '../../../../lib/language';
import { TranscriptReadOnlyContext } from '../../sessionContext';
import { dispatchPrompt, openSafeUrl } from '../runtime';
import { FigureStatus } from '../../viz/FigureCard';
import { openUiLibrary, openUiSchema } from './library';
import { OpenUiSource } from './OpenUiSource';
import { compactState, promptState } from './promptState';
import { publishWidgetContext, unpublishWidgetContext } from '../widgetContext';
import { ExpandableSurface } from '../ExpandableSurface';

const parser = createParser(openUiSchema, 'Col');

function inspectProgram(source: string) {
  if (!source.trim() || source.length > 50_000 || source.includes(']]>')) return null;
  try {
    const parsed = parser.parse(source);
    if (
      openUiProgramIssues(
        parsed,
        split(tokenize(source)).map(({ id }) => id),
      ).length
    )
      return null;
    return true;
  } catch {
    return null;
  }
}

function OpenUiFallback({ source }: { source: string }) {
  const t = useLanguage();
  const readOnly = useContext(TranscriptReadOnlyContext);
  return (
    <>
      <FigureStatus pending={false}>
        {t({ en: 'This OpenUI result could not be rendered.', zh: '无法渲染此 OpenUI 结果。' })}
      </FigureStatus>
      {!readOnly && (
        <Button
          size="compact-sm"
          variant="subtle"
          onClick={() =>
            dispatchPrompt(
              t({
                en: 'Repair the latest interactive result in this conversation and show the corrected component.',
                zh: '修复当前对话中最近无法显示的交互结果，并展示修正后的组件。',
              }),
            )
          }
        >
          {t({ en: 'Fix with AI', zh: '让 AI 修复' })}
        </Button>
      )}
      <OpenUiSource source={source} />
    </>
  );
}

class Boundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function Program({ source, expandable }: { source: string; expandable: boolean }) {
  const readOnly = useContext(TranscriptReadOnlyContext);
  const t = useLanguage();
  const [hasErrors, setHasErrors] = useState(false);
  const widgetId = useId();
  const label = t({ en: 'Interactive OpenUI result', zh: 'OpenUI 交互结果' });
  useEffect(() => () => unpublishWidgetContext(widgetId), [widgetId]);
  return (
    <ExpandableSurface label={label} expandable={expandable} data-openui>
      <Renderer
        response={source}
        library={openUiLibrary}
        publishObservability={false}
        onStateUpdate={(state) => publishWidgetContext(widgetId, label, compactState(state))}
        onError={(errors) => setHasErrors(errors.some((error) => error.severity !== 'warning'))}
        onAction={(event) => {
          if (event.type === 'open_url' && typeof event.params.url === 'string')
            openSafeUrl(event.params.url);
          if (event.type === 'continue_conversation' && !readOnly) {
            const prompt =
              typeof event.params.context === 'string'
                ? event.params.context
                : event.humanFriendlyMessage;
            if (prompt) {
              dispatchPrompt(`${prompt}${promptState(event.formState, t)}`);
            }
          }
        }}
      />
      {hasErrors ? <OpenUiFallback source={source} /> : <OpenUiSource source={source} />}
    </ExpandableSurface>
  );
}

export default function OpenUiBlock({
  source,
  expandable = true,
}: {
  source: string;
  expandable?: boolean;
}) {
  const program = useMemo(() => inspectProgram(source), [source]);
  if (!program) return <OpenUiFallback source={source} />;
  return (
    <Boundary key={source} fallback={<OpenUiFallback source={source} />}>
      <Program source={source} expandable={expandable} />
    </Boundary>
  );
}
