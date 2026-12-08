import { Textarea } from '../ui/v3/textarea';
import { Field, FieldLabel } from '../ui/v3/form';
import { useEffect, useRef } from 'react';
import { buildCustomInstructionsString, type CustomInstructions } from '../../config/customInstructions.ts';
import type { SaveSettingsPreference, SettingsLabel } from './settings.types';
import { SettingsSection } from './SettingsSection';

export function PersonalizationInstructionsSection({
  label,
  value,
  onChange,
  savePreference,
  reportSaveError,
}: Readonly<{
  label: SettingsLabel;
  value: CustomInstructions;
  onChange: (value: CustomInstructions) => void;
  savePreference: SaveSettingsPreference;
  reportSaveError: (message: string) => void;
}>) {
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (saveTimer.current !== null) clearTimeout(saveTimer.current);
    },
    [],
  );

  const handleChange = (field: 'response' | 'about', text: string) => {
    const next = { ...value, [field]: text, savedAt: new Date().toISOString() };
    onChange(next);
    try {
      localStorage.setItem('socrates-custom-instructions', JSON.stringify(next));
    } catch {
      reportSaveError(label('无法保存在此设备。', 'Could not save on this device.'));
    }
    if (saveTimer.current !== null) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      void savePreference({ customInstructions: buildCustomInstructionsString(next) });
    }, 500);
  };

  return (
    <SettingsSection
      title={label('自定义指令', 'Custom instructions')}
      descriptionId="settings-custom-instructions-description"
      description={label('这些偏好用于之后的对话，更改会自动保存。', 'Used in future conversations. Changes save automatically.')}
    >
      <div className="settings-instructions-editor">
        <Field>
          <FieldLabel htmlFor="settings-custom-instructions">{label('希望怎样回答', 'How to respond')}</FieldLabel>
          <Textarea
            id="settings-custom-instructions"
            aria-describedby="settings-custom-instructions-description"
            rows={4}
            value={value.response}
            placeholder={label('例如：先给结论，再用一个例子解释。', 'Example: Give the answer first, then explain with an example.')}
            onChange={(event) => handleChange('response', event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="settings-about-user">{label('希望助手了解什么', 'What to know about you')}</FieldLabel>
          <Textarea
            id="settings-about-user"
            aria-describedby="settings-custom-instructions-description"
            rows={4}
            value={value.about}
            placeholder={label('例如：我刚开始学电路，熟悉基础微积分。', 'Example: I’m new to circuits and comfortable with basic calculus.')}
            onChange={(event) => handleChange('about', event.target.value)}
          />
        </Field>
      </div>
    </SettingsSection>
  );
}
