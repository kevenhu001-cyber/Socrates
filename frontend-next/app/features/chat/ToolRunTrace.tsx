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
  mark?: string;
  markMono?: boolean;
}

export interface ToolRunView {
  title: string;
  detail: string;
  steps: ToolRunStepView[];
}

/**
 * The settled form of a turn's tool work: one compact inline activity card in
 * the answer's own column. Its header reports outcome, evidence and timing;
 * one level of disclosure lists each step without exposing raw arguments or
 * output.
 */
export function ToolRunTrace({ run, fileId }: Readonly<{ run: ToolRunView; fileId?: unknown }>) {
  const t = useLanguage();
  const viewed = useViewedImage(fileId);
  const [broken, setBroken] = useState(false);
  const lead = run.steps[0];
  if (!lead) return null;
  const LeadIcon = viewed ? PhotosIcon : lead.Icon;
  const title = viewed ? t({ en: 'Viewed 1 image', zh: '已查看 1 张图像' }) : run.title;
  const leadMark = viewed ? undefined : lead.mark;
  const line = (
    <TraceLine className={styles.runHeader}>
      <TraceIcon className={styles.runIcon} data-mark={leadMark ? true : undefined}>
        {leadMark ? (
          <img
            className={styles.runMark}
            data-mono={lead.markMono || undefined}
            src={leadMark}
            alt=""
            width={16}
            height={16}
          />
        ) : (
          <LeadIcon size={16} />
        )}
      </TraceIcon>
      <TraceTitle className={styles.runTitle}>
        <bdi title={title}>{title}</bdi>
      </TraceTitle>
      {run.detail && <TraceDescription className={styles.runDetail}>{run.detail}</TraceDescription>}
    </TraceLine>
  );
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
        <TraceCollapsibleContent className={styles.runContent} role="list">
          {run.steps.map((step) => {
            const StepIcon = step.Icon;
            return (
              <div key={step.id} className={styles.runStep} role="listitem">
                <span className={styles.runStepIcon} aria-hidden>
                  {step.mark ? (
                    <img
                      className={styles.runStepMark}
                      data-mono={step.markMono || undefined}
                      src={step.mark}
                      alt=""
                      width={15}
                      height={15}
                    />
                  ) : (
                    <StepIcon size={15} />
                  )}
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
