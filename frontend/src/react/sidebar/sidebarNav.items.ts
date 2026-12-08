import type { UiGlyphName } from '@socrates/ui/primitives';

export const NAV_ID = 'sidebarNav';

export interface NavButtonSpec {
  key: 'new' | 'search' | 'library' | 'projects' | 'more';
  label: string;
  icon: UiGlyphName;
}

// The same five landmarks on the desktop rail and phone drawer. All other
// destinations belong to the More menu, not a second tree of hidden rows.
export const BUTTONS: readonly NavButtonSpec[] = [
  { key: 'new', label: 'New chat', icon: 'compose' },
  { key: 'search', label: 'Search chats', icon: 'search' },
  { key: 'library', label: 'Library', icon: 'library' },
  { key: 'projects', label: 'Projects', icon: 'folder' },
  { key: 'more', label: 'More', icon: 'more' },
];

export function navButtonId(key: NavButtonSpec['key']): string {
  return `nav${key[0].toUpperCase()}${key.slice(1)}`;
}
