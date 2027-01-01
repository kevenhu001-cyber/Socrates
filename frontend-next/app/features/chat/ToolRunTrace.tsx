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
import { useCopyFeedback } from '../../lib/clipboard';
import { IconButton } from '../../ui/IconButton';
import { CheckIcon, CopyIcon } from '../../ui/icons';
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

function ResultOutput({ label, copyLabel, text }: Readonly<{ label: string; copyLabel: string; text: string }>) {
  const { copy, status } = useCopyFeedback();
  const t = useLanguage();
  return (
    <div className={styles.executionOutput}>
      <div className={styles.executionOutputHeader}>
        <span className={styles.executionOutputLabel}>{label}</span>
        <IconButton compact className={styles.executionCopy} label={copyLabel} tooltip={copyLabel} onPress={() => void copy(text)}>
          {status === 'copied' ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
        </IconButton>
      </div>
      <pre className={styles.executionOutputText} dir="ltr" tabIndex={0}>{text}</pre>
      <span className="sr-only" role="status">
        {status === 'copied' ? t({ en: 'Copied', zh: '已复制' }) :
          status === 'failed' ? t({ en: 'Copy failed', zh: '复制失败' }) : ''}
      </span>
    </div>
  );
}

export function ExecutionPanel({ execution }: Readonly<{ execution: CodeExecution }>) {
  const t = useLanguage();
  const { language, code } = execution;
  const output = executionOutput(execution);
  const stdout = output.filter((item) => item.kind === 'stdout').map((item) => item.text).join('');
  const stderr = output.filter((item) => item.kind === 'stderr').map((item) => item.text).join('');
  const settled = output.filter((item) => item.kind === 'result' || item.kind === 'error');
  return (
    <div className={styles.executionStack} data-execution-panel>
      {output.length > 0 && (
        <div className={styles.executionOutputs}>
          {stdout && <ResultOutput label={t({ en: 'Output', zh: '输出' })} copyLabel={t({ en: 'Copy output', zh: '复制输出' })} text={stdout} />}
          {stderr && (
            <div className={styles.executionOutput}>
              <span className={styles.executionOutputLabel}>{t({ en: 'Diagnostics', zh: '诊断信息' })}</span>
              <pre className={styles.executionOutputText} dir="ltr" tabIndex={0}>{stderr}</pre>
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
              <ResultOutput
                key={`result:${index}`}
                label={t({ en: 'Result', zh: '结果' })}
                copyLabel={t({ en: 'Copy result', zh: '复制结果' })}
                text={item.text}
              />
            ),
          )}
        </div>
      )}
      {code && (
        <div className={styles.executionCode}>
          <Suspense fallback={<pre data-typesetting className={styles.consoleText}>{code}</pre>}>
            <CodeBlock language={language} code={code} showRun={false} />
          </Suspense>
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
  'data-tool-issues'?: boolean;
  'data-turn-summary'?: boolean;
  'data-turn-work'?: boolean;
}>) {
  const [manual, setManual] = useState<boolean>();
  const open = manual ?? defaultOpen;
  // An automatically opened live summary must keep its measured body through
  // the transition back to the collapsed state, just like a manual disclosure.
  const [visited, setVisited] = useState(open);
  if (open && !visited) setVisited(true);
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
        {(open || visited) && children}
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
  hasIssues = false,
  defaultOpen,
  children,
}: Readonly<{
  title: string;
  detail: string;
  icon?: ReactNode;
  liveId?: string;
  thought: boolean;
  hasIssues?: boolean;
  defaultOpen?: boolean;
  children?: ReactNode;
}>) {
  const line = (
    <TraceLine className={styles.runHeader} role={liveId ? 'status' : undefined}>
      {icon}
      <TraceTitle className={styles.runTitle} data-activity-id={liveId}>
        <bdi>{title}</bdi>
      </TraceTitle>
      {detail && <TraceDescription className={styles.runDetail}>{detail}</TraceDescription>}
    </TraceLine>
  );
  const attributes = {
    'data-turn-work': true,
    'data-tool-issues': hasIssues || undefined,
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
