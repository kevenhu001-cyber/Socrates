import { Button as UiButton } from '../../ui/Button';
import type { ReactNode } from 'react';
import { scheduledText } from './scheduled.copy';

interface ScheduledRecommendationsProps {
  onSelect: (prompt: string) => void;
  showHeading?: boolean;
}

function TemplateIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function SunIcon() {
  return (
    <TemplateIcon>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.2 5.2l1.7 1.7M17.1 17.1l1.7 1.7M18.8 5.2l-1.7 1.7M6.9 17.1l-1.7 1.7" />
    </TemplateIcon>
  );
}

function InboxIcon() {
  return (
    <TemplateIcon>
      <path d="M22 12h-6l-2 3h-4l-2-3H2" />
      <path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.7 4H7.3a2 2 0 0 0-1.8 1.1z" />
    </TemplateIcon>
  );
}

function SearchIcon() {
  return (
    <TemplateIcon>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </TemplateIcon>
  );
}

function RobotIcon() {
  return (
    <TemplateIcon>
      <path d="M12 2.5V5" />
      <rect x="5" y="7" width="14" height="11" rx="3.5" />
      <path d="M9.5 11.5v2M14.5 11.5v2M10 15.5h4" />
      <path d="M2.8 10.5v3M21.2 10.5v3" />
    </TemplateIcon>
  );
}

function LaptopIcon() {
  return (
    <TemplateIcon>
      <rect x="4" y="4" width="16" height="11" rx="2" />
      <path d="M7.5 8h5M7.5 11h8" />
      <path d="M2.5 19h19" />
    </TemplateIcon>
  );
}

const RECOMMENDATIONS = [
  {
    icon: <SunIcon />,
    tone: 'amber',
    titleKey: 'scheduled.template.daily',
    titleFallback: 'Daily briefing',
    descriptionKey: 'scheduled.template.dailyDesc',
    descriptionFallback: 'Start each morning with a plan for the goals I provide.',
    prompt: 'Schedule a brief daily planning prompt based on the goals I provide.',
  },
  {
    icon: <InboxIcon />,
    tone: 'rose',
    titleKey: 'scheduled.template.inbox',
    titleFallback: 'Review reminder',
    descriptionKey: 'scheduled.template.inboxDesc',
    descriptionFallback: 'Remind me to review anything I still need to finish.',
    prompt: 'Schedule a reminder to review my unfinished work.',
  },
  {
    icon: <SearchIcon />,
    tone: 'violet',
    titleKey: 'scheduled.template.research',
    titleFallback: 'Weekly research pulse',
    descriptionKey: 'scheduled.template.researchDesc',
    descriptionFallback: 'Review my research progress with a weekly checklist.',
    prompt: 'Schedule a weekly checklist to review my research progress and plan next steps.',
  },
  {
    icon: <RobotIcon />,
    tone: 'emerald',
    titleKey: 'scheduled.template.digest',
    titleFallback: 'AI concept of the week',
    descriptionKey: 'scheduled.template.digestDesc',
    descriptionFallback: 'Explain an AI concept with a short example.',
    prompt: 'Schedule a weekly explanation of an AI concept with a short example.',
  },
  {
    icon: <LaptopIcon />,
    tone: 'sky',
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
        <div className="scheduled-section-heading">
          <span className="scheduled-heading-label">
            {scheduledText('scheduled.recommendations', 'Suggestions')}
          </span>
          <span>{scheduledText('scheduled.pickOne', 'Start with a template')}</span>
        </div>
      ) : null}
      <div className="scheduled-recommendations">
        {RECOMMENDATIONS.map((recommendation) => (
          <UiButton
            type="button"
            className="scheduled-recommendation"
            key={recommendation.titleKey}
            onClick={() =>
              onSelect(scheduledText(`${recommendation.titleKey}Prompt`, recommendation.prompt))
            }
          >
            <span
              className="scheduled-recommendation-icon"
              data-tone={recommendation.tone}
              aria-hidden="true"
            >
              {recommendation.icon}
            </span>
            <span className="scheduled-recommendation-copy">
              <strong>
                {scheduledText(recommendation.titleKey, recommendation.titleFallback)}
              </strong>
              <small>
                {scheduledText(recommendation.descriptionKey, recommendation.descriptionFallback)}
              </small>
            </span>
          </UiButton>
        ))}
      </div>
    </>
  );
}
