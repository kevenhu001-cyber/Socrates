import type { ReactNode } from 'react';
import { ComposerControls, type ComposerControlsProps } from '@socrates/ui/composer';
import { Icon } from '../icons/Icon';

/* The shared interface registry already carries these MIT-licensed OpenAI
 * Apps SDK paths. Reuse them here instead of drawing a second glyph. */
const phoneGlyphs: NonNullable<ComposerControlsProps['glyphs']> = {
  plus: <Icon name="plus" size={22} data-ui-icon="plus" />,
  effortChevron: <Icon name="chevronDown" size={14} data-ui-icon="chevron-down" />,
  microphone: (color) => <Icon name="microphone" size={22} data-ui-icon="mic" style={{ color }} />,
};

interface WebComposerFrameProps {
  focused: boolean;
  expanded: boolean;
  compact: boolean;
  topVisible: boolean;
  top: ReactNode;
  body: ReactNode;
  hidden: ReactNode;
  controls: Omit<ComposerControlsProps, 'compact'>;
}

/** One Web DOM tree, one stylesheet owner, no positioned control replicas.
 * The editor survives the desktop-to-phone grid reflow without remounting.
 * Shared controls provide behavior and accessible labels, not frame geometry.
 */
export function WebComposerFrame({
  focused,
  expanded,
  compact,
  topVisible,
  top,
  body,
  hidden,
  controls,
}: WebComposerFrameProps) {
  return (
    <div
      data-composer-frame=""
      data-layout="inline"
      data-focused={String(focused)}
      data-expanded={String(expanded)}
    >
      <div data-composer-slot="top" data-visible={String(topVisible)}>
        {top}
      </div>
      <div data-composer-slot="inline">
        <ComposerControls
          {...controls}
          glyphs={compact ? phoneGlyphs : undefined}
          compact={compact}
          part="leading"
        />
        <div data-composer-slot="body">{body}</div>
        <div data-composer-slot="trailing">
          <ComposerControls
            {...controls}
            glyphs={compact ? phoneGlyphs : undefined}
            compact={compact}
            part="trailing"
          />
        </div>
      </div>
      {hidden}
    </div>
  );
}
