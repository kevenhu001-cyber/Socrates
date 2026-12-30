import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  Trace,
  TraceDescription,
  TraceLine,
  TraceTitle,
} from '../../ui/ai/Trace';
import { lazy, memo, Suspense, useState, type ReactNode } from 'react';
import { useLanguage } from '../../lib/language';
import styles from './turnActivity.module.css';

const CodeBlock = memo(lazy(() => import('../../ui/ai/CodeBlock')));

export interface CodeExecutionOutput {
  kind: 'stdout' | 'stderr' | 'result' | 'error';
  text: string;
}

export interface CodeExecution {
  language: string;
  code: string;
  text: string;
  error?: string;
  output?: CodeExecutionOutput[];
}

function executionOutput(execution: CodeExecution): CodeExecutionOutput[] {
  if (execution.output?.length) return execution.output;
  const items: CodeExecutionOutput[] = [];
  if (execution.text) items.push({ kind: 'stdout', text: execution.text });
  if (execution.error) items.push({ kind: 'error', text: execution.error });
  return items;
}

export function ExecutionPanel({ execution }: Readonly<{ execution: CodeExecution }>) {
  const t = useLanguage();
  const { language, code } = execution;
  const output = executionOutput(execution);
  const streams = output.filter((item) => item.kind === 'stdout' || item.kind === 'stderr');
  const settled = output.filter((item) => item.kind === 'result' || item.kind === 'error');
  return (
    <div className={styles.executionStack} data-execution-panel>
      {code && (
        <div className={styles.executionCode}>
          <Suspense
            fallback={
              <pre data-typesetting className={styles.consoleText}>
                {code}
              </pre>
            }
          >
            <CodeBlock language={language} code={code} showRun={false} />
          </Suspense>
        </div>
      )}
      {output.length > 0 && (
        <div className={styles.executionOutputs}>
          {streams.length > 0 && (
            <div className={styles.executionOutput}>
              <span className={styles.executionOutputLabel}>{t({ en: 'Output', zh: '输出' })}</span>
              <pre className={styles.executionOutputText} dir="ltr" tabIndex={0}>
                {streams.map((item, index) => (
                  <span
                    className={item.kind === 'stderr' ? styles.executionOutputError : undefined}
                    key={`${item.kind}:${index}`}
                  >
                    {item.text}
                  </span>
                ))}
              </pre>
            </div>
          )}
          {settled.map((item, index) =>
            item.kind === 'error' ? (
              <div className={styles.executionTraceback} key={`error:${index}`}>
                <span className={styles.executionOutputLabel} data-tone="error">
                  {t({ en: 'Error', zh: '错误' })}
                </span>
                <pre className={styles.executionTracebackText} dir="ltr" tabIndex={0}>
                  {item.text}
                </pre>
              </div>
            ) : (
              <div className={styles.executionOutput} key={`result:${index}`}>
                <span className={styles.executionOutputLabel}>
                  {t({ en: 'Result', zh: '结果' })}
                </span>
                <pre className={styles.executionOutputText} dir="ltr" tabIndex={0}>
                  {item.text}
                </pre>
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/** Mount heavy details on first inspection. Keeping the same disclosure
 * across progress updates preserves focus, wrap settings and scroll position. */
export function WorkDisclosure({
  nested = false,
  defaultOpen = false,
  label,
  heading,
  children,
  ...attributes
}: Readonly<{
  nested?: boolean;
  defaultOpen?: boolean;
  label?: string;
  heading: ReactNode;
  children: ReactNode;
  'data-tool-run-trace'?: boolean;
  'data-turn-summary'?: boolean;
  'data-turn-work'?: boolean;
}>) {
  const [manual, setManual] = useState<boolean>();
  const open = manual ?? defaultOpen;
  return (
    <TraceCollapsible
      {...attributes}
      className={nested ? styles.stepDisclosure : styles.runTrace}
      open={open}
      onOpenChange={setManual}
    >
      <TraceCollapsibleTrigger
        aria-label={label}
        className={nested ? styles.stepTrigger : styles.runTrigger}
        data-turn-disclosure-button={!nested || undefined}
      >
        {heading}
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent className={nested ? styles.executionDetail : styles.stepList}>
        {(open || manual !== undefined) && children}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

export function ToolRunTrace({
  title,
  detail,
  icon,
  liveId,
  thought,
  defaultOpen,
  children,
}: Readonly<{
  title: string;
  detail: string;
  icon?: ReactNode;
  liveId?: string;
  thought: boolean;
  defaultOpen?: boolean;
  children?: ReactNode;
}>) {
  const line = (
    <TraceLine className={styles.runHeader}>
      {icon}
      <TraceTitle
        className={styles.runTitle}
        role={liveId ? 'status' : undefined}
        data-activity-id={liveId}
      >
        <bdi className={liveId ? styles.runTitleText : undefined} title={title}>
          {title}
        </bdi>
      </TraceTitle>
      {detail && <TraceDescription className={styles.runDetail}>{detail}</TraceDescription>}
    </TraceLine>
  );
  const attributes = {
    'data-turn-work': true,
    'data-turn-summary': thought || undefined,
    'data-tool-run-trace': (!thought && !liveId) || undefined,
  };
  if (!children) {
    return (
      <Trace className={styles.runTrace} {...attributes}>
        {line}
      </Trace>
    );
  }
  return (
    <WorkDisclosure
      {...attributes}
      label={liveId ? [title, detail].filter(Boolean).join(' ') : undefined}
      heading={line}
      defaultOpen={defaultOpen}
    >
      {children}
    </WorkDisclosure>
  );
}
