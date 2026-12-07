import type { UiGlyphName, UiIconRendererProps } from '@socrates/ui/primitives';
import { Icon, type IconName } from '../icons/Icon';

/** Shell vocabulary → registry roles. The registry owns all glyph geometry. */
const WEB_GLYPHS: Record<UiGlyphName, IconName> = {
  plus: 'plus',
  minus: 'minus',
  stop: 'stop',
  waveform: 'waveform',
  incognito: 'temporaryChat',
  paperclip: 'paperclip',
  image: 'image',
  globe: 'webSearch',
  compose: 'newChat',
  'new-chat': 'newChat',
  search: 'search',
  folder: 'folder',
  library: 'library',
  clock: 'clock',
  panel: 'panel',
  sliders: 'sliders',
  sparkle: 'personalization',
  skills: 'skills',
  puzzle: 'apps',
  assistant: 'assistant',
  site: 'display',
  exam: 'exam',
  more: 'more',
  'drawer-more': 'more',
  'drawer-sites': 'display',
  'drawer-images': 'image',
  'drawer-library': 'library',
  'drawer-folder': 'folder',
  pin: 'pin',
  share: 'share',
  close: 'close',
  pen: 'edit',
  mic: 'microphone',
  'chevron-down': 'chevronDown',
  'chevron-right': 'chevronRight',
  'arrow-up': 'arrowUp',
};

/** Host renderer for `@socrates/ui` glyphs: OpenAI Apps SDK UI geometry only. */
export function WebIconRenderer({ name, size, color }: UiIconRendererProps) {
  return (
    <Icon name={WEB_GLYPHS[name]} size={size} style={{ color, display: 'block', flexShrink: 0 }} />
  );
}
