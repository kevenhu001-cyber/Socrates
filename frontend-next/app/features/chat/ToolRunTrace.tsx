import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  Trace,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '../../ui/ai/Trace';
import { lazy, memo, Suspense, useState, type ReactNode } from 'react';
import { PhotosIcon, StackIcon, type UiIcon } from '../../ui/icons';
import { useLanguage } from '../../lib/language';
import { useViewedImage } from './ExecutionArtifacts';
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

export interface ToolRunStepView {
  id: string;
  Icon: UiIcon;
  title: string;
  target: string;
  meta: string;
  execution?: CodeExecution;
}

export interface ToolRunView {
  title: string;
  detail: string;
  steps: ToolRunStepView[];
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
          <Suspense fallback={<pre data-typesetting className={styles.consoleText}>{code}</pre>}>
            <CodeBlock language={language} code={code} showRun={false} showWrap={false} />
          </Suspense>
        </div>
      )}
      {output.length > 0 && (
        <div className={styles.executionOutputs}>
          {streams.length > 0 && (
            <div className={styles.executionOutput}>
              <span className={styles.executionOutputLabel}>STDOUT/STDERR</span>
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

// Only load the highlighter when the reader inspects this execution. Keep
// it mounted afterwards so horizontal scroll and word wrap survive closing.
function ExecutionDisclosure({
  execution,
  nested = false,
  children,
}: Readonly<{ execution: CodeExecution; nested?: boolean; children: ReactNode }>) {
  const [visited, setVisited] = useState(false);
  return (
    <TraceCollapsible
      className={nested ? styles.stepDisclosure : styles.runTrace}
      data-tool-run-trace={nested ? undefined : true}
      onOpenChange={(open) => {
        if (open) setVisited(true);
      }}
    >
      <TraceCollapsibleTrigger className={nested ? styles.stepTrigger : styles.runTrigger}>
        {children}
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent className={styles.executionDetail}>
        {visited && <ExecutionPanel execution={execution} />}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function RunStep({ step }: Readonly<{ step: ToolRunStepView }>) {
  const StepIcon = step.Icon;
  const title = (
    <span className={styles.runStepTitle}>
      <bdi>{step.title}</bdi>
      {step.meta && <span className={styles.runStepMeta}>{step.meta}</span>}
    </span>
  );
  return (
    <li className={styles.runStep}>
      <span className={styles.runStepIcon} aria-hidden>
        <StepIcon size={16} />
      </span>
      {step.execution ? (
        <ExecutionDisclosure execution={step.execution} nested>
          {title}
        </ExecutionDisclosure>
      ) : (
        <span className={styles.runStepText}>
          {title}
          {step.target && (
            <span className={styles.runStepTarget} dir="auto">
              {step.target}
            </span>
          )}
        </span>
      )}
    </li>
  );
}

/** One summary for adjacent calls. Inspecting the steps keeps code folded
 * until the reader chooses the corresponding execution. */
export function ToolRunTrace({ run, fileId }: Readonly<{ run: ToolRunView; fileId?: unknown }>) {
  const t = useLanguage();
  const viewed = useViewedImage(fileId);
  const [broken, setBroken] = useState(false);
  const lead = run.steps[0];
  if (!lead) return null;
  const mixed = run.steps.some((step) => step.Icon !== lead.Icon);
  const LeadIcon = viewed ? PhotosIcon : mixed ? StackIcon : lead.Icon;
  const title = viewed ? t({ en: 'Viewed 1 image', zh: '已查看 1 张图像' }) : run.title;
  const line = (
    <TraceLine className={styles.runHeader}>
      <TraceIcon className={styles.runIcon}>
        <LeadIcon size={18} />
      </TraceIcon>
      <TraceTitle className={styles.runTitle}>
        <bdi title={title}>{title}</bdi>
      </TraceTitle>
      {run.detail && <TraceDescription className={styles.runDetail}>{run.detail}</TraceDescription>}
    </TraceLine>
  );
  if (run.steps.length === 1 && lead.execution) {
    return <ExecutionDisclosure execution={lead.execution}>{line}</ExecutionDisclosure>;
  }
  if (!viewed && run.steps.length === 1 && !lead.target) {
    return (
      <Trace className={styles.runTrace} data-tool-run-trace>
        {line}
      </Trace>
    );
  }
  if (viewed) {
    const { image, open } = viewed;
    return (
      <TraceCollapsible defaultOpen className={styles.runTrace} data-tool-run-trace>
        <TraceCollapsibleTrigger className={styles.runTrigger}>{line}</TraceCollapsibleTrigger>
        <TraceCollapsibleContent className={styles.imageDetail}>
          <button
            type="button"
            className={styles.thumbnail}
            aria-label={t({ en: 'Preview ' + image.name, zh: '预览 ' + image.name })}
            onClick={(event) => open(event.currentTarget)}
          >
            {broken ? (
              image.name
            ) : (
              <img
                src={image.src}
                alt={image.name}
                loading="lazy"
                onError={() => setBroken(true)}
              />
            )}
          </button>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    );
  }
  return (
    <TraceCollapsible className={styles.runTrace} data-tool-run-trace>
      <TraceCollapsibleTrigger className={styles.runTrigger}>{line}</TraceCollapsibleTrigger>
      {run.steps.length === 1 ? (
        <TraceCollapsibleContent className={styles.targetDetail}>
          <bdi>{lead.target}</bdi>
        </TraceCollapsibleContent>
      ) : (
        <TraceCollapsibleContent className={styles.stepList}>
          <ol className={styles.runContent}>
            {run.steps.map((step) => (
              <RunStep key={step.id} step={step} />
            ))}
          </ol>
        </TraceCollapsibleContent>
      )}
    </TraceCollapsible>
  );
}
