import type { PageDestination } from '../../sidebar/navigation.destinations';

export const MORE_DESTINATIONS = ['scheduled', 'plugins', 'sites', 'images', 'assistants', 'exam'] as const satisfies readonly PageDestination[];

export type MoreDestination = (typeof MORE_DESTINATIONS)[number];

export function isMoreDestination(value: string | null): value is MoreDestination {
  return MORE_DESTINATIONS.some((destination) => destination === value);
}

export type MorePopoverAction =
  | MoreDestination
  | 'skills'
  | 'incognito'
  | 'settings'
  | 'display'
  | 'shortcuts';
