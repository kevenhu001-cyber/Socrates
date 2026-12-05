/**
 * Web renderer for `UiIcon` glyph data (packages/ui/src/primitives/UiIcon.tsx).
 * The shared package only holds geometry; here it becomes an inline svg with
 * the Socrates chrome outlines or the public SDK artwork by role. Local fallback
 * glyphs use a non-scaling stroke; filled SDK shapes must never be restroked.
 */
import type { UiIconRendererProps } from '@socrates/ui/primitives';
import { Icon, type IconProps } from '../icons/Icon';

const WEB_GLYPHS: Partial<Record<UiIconRendererProps['name'], IconProps['name']>> = {
  plus: 'plus',
  paperclip: 'paperclip',
  image: 'image',
  globe: 'webSearch',
  compose: 'chromeCompose',
  'new-chat': 'chromeCompose',
  search: 'chromeSearch',
  folder: 'chromeFolder',
  library: 'chromeLibrary',
  clock: 'chromeClock',
  panel: 'chromePanel',
  sliders: 'chromeSliders',
  sparkle: 'chromeSparkle',
  skills: 'skills',
  puzzle: 'chromeApps',
  assistant: 'assistant',
  site: 'chromeDisplay',
  exam: 'exam',
  more: 'more',
  'drawer-more': 'more',
  'drawer-sites': 'chromeDisplay',
  pin: 'pin',
  share: 'share',
  close: 'close',
  pen: 'edit',
  mic: 'microphone',
  'chevron-down': 'chevronDown',
  'chevron-right': 'chevronRight',
  'arrow-up': 'arrowUp',
  'drawer-images': 'image',
  'drawer-library': 'chromeLibrary',
  'drawer-folder': 'chromeFolder',
};

export function WebIconRenderer({ name, shapes, size, color, strokeWidth }: UiIconRendererProps) {
  const glyph = WEB_GLYPHS[name];
  if (glyph) {
    return (
      <Icon
        name={glyph}
        size={size}
        data-ui-icon={name}
        style={{ color, display: 'block', flexShrink: 0 }}
      />
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-ui-icon={name}
      style={{ color, display: 'block', flexShrink: 0 }}
    >
      {shapes.map((shape, index) => {
        const key = `${name}-${index}`;
        const common = { vectorEffect: 'non-scaling-stroke' as const };
        if (shape[0] === 'p') return <path key={key} d={shape[1]} {...common} />;
        if (shape[0] === 'c')
          return <circle key={key} cx={shape[1]} cy={shape[2]} r={shape[3]} {...common} />;
        if (shape[0] === 'r')
          return (
            <rect
              key={key}
              x={shape[1]}
              y={shape[2]}
              width={shape[3]}
              height={shape[4]}
              rx={shape[5]}
              {...common}
            />
          );
        return (
          <line key={key} x1={shape[1]} y1={shape[2]} x2={shape[3]} y2={shape[4]} {...common} />
        );
      })}
    </svg>
  );
}
