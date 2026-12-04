import { sidebarIcons } from '../../sidebar/sidebarIcons';
import type { SidebarNavKey } from './types';

export const NAV_ID = 'sidebarNav';

type NavButtonKey = Exclude<SidebarNavKey, null> | 'new' | 'search' | 'skills';

/** The three scanning groups in the primary rail. */
export type NavGroupKey = 'chats' | 'workspace' | 'explore';

export interface NavGroupSpec {
  i18nKey: string;
  label: string;
}

export const NAV_GROUPS: Record<NavGroupKey, NavGroupSpec> = {
  chats: { i18nKey: 'sidebar.group.start', label: 'Start' },
  workspace: { i18nKey: 'sidebar.group.workspace', label: 'Workspace' },
  explore: { i18nKey: 'sidebar.group.explore', label: 'Explore' },
};

export interface NavButtonSpec {
  key: NavButtonKey;
  label: string;
  i18nKey: string;
  icon: string;
  group: NavGroupKey;
}

/* One order for every viewport: start a conversation, browse the workspace,
   then the secondary destinations. The final three are hidden by CSS on the
   web build; keeping them in the explore group means the label survives when
   an account exposes them. */
export const BUTTONS: NavButtonSpec[] = [
  {
    key: 'new',
    label: 'New chat',
    i18nKey: 'sidebar.nav.new',
    icon: sidebarIcons.newChat,
    group: 'chats',
  },
  {
    key: 'search',
    label: 'Search chats',
    i18nKey: 'sidebar.nav.search',
    icon: sidebarIcons.search,
    group: 'chats',
  },
  {
    key: 'library',
    label: 'Library',
    i18nKey: 'sidebar.nav.library',
    icon: sidebarIcons.library,
    group: 'workspace',
  },
  {
    key: 'projects',
    label: 'Projects',
    i18nKey: 'sidebar.nav.projects',
    icon: sidebarIcons.projects,
    group: 'workspace',
  },
  {
    key: 'scheduled',
    label: 'Scheduled',
    i18nKey: 'sidebar.nav.scheduled',
    icon: sidebarIcons.scheduled,
    group: 'workspace',
  },
  {
    key: 'plugins',
    label: 'Plugins',
    i18nKey: 'sidebar.nav.plugins',
    icon: sidebarIcons.plugins,
    group: 'workspace',
  },
  {
    key: 'sites',
    label: 'Sites',
    i18nKey: 'sidebar.nav.sites',
    icon: sidebarIcons.sites,
    group: 'explore',
  },
  {
    key: 'images',
    label: 'Images',
    i18nKey: 'sidebar.nav.images',
    icon: sidebarIcons.images,
    group: 'explore',
  },
  {
    key: 'assistants',
    label: 'Assistants',
    i18nKey: 'sidebar.nav.assistants',
    icon: sidebarIcons.assistants,
    group: 'explore',
  },
  {
    key: 'exam',
    label: 'Exam',
    i18nKey: 'sidebar.nav.exam',
    icon: sidebarIcons.exam,
    group: 'explore',
  },
  {
    key: 'more',
    label: 'More',
    i18nKey: 'sidebar.nav.more',
    icon: sidebarIcons.more,
    group: 'explore',
  },
];

export function navButtonId(key: NavButtonSpec['key']): string {
  if (key === 'new') return 'navNew';
  return `nav${key[0].toUpperCase()}${key.slice(1)}`;
}
