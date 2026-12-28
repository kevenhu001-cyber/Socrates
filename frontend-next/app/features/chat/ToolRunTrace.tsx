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

export interface CodeExecution {
  language: string;
  code: string;
  text: string;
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

export function ExecutionPanel({ execution }: Readonly<{ execution: CodeExecution }>) {
  const t = useLanguage();
  const { language, code, text } = execution;
  return (
    <div className={styles.execution} data-execution-panel>
      {code && (
        <Suspense fallback={<pre data-typesetting className={styles.consoleText}>{code}</pre>}>
          <CodeBlock language={language} code={code} showRun={false} />
        </Suspense>
      )}
      {text && (
        <div className={styles.console}>
          <span className={styles.consoleLabel}>{t({ en: 'Output', zh: '输出' })}</span>
          <pre className={styles.consoleText} dir="auto">
            {text}
          </pre>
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
