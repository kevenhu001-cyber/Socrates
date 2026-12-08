import { QuietSegmented } from '../ui/page/QuietSegmented';
import type { SettingsLabel } from './settings.types';

/** Use the same choices in General and in the phone's settings index. */
export function ColorModeChoice({ value, onChange, label }: {
  value: string;
  onChange: (value: string) => void;
  label: SettingsLabel;
}) {
  return (
    <QuietSegmented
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
