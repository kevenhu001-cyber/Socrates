import { createParser, Renderer } from '@openuidev/react-lang';
import { split, tokenize } from '@openuidev/lang-core';
import { openUiProgramIssues } from '@socrates/core/openUiProgram';
import { Component, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@mantine/core';
import { useLanguage } from '../../../../lib/language';
import { InteractiveDialogContext, TranscriptReadOnlyContext } from '../../sessionContext';
import { IconButton } from '../../../../ui/IconButton';
import { ExpandIcon, XmarkIcon } from '../../../../ui/icons';
import { dispatchPrompt, openSafeUrl } from '../runtime';
import { FigureStatus } from '../../viz/FigureCard';
import styles from '../../chat.module.css';
import { openUiLibrary, openUiSchema } from './library';
import { OpenUiSource } from './OpenUiSource';

const parser = createParser(openUiSchema, 'Col');

const spaciousComponents = new Set([
  'Chart',
  'Visualization',
  'Table',
  'ViewSwitcher',
  'Comparison',
  'Physics',
  'Map',
  'StreetMap',
  'Carousel',
  'StepPlayer',
]);

function needsWorkspace(root: unknown): boolean {
  const stack = [root];
  while (stack.length) {
    const value = stack.pop();
    if (!value || typeof value !== 'object') continue;
    if (
      'typeName' in value &&
      typeof value.typeName === 'string' &&
      spaciousComponents.has(value.typeName)
    )
      return true;
    // Conditional branches retain component calls as expressions until state is evaluated.
    if (
      'k' in value &&
      value.k === 'Comp' &&
      'name' in value &&
      typeof value.name === 'string' &&
      spaciousComponents.has(value.name)
    )
      return true;
    for (const child of Object.values(value))
      if (child && typeof child === 'object') stack.push(child);
  }
  return false;
}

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
    return { expandable: needsWorkspace(parsed.root ?? parsed.rootExpression) };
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
  const [workspace, setWorkspace] = useState<{ element: HTMLDialogElement; height: number } | null>(
    null,
  );
  const dialog = useRef<HTMLDialogElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const expanded = workspace !== null;
  const restoreInline = () => {
    const element = dialog.current;
    if (!element?.matches(':modal')) return;
    element.close();
    // Same element, same renderer, same control values; only the display mode changes.
    element.open = true;
    setWorkspace(null);
    toggle.current?.focus({ preventScroll: true });
  };
  const expand = () => {
    const element = dialog.current;
    if (!element) return;
    const height = element.getBoundingClientRect().height;
    element.close();
    element.showModal();
    setWorkspace({ element, height });
    toggle.current?.focus({ preventScroll: true });
  };
  const label = t({ en: 'Interactive OpenUI result', zh: 'OpenUI 交互结果' });
  const content = (
    <section className={styles.surface} data-openui aria-label={label}>
      <Renderer
        response={source}
        library={openUiLibrary}
        publishObservability={false}
        onError={(errors) => setHasErrors(errors.some((error) => error.severity !== 'warning'))}
        onAction={(event) => {
          if (event.type === 'open_url' && typeof event.params.url === 'string')
            openSafeUrl(event.params.url);
          if (event.type === 'continue_conversation' && !readOnly) {
            const prompt =
              typeof event.params.context === 'string'
                ? event.params.context
                : event.humanFriendlyMessage;
            const form =
              event.formState && Object.keys(event.formState).length
                ? `\n\n${JSON.stringify(event.formState)}`
                : '';
            if (prompt) {
              restoreInline();
              dispatchPrompt(`${prompt}${form}`);
            }
          }
        }}
      />
      {hasErrors ? <OpenUiFallback source={source} /> : <OpenUiSource source={source} />}
    </section>
  );
  if (!expandable) return content;
  const toggleLabel = expanded
    ? t({ en: 'Close expanded result', zh: '关闭展开视图' })
    : t({ en: 'Expand interactive result', zh: '展开交互结果' });
  return (
    <div style={workspace ? { minBlockSize: workspace.height } : undefined}>
      <dialog
        ref={dialog}
        open
        role={expanded ? undefined : 'group'}
        aria-label={label}
        className={styles.openUiWorkspace}
        onCancel={(event) => {
          event.preventDefault();
          restoreInline();
        }}
      >
        <header className={styles.openUiWorkspaceHeader}>
          {expanded && <strong>{t({ en: 'Interactive result', zh: '交互结果' })}</strong>}
          <IconButton
            ref={toggle}
            type="button"
            aria-label={toggleLabel}
            aria-expanded={expanded}
            onClick={expanded ? restoreInline : expand}
          >
            {expanded ? <XmarkIcon size={16} /> : <ExpandIcon size={16} />}
          </IconButton>
        </header>
        <InteractiveDialogContext.Provider value={workspace?.element ?? null}>
          {content}
        </InteractiveDialogContext.Provider>
      </dialog>
    </div>
  );
}

export default function OpenUiBlock({ source }: { source: string }) {
  const program = useMemo(() => inspectProgram(source), [source]);
  if (!program) return <OpenUiFallback source={source} />;
  return (
    <Boundary key={source} fallback={<OpenUiFallback source={source} />}>
      <Program source={source} expandable={program.expandable} />
    </Boundary>
  );
}
