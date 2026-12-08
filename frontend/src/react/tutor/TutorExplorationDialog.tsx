import { useRef } from 'react';
import { FoundationDialog } from '../dialog/FoundationDialog';
import { Button } from '../ui/v3/button';
import { Input } from '../ui/v3/input';
import { Label } from '../ui/v3/form';

export interface TutorExplorationDialogProps {
  isZh: boolean;
  onSkip: () => void;
  onStart: (count: string) => void;
  /** Esc or a click on the scrim: the learner declined to choose. */
  onDismiss: () => void;
}

/** The modal frame (scrim, focus trap, Esc, outside click, shell inertness)
 * is the shared FoundationDialog; this component only owns the content. The
 * scrim keeps the `#tutorExplorationDialog` id the tutor flow and specs use. */
export function TutorExplorationDialog({
  isZh,
  onSkip,
  onStart,
  onDismiss,
}: TutorExplorationDialogProps) {
  const countRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const title = isZh ? '先做个小测吗？' : 'Start with a quick check?';

  return (
    <FoundationDialog
      id="tutorExplorationDialog"
      open
      onOpenChange={(open) => {
        if (!open) onDismiss();
      }}
      overlayClassName="tutor-explore-overlay"
      className="tutor-explore-dialog"
      aria-label={title}
      initialFocus={titleRef}
    >
      <h2 id="tutorExploreTitle" tabIndex={-1} ref={titleRef}>{title}</h2>
      <p>
        {isZh
          ? '用几道选择题找到适合你的学习起点，也可以跳过。'
          : 'A few multiple-choice questions help your tutor find the right starting point.'}
      </p>
      <div className="tutor-explore-count">
        <Label htmlFor="tutorExploreCount">{isZh ? '题数' : 'Questions'}</Label>
        <Input
          ref={countRef}
          id="tutorExploreCount"
          className="tutor-explore-count-input"
          size="xl"
          type="number"
          inputMode="numeric"
          min={1}
          max={10}
          defaultValue={5}
          aria-describedby="tutorExploreCountHint"
        />
        <small id="tutorExploreCountHint">
          {isZh ? '1 至 10 道' : '1 to 10'}
        </small>
      </div>
      <div className="tutor-explore-actions">
        <Button variant="ghost" size="touch" className="tutor-explore-skip" onClick={onSkip}>
          {isZh ? '跳过小测' : 'Skip for now'}
        </Button>
        <Button
          size="touch"
          className="tutor-explore-start"
          onClick={() => onStart(countRef.current?.value || '5')}
        >
          {isZh ? '开始小测' : 'Start check'}
        </Button>
      </div>
    </FoundationDialog>
  );
}
