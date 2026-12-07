import { Icon } from '../../icons/Icon';
import { Button as UiButton } from '../../ui/Button';
import { scheduledText } from './scheduled.copy';

interface ScheduledRecommendationsProps {
  onSelect: (prompt: string) => void;
  showHeading?: boolean;
}

const RECOMMENDATIONS = [
  {
    icon: 'sun',
    titleKey: 'scheduled.template.daily',
    titleFallback: 'Daily briefing',
    descriptionKey: 'scheduled.template.dailyDesc',
    descriptionFallback: 'Start each morning with a plan for the goals I provide.',
    prompt: 'Schedule a brief daily planning prompt based on the goals I provide.',
  },
  {
    icon: 'archive',
    titleKey: 'scheduled.template.inbox',
    titleFallback: 'Review reminder',
    descriptionKey: 'scheduled.template.inboxDesc',
    descriptionFallback: 'Remind me to review anything I still need to finish.',
    prompt: 'Schedule a reminder to review my unfinished work.',
  },
  {
    icon: 'search',
    titleKey: 'scheduled.template.research',
    titleFallback: 'Weekly research pulse',
    descriptionKey: 'scheduled.template.researchDesc',
    descriptionFallback: 'Review my research progress with a weekly checklist.',
    prompt: 'Schedule a weekly checklist to review my research progress and plan next steps.',
  },
  {
    icon: 'robot',
    titleKey: 'scheduled.template.digest',
    titleFallback: 'AI concept of the week',
    descriptionKey: 'scheduled.template.digestDesc',
    descriptionFallback: 'Explain an AI concept with a short example.',
    prompt: 'Schedule a weekly explanation of an AI concept with a short example.',
  },
  {
    icon: 'display',
    titleKey: 'scheduled.template.project',
    titleFallback: 'Project review',
    descriptionKey: 'scheduled.template.projectDesc',
    descriptionFallback: 'Remind me to review project progress and blockers.',
    prompt:
      'Schedule a weekly reminder to review project progress, blockers, and the next milestone.',
  },
] as const;

export function ScheduledRecommendations({
  onSelect,
  showHeading = true,
}: ScheduledRecommendationsProps) {
  return (
    <>
      {showHeading ? (
        <div className="ui-page-section-head">
          <h2>{scheduledText('scheduled.pickOne', 'Start with a template')}</h2>
        </div>
      ) : null}
      <div className="scheduled-recommendations">
        {RECOMMENDATIONS.map(
          ({ icon, titleKey, titleFallback, descriptionKey, descriptionFallback, prompt }) => (
            <UiButton
              type="button"
              className="scheduled-recommendation"
              key={titleKey}
              onClick={() => onSelect(scheduledText(`${titleKey}Prompt`, prompt))}
            >
              <Icon name={icon} className="scheduled-recommendation-icon" aria-hidden="true" />
              <span className="scheduled-recommendation-copy">
                <strong>{scheduledText(titleKey, titleFallback)}</strong>
                <small>{scheduledText(descriptionKey, descriptionFallback)}</small>
              </span>
              <Icon
                name="arrowUpRight"
                className="scheduled-recommendation-arrow"
                aria-hidden="true"
              />
            </UiButton>
          ),
        )}
      </div>
    </>
  );
}
