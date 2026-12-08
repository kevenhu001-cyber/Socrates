import { QuietSegmented } from '../ui/page/QuietSegmented';
import type { SettingsLabel } from './settings.types';

/** Theme choices share the settings segmented control. */
export function ColorModeChoice({ value, onChange, label }: {
  value: string;
  onChange: (value: string) => void;
  label: SettingsLabel;
}) {
  return (
    <QuietSegmented
      pill={false}
      ariaLabel={label('颜色模式', 'Color mode')}
      value={value}
      onChange={onChange}
      items={[
        { value: 'light', label: label('浅色', 'Light') },
        { value: 'dark', label: label('深色', 'Dark') },
        { value: 'system', label: label('系统', 'System') },
      ]}
    />
  );
}
