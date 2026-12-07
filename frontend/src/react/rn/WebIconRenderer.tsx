import type { UiIconRendererProps } from '@socrates/ui/primitives';
import { Icon, type IconProps } from '../icons/Icon';

const WEB_GLYPHS: Record<UiIconRendererProps['name'], IconProps['name']> = {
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
  pin: 'pin',
  share: 'share',
  close: 'close',
  pen: 'edit',
  mic: 'microphone',
  'chevron-down': 'chevronDown',
  'chevron-right': 'chevronRight',
  'arrow-up': 'arrowUp',
  'drawer-images': 'image',
  'drawer-library': 'library',
  'drawer-folder': 'folder',
};

/** Shared RN primitives retain their native renderer. Web roles use the same
 * local SDK registry as React and string-rendered controls. */
export function WebIconRenderer({ name, size, color }: UiIconRendererProps) {
  return (
    <Icon
      name={WEB_GLYPHS[name]}
      size={size}
      data-ui-icon={name}
      style={{ color, display: 'block', flexShrink: 0 }}
    />
  );
}
