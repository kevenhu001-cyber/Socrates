import { useRef, type ReactNode } from 'react';
import { RadioGroup } from '@openai/apps-sdk-ui/components/RadioGroup';
import { getAvailablePresets } from '../../config/tonePresets.ts';
import type { SettingsLabel } from './settings.types';
import { SettingsSection } from './SettingsSection';

const SELECT_ON_MOVE = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

function isRadio(target: EventTarget): target is HTMLButtonElement {
  return target instanceof HTMLButtonElement && target.getAttribute('role') === 'radio';
}

/** Use the SDK's full-width labels inside the existing grouped settings card. */
export function PersonalizationToneSection({
  language,
  label,
  selectedTone,
  onSelect,
}: {
  language: 'zh' | 'en';
  label: SettingsLabel;
  selectedTone: string;
  onSelect: (tone: string) => void;
}): ReactNode {
  const movingFrom = useRef<HTMLButtonElement | null>(null);
  const title = label('助手语调风格', 'Tone & voice');
  return (
    <SettingsSection
      title={title}
      description={label('选择助手的说话风格。', 'Choose how Socrates speaks in a session.')}
    >
      <div
        id="tonePresetOptions"
        className="tone-preset-options"
        onKeyDownCapture={(event) => {
          movingFrom.current = null;
          if (
            event.defaultPrevented ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.nativeEvent.isComposing ||
            !isRadio(event.target)
          ) {
            return;
          }
          if (!event.shiftKey && SELECT_ON_MOVE.has(event.key)) {
            movingFrom.current = event.target;
          } else if (event.key === 'Enter') {
            // This settings row also supported Enter before adopting RadioGroup.
            event.preventDefault();
            event.target.click();
          }
        }}
        onPointerDownCapture={() => {
          movingFrom.current = null;
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) movingFrom.current = null;
        }}
        onFocus={(event) => {
          const from = movingFrom.current;
          movingFrom.current = null;
          const radio = event.target as EventTarget;
          if (!from || from === radio || !isRadio(radio)) return;
          // The SDK's deferred focus can outlast a fast arrow key press,
          // and Home/End move focus without selecting. Commit a moved-to
          // radio only if the SDK hasn't already selected it by next frame.
          requestAnimationFrame(() => {
            if (radio.matches(':focus[aria-checked="false"]')) radio.click();
          });
        }}
      >
        <RadioGroup direction="col" aria-label={title} value={selectedTone} onChange={onSelect}>
          {getAvailablePresets().map((preset) => (
            <RadioGroup.Item
              key={preset.id}
              value={preset.id}
              data-tone={preset.id}
              block
              className="ui-group-row is-interactive tone-preset-btn"
            >
              <span className="ui-group-row-copy">
                <span className="ui-group-row-title tone-preset-label">
                  {language === 'zh' ? preset.labelZh || preset.label : preset.label}
                </span>
                <span className="ui-group-row-description tone-preset-desc">
                  {language === 'zh'
                    ? preset.descriptionZh || preset.description
                    : preset.description}
                </span>
              </span>
            </RadioGroup.Item>
          ))}
        </RadioGroup>
      </div>
    </SettingsSection>
  );
}
