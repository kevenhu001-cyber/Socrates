import { getAvailablePresets } from '../../config/tonePresets.ts';
import type { SettingsLabel } from './settings.types';
import { PreferenceSelect } from './PreferenceSelect';

export function PersonalizationToneSelect({
  label,
  selectedTone,
  onSelect,
}: Readonly<{
  label: SettingsLabel;
  selectedTone: string;
  onSelect: (tone: string) => void;
}>) {
  const options = getAvailablePresets().map((preset) => ({
    value: preset.id,
    label: label(preset.labelZh || preset.label, preset.label),
    description: label(preset.descriptionZh || preset.description, preset.description),
  }));
  const active = options.find((option) => option.value === selectedTone);
  return (
    <PreferenceSelect
      id="settings-response-tone"
      label={label('回答语气', 'Response tone')}
      description={active?.description}
      value={selectedTone}
      options={options}
      onValueChange={onSelect}
    />
  );
}
