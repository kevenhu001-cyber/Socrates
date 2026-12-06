import { GroupCard } from '../../ui/page/GroupCard';
import { GroupRow } from '../../ui/page/GroupRow';
import { ArrowUpRight, Bot, Inbox, Laptop, Search, Sun } from 'lucide-react';
import { scheduledText } from './scheduled.copy';

interface ScheduledRecommendationsProps {
  onSelect: (prompt: string) => void;
  showHeading?: boolean;
}

const RECOMMENDATIONS = [
  {
    Icon: Sun,
    titleKey: 'scheduled.template.daily',
    titleFallback: 'Daily briefing',
    descriptionKey: 'scheduled.template.dailyDesc',
    descriptionFallback: 'Start each morning with a plan for the goals I provide.',
    prompt: 'Schedule a brief daily planning prompt based on the goals I provide.',
  },
  {
    Icon: Inbox,
    titleKey: 'scheduled.template.inbox',
    titleFallback: 'Review reminder',
    descriptionKey: 'scheduled.template.inboxDesc',
    descriptionFallback: 'Remind me to review anything I still need to finish.',
    prompt: 'Schedule a reminder to review my unfinished work.',
  },
  {
    Icon: Search,
    titleKey: 'scheduled.template.research',
    titleFallback: 'Weekly research pulse',
    descriptionKey: 'scheduled.template.researchDesc',
    descriptionFallback: 'Review my research progress with a weekly checklist.',
    prompt: 'Schedule a weekly checklist to review my research progress and plan next steps.',
  },
  {
    Icon: Bot,
    titleKey: 'scheduled.template.digest',
    titleFallback: 'AI concept of the week',
    descriptionKey: 'scheduled.template.digestDesc',
    descriptionFallback: 'Explain an AI concept with a short example.',
    prompt: 'Schedule a weekly explanation of an AI concept with a short example.',
  },
  {
    Icon: Laptop,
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
      <GroupCard className="scheduled-recommendations">
        {RECOMMENDATIONS.map(
          ({ Icon, titleKey, titleFallback, descriptionKey, descriptionFallback, prompt }) => (
            <GroupRow
              className="scheduled-recommendation"
              key={titleKey}
              leading={<Icon size={18} aria-hidden="true" />}
              title={scheduledText(titleKey, titleFallback)}
              description={scheduledText(descriptionKey, descriptionFallback)}
              trailing={
                <ArrowUpRight size={16} className="ui-group-row-chevron" aria-hidden="true" />
              }
              onClick={() => onSelect(scheduledText(`${titleKey}Prompt`, prompt))}
            />
          ),
        )}
      </GroupCard>
    </>
  );
}
