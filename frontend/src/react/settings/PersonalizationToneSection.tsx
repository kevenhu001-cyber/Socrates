import type { ReactNode } from 'react';
import { getAvailablePresets } from '../../config/tonePresets.ts';
import type { SettingsLabel } from './settings.types';
import { GroupRow } from '../ui/page/GroupRow';
import { SettingsSection } from './SettingsSection';

/**
 * One radio indicator for the whole list.
 *
 * The ring is always drawn so an option reads as a choice, not a toggle: the
 * selected row fills the dot instead of adding a floating check icon, which
 * would compete with the title for attention.
 */
function ToneRadio({ checked }: { checked: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="8" cy="8" r="6.25" />
      {checked ? <circle cx="8" cy="8" r="3" fill="currentColor" stroke="none" /> : null}
    </svg>
  );
}

/**
 * PersonalizationToneSection — the assistant's voice, as a radio list.
 *
 * Five choices rendered as rows rather than a card grid: the rest of settings
 * is a column of grouped rows, and a nested grid of centred cards made the
 * options the loudest thing on the page while their titles stayed secondary.
 * `GroupRow` supplies the shared row geometry; this file only owns the glyph.
 */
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
  return (
    <SettingsSection
      title={label('助手语调风格', 'Tone & voice')}
      description={label('选择助手的说话风格。', 'Choose how Socrates speaks in a session.')}
    >
      <div
        role="radiogroup"
        className="tone-preset-options"
        id="tonePresetOptions"
        aria-label={label('助手语调风格', 'Tone & voice')}
      >
        {getAvailablePresets().map((preset) => {
          const active = selectedTone === preset.id;
          const presetLabel = language === 'zh' ? preset.labelZh || preset.label : preset.label;
          const description =
            language === 'zh' ? preset.descriptionZh || preset.description : preset.description;
          return (
            <GroupRow
              key={preset.id}
              role="radio"
              aria-checked={active}
              data-tone={preset.id}
              interactive
              selected={active}
              className="tone-preset-btn"
              leading={<ToneRadio checked={active} />}
              title={<span className="tone-preset-label">{presetLabel}</span>}
              description={<span className="tone-preset-desc">{description}</span>}
              trailing={null}
              onClick={() => onSelect(preset.id)}
            />
          );
        })}
      </div>
    </SettingsSection>
  );
}
