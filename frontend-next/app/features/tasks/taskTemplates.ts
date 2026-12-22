import type { Localized } from '../../lib/language';

export interface TaskTemplate {
  id: string;
  icon: 'document' | 'reminder' | 'study' | 'project';
  /* Phone starters present a colour emoji glyph like the reference cards. */
  emoji: string;
  title: Localized;
  description: Localized;
  prompt: Localized;
  frequency: 'once' | 'hourly' | 'daily' | 'weekly' | 'monthly';
}

/** Real starter prompts from the previous Scheduled page. Selecting one only
 * prefills the create form; the task is still created through the API. */
export const TASK_TEMPLATES: readonly TaskTemplate[] = [
  {
    id: 'daily-briefing',
    icon: 'document',
    emoji: '📰',
    title: { en: 'Daily briefing', zh: '每日简报' },
    description: {
      en: 'Start each morning with a plan for the goals I provide.',
      zh: '每天早上根据我提供的目标生成计划。',
    },
    prompt: {
      en: 'Create a brief daily plan based on the goals I provide.',
      zh: '根据我提供的目标，生成一份简短的每日计划。',
    },
    frequency: 'daily',
  },
  {
    id: 'review-reminder',
    icon: 'reminder',
    emoji: '⏰',
    title: { en: 'Review reminder', zh: '回顾提醒' },
    description: {
      en: 'Remind me to review anything I still need to finish.',
      zh: '提醒我回顾尚未完成的事项。',
    },
    prompt: {
      en: 'Remind me to review my unfinished work and pick the next step.',
      zh: '提醒我回顾未完成的工作，并确定下一步。',
    },
    frequency: 'weekly',
  },
  {
    id: 'weekly-study-plan',
    icon: 'study',
    emoji: '📚',
    title: { en: 'Weekly study plan', zh: '每周学习计划' },
    description: {
      en: 'Review the week and plan what to study next.',
      zh: '回顾本周学习内容，并规划下周计划。',
    },
    prompt: {
      en: 'Review what I studied this week and suggest a study plan for next week.',
      zh: '回顾我本周学习的内容，并给出下周的学习计划。',
    },
    frequency: 'weekly',
  },
  {
    id: 'project-review',
    icon: 'project',
    emoji: '📋',
    title: { en: 'Project review', zh: '项目回顾' },
    description: {
      en: 'Check progress, blockers, and the next milestone.',
      zh: '检查进度、阻碍和下一个里程碑。',
    },
    prompt: {
      en: 'Review project progress, blockers, and the next milestone.',
      zh: '回顾项目进度、阻碍和下一个里程碑。',
    },
    frequency: 'weekly',
  },
];
