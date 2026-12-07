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

/** Shared shell outlines use centerlines; intentionally solid marks retain their SDK geometry. */
export function WebIconRenderer({ name, size, color, shapes, strokeWidth }: UiIconRendererProps) {
  // OpenAI filled contours have a baked-in weight. Use the shared shell's
  // centerline geometry for outline controls instead of outlining a filled
  // silhouette (which renders two edges and makes icons look doubled).
  if (name !== 'stop' && name !== 'more' && name !== 'drawer-more') {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        data-icon-source="socrates-outline"
        data-ui-icon={name}
        aria-hidden="true"
        focusable="false"
        style={{ color, display: 'block', flexShrink: 0 }}
      >
        {shapes.map((shape, index) => {
          switch (shape[0]) {
            case 'p':
              return <path key={index} d={shape[1]} vectorEffect="non-scaling-stroke" />;
            case 'c':
              return (
                <circle
                  key={index}
                  cx={shape[1]}
                  cy={shape[2]}
                  r={shape[3]}
                  vectorEffect="non-scaling-stroke"
                />
              );
            case 'r':
              return (
                <rect
                  key={index}
                  x={shape[1]}
                  y={shape[2]}
                  width={shape[3]}
                  height={shape[4]}
                  rx={shape[5]}
                  vectorEffect="non-scaling-stroke"
                />
              );
            case 'l':
              return (
                <line
                  key={index}
                  x1={shape[1]}
                  y1={shape[2]}
                  x2={shape[3]}
                  y2={shape[4]}
                  vectorEffect="non-scaling-stroke"
                />
              );
          }
        })}
      </svg>
    );
  }
  return (
    <Icon
      name={WEB_GLYPHS[name]}
      size={size}
      data-ui-icon={name}
      style={{ color, display: 'block', flexShrink: 0 }}
    />
  );
}
