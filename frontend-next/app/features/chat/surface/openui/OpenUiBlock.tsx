import { createParser, Renderer } from '@openuidev/react-lang';
import { split, tokenize, type OpenUIError } from '@openuidev/lang-core';
import { openUiProgramIssues } from '@socrates/core/openUiProgram';
import {
  Component,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button as Action } from '@openai/apps-sdk-ui/components/Button';
import { useLanguage } from '../../../../lib/language';
import { TranscriptReadOnlyContext } from '../../sessionContext';
import { dispatchPrompt, openSafeUrl } from '../runtime';
import { openUiLibrary, openUiSchema } from './library';
import { OpenUiSource } from './OpenUiSource';
import { compactState, promptState } from './promptState';
import { publishWidgetContext, unpublishWidgetContext } from '../widgetContext';
import { ExpandableSurface } from '../ExpandableSurface';

const parser = createParser(openUiSchema, 'Col');

type ProgramInspection = { ok: true } | { ok: false; issues: string[] };

function cleanIssue(value: unknown, length = 220) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

function textPart(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function structuredIssue(issue: string) {
  try {
    const value = JSON.parse(issue) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Diagnostics stay structured enough for repair, while the visible alert only
 * shows the concise human-readable failure rather than raw validator JSON. */
function issueDiagnostic(issue: string) {
  const structured = structuredIssue(issue);
  if (!structured) return cleanIssue(issue);
  const location = [
    textPart(structured.statementId),
    textPart(structured.component),
    textPart(structured.path),
  ]
    .filter(Boolean)
    .join(' ');
  const message = [textPart(structured.code), textPart(structured.message)].filter(Boolean).join(': ');
  return cleanIssue([location, message, textPart(structured.hint)].filter(Boolean).join(' — '), 260);
}

function issueMessage(issue: string) {
  const structured = structuredIssue(issue);
  return cleanIssue(textPart(structured?.message) || issue, 180);
}

function inspectProgram(source: string): ProgramInspection {
  const invalid = (issue: string): ProgramInspection => ({ ok: false, issues: [issue] });
  if (!source.trim()) return invalid('OpenUI source is empty');
  if (source.length > 50_000) return invalid('OpenUI source exceeds 50000 characters');
  if (source.includes(']]>')) return invalid('OpenUI source contains an unsupported CDATA terminator');
  try {
    const parsed = parser.parse(source);
    const issues = openUiProgramIssues(
      parsed,
      split(tokenize(source)).map(({ id }) => id),
    );
    if (issues.length) return { ok: false, issues };
    return { ok: true };
  } catch (error) {
    return invalid(cleanIssue(error instanceof Error ? error.message : error));
  }
}

function errorDetails(errors: readonly OpenUIError[]) {
  return errors
    .map((error) => {
      const location = [error.statementId, error.component, error.path].filter(Boolean).join(' ');
      const message = [error.code, error.message].filter(Boolean).join(': ');
      return cleanIssue([location, message, error.hint].filter(Boolean).join(' — '));
    })
    .filter(Boolean)
    .slice(0, 3);
}

function OpenUiFallback({
  source,
  issues = [],
  getState,
  kind = 'program',
  publishFailure = true,
  onRetry,
}: Readonly<{
  source: string;
  issues?: readonly string[];
  getState?: () => unknown;
  kind?: 'program' | 'render';
  publishFailure?: boolean;
  onRetry?: () => void;
}>) {
  const t = useLanguage();
  const readOnly = useContext(TranscriptReadOnlyContext);
  const diagnostics = issues.map(issueDiagnostic).filter(Boolean).slice(0, 3);
  const displayDetail = issues.length ? issueMessage(issues[0]) : '';
  const description =
    displayDetail ||
    (kind === 'render'
      ? t({ en: 'The component stopped while rendering.', zh: '组件在渲染时中断。' })
      : t({
          en: 'The program is invalid or uses unsupported OpenUI syntax.',
          zh: '程序包含无效或不支持的 OpenUI 语法。',
        }));
  const fallbackWidgetId = useId();
  const label = t({ en: 'Interactive OpenUI result', zh: 'OpenUI 交互结果' });
  useEffect(() => {
    if (!publishFailure) return undefined;
    publishWidgetContext(
      fallbackWidgetId,
      label,
      `rendering failed: ${cleanIssue(displayDetail || description, 160)}`,
    );
    return () => unpublishWidgetContext(fallbackWidgetId);
  }, [fallbackWidgetId, label, displayDetail, description, publishFailure]);
  const repair = () => {
    const reason = cleanIssue(displayDetail || description, 180);
    const diagnosticText = diagnostics.length
      ? `\n\n${t({ en: 'Renderer diagnostics:', zh: '渲染器诊断：' })}\n${diagnostics.map((item) => `- ${item}`).join('\n')}`
      : '';
    const currentState = getState?.();
    dispatchPrompt(
      t({
        en: `Repair the interactive OpenUI result in this conversation. The renderer failed${reason ? `: ${reason}` : ''}. Use the failed OpenUI source below as the baseline, regenerate a complete declarative render_intelligent_ui document containing a corrected openui node, preserve the intended data, controls, state bindings and layout, and keep the essential explanation in prose.\n\nFailed OpenUI source:\n${source}${diagnosticText}${promptState(currentState, t)}`,
        zh: `修复当前对话中的交互 OpenUI 结果。渲染器执行失败${reason ? `：${reason}` : ''}。以下失败的 OpenUI 源码是修复基线；请重新生成完整、声明式的 render_intelligent_ui 文档，其中包含修正后的 openui 节点，保留原有数据、控件、状态绑定和布局，并在正文中保留关键解释。\n\n失败的 OpenUI 源码：\n${source}${diagnosticText}${promptState(currentState, t)}`,
      }),
    );
  };
  return (
    <>
      <Alert
        color="danger"
        variant="soft"
        title={t({ en: 'This OpenUI result could not be rendered.', zh: '无法渲染此 OpenUI 结果。' })}
        description={description}
        actions={
          <>
            {onRetry && (
              <Action type="button" color="secondary" variant="soft" size="sm" onClick={onRetry}>
                {t({ en: 'Retry', zh: '重试' })}
              </Action>
            )}
            {!readOnly && (
              <Action type="button" color="secondary" variant="ghost" size="sm" onClick={repair}>
                {t({ en: 'Fix with AI', zh: '让 AI 修复' })}
              </Action>
            )}
          </>
        }
      />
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
  const [errors, setErrors] = useState<OpenUIError[]>([]);
  const [rendererRun, setRendererRun] = useState(0);
  const runRef = useRef(0);
  const latestState = useRef<Record<string, unknown>>({});
  const failureRef = useRef('');
  const widgetId = useId();
  const label = t({ en: 'Interactive OpenUI result', zh: 'OpenUI 交互结果' });
  const publishCurrent = () => {
    publishWidgetContext(
      widgetId,
      label,
      [failureRef.current, compactState(latestState.current)].filter(Boolean).join('; '),
    );
  };
  useEffect(() => () => unpublishWidgetContext(widgetId), [widgetId]);
  const retryRenderer = () => {
    runRef.current += 1;
    failureRef.current = '';
    setRendererRun(runRef.current);
    setErrors([]);
    publishCurrent();
  };
  return (
    <ExpandableSurface label={label} expandable={expandable} data-openui>
      <Renderer
        key={rendererRun}
        response={source}
        library={openUiLibrary}
        initialState={Object.keys(latestState.current).length ? latestState.current : undefined}
        publishObservability={false}
        onStateUpdate={(state) => {
          latestState.current = state;
          publishCurrent();
        }}
        onError={(next) => {
          if (rendererRun !== runRef.current) return;
          const severe = next.filter((error) => error.severity !== 'warning');
          const first = severe[0];
          failureRef.current = first
            ? `rendering failed: ${cleanIssue([first.code, first.message].filter(Boolean).join(': '), 140)}`
            : '';
          setErrors(severe);
          publishCurrent();
        }}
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
      {errors.length ? (
        <OpenUiFallback
          source={source}
          issues={errorDetails(errors)}
          getState={() => latestState.current}
          kind="render"
          publishFailure={false}
          onRetry={retryRenderer}
        />
      ) : (
        <OpenUiSource source={source} />
      )}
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
  const [retryNonce, setRetryNonce] = useState(0);
  const program = useMemo(() => inspectProgram(source), [source]);
  if (!program.ok) return <OpenUiFallback source={source} issues={program.issues} />;
  const retryBoundary = () => setRetryNonce((current) => current + 1);
  return (
    <Boundary
      key={`${retryNonce}:${source}`}
      fallback={<OpenUiFallback source={source} kind="render" onRetry={retryBoundary} />}
    >
      <Program source={source} expandable={expandable} />
    </Boundary>
  );
}
