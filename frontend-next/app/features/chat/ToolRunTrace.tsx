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
import { useState } from 'react';
import { PhotosIcon, type UiIcon } from '../../ui/icons';
import { useLanguage } from '../../lib/language';
import { useViewedImage } from './ExecutionArtifacts';
import styles from './turnActivity.module.css';

export interface ToolRunStepView {
  id: string;
  Icon: UiIcon;
  title: string;
  target: string;
  meta: string;
}

export interface ToolRunView {
  title: string;
  detail: string;
  steps: ToolRunStepView[];
}

/**
 * The settled form of a turn's tool work: one quiet line in the answer's own
 * column, never a card. The line reports the outcome and timing; its inline
 * disclosure lists each step without exposing raw arguments or output.
 */
export function ToolRunTrace({ run, fileId }: Readonly<{ run: ToolRunView; fileId?: unknown }>) {
  const t = useLanguage();
  const viewed = useViewedImage(fileId);
  const [broken, setBroken] = useState(false);
  const lead = run.steps[0];
  if (!lead) return null;
  const LeadIcon = viewed ? PhotosIcon : lead.Icon;
  const title = viewed ? t({ en: 'Viewed 1 image', zh: '已查看 1 张图像' }) : run.title;
  const line = (
    <TraceLine className={styles.runHeader}>
      <TraceIcon className={styles.runIcon}>
        <LeadIcon size={18} />
      </TraceIcon>
      <TraceTitle className={styles.runTitle}>
        <bdi title={title}>{title}</bdi>
      </TraceTitle>
      {run.steps.length > 1 && run.detail && (
        <>
          <span className={styles.runDot} aria-hidden>
            ·
          </span>
          <TraceDescription className={styles.runDetail}>{run.detail}</TraceDescription>
        </>
      )}
    </TraceLine>
  );
  if (!viewed && run.steps.length === 1 && !lead.target) {
    return (
      <Trace className={styles.runTrace} data-tool-run-trace title={run.detail || undefined}>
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
          {run.detail && <span> · {run.detail}</span>}
        </TraceCollapsibleContent>
      ) : (
        <TraceCollapsibleContent className={styles.runContent} role="list">
          {run.steps.map((step) => {
            const StepIcon = step.Icon;
            return (
              <div key={step.id} className={styles.runStep} role="listitem">
                <span className={styles.runStepIcon} aria-hidden>
                  <StepIcon size={16} />
                </span>
                <span className={styles.runStepText}>
                  <span className={styles.runStepTitle}>{step.title}</span>
                  {step.target && (
                    <span className={styles.runStepTarget} dir="auto">
                      {step.target}
                    </span>
                  )}
                </span>
                {step.meta && <span className={styles.runStepMeta}>{step.meta}</span>}
              </div>
            );
          })}
        </TraceCollapsibleContent>
      )}
    </TraceCollapsible>
  );
}
