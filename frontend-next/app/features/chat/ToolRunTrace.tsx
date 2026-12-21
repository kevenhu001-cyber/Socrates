import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '../../ui/ai/Trace';
import type { UiIcon } from '../../ui/icons';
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
export function ToolRunTrace({ run }: Readonly<{ run: ToolRunView }>) {
  const lead = run.steps[0];
  if (!lead) return null;
  const LeadIcon = lead.Icon;
  return (
    <TraceCollapsible className={styles.runTrace} data-tool-run-trace>
      <TraceCollapsibleTrigger className={styles.runTrigger}>
        <TraceLine className={styles.runHeader}>
          <TraceIcon className={styles.runIcon}>
            <LeadIcon size={15} />
          </TraceIcon>
          <TraceTitle className={styles.runTitle}>{run.title}</TraceTitle>
          {run.detail && (
            <>
              <span className={styles.runDot} aria-hidden>
                ·
              </span>
              <TraceDescription className={styles.runDetail}>{run.detail}</TraceDescription>
            </>
          )}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent className={styles.runContent}>
        {run.steps.map((step) => {
          const StepIcon = step.Icon;
          return (
            <div key={step.id} className={styles.runStep}>
              <span className={styles.runStepIcon} aria-hidden>
                <StepIcon size={14} />
              </span>
              <span className={styles.runStepText}>
                <span className={styles.runStepTitle}>{step.title}</span>
                {step.target && (
                  <>
                    <span className={styles.runDot} aria-hidden>
                      ·
                    </span>
                    <span className={styles.runStepTarget}>{step.target}</span>
                  </>
                )}
              </span>
              {step.meta && <span className={styles.runStepMeta}>{step.meta}</span>}
            </div>
          );
        })}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}