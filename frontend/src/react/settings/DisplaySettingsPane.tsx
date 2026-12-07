import { QuietSegmented } from '../ui/page/QuietSegmented';
import { Switch } from '../ui/v3/switch';
import { Label as ShadcnLabel } from '../ui/v3/form';
import { NativeControl as ShadcnNativeControl } from '../ui/NativeControl';
import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import { SettingsRow } from '../layout/SettingsRow';
import { SettingsPaneHeader } from './SettingsPaneHeader';
import { SettingsSection } from './SettingsSection';
import { settingsGroupLabel } from './settingsNavigation';
import {
  DISPLAY_FONT_STEPS,
  DISPLAY_WIDTH_STEPS,
  FONT_LABELS,
  WIDTH_LABELS,
} from '../../displayPrefs.ts';
import { settingsPreferenceActions, useSettingsPreferencesStore } from './settings.store';
import type { SettingsPaneProps } from './settings.types';

/**
 * Display: text size, content width, grid and background. Every control writes
 * through `settingsPreferenceActions`, so the value comes back from one store
 * instead of a local copy that could lag behind the document.
 */
function BackgroundColorRow({
  label,
  tone,
  value,
  onChange,
  onReset,
}: Readonly<{
  label: (zh: string, en: string) => string;
  tone: 'dark' | 'light';
  value: string;
  onChange: (value: string) => void;
  onReset: () => void;
}>) {
  return (
    <SettingsRow
      label={label(
        tone === 'dark' ? '深色背景' : '浅色背景',
        tone === 'dark' ? 'Dark background' : 'Light background',
      )}
      labelClassName="settings-choice-label"
      className="settings-choice settings-choice--color"
      control={
        <div className="settings-bg-pickers">
          <ShadcnLabel className="settings-bg-picker">
            <ShadcnNativeControl
              type="color"
              value={value}
              onChange={(event) => onChange(event.target.value)}
            />
            <span>
              {label(tone === 'dark' ? '深色' : '浅色', tone === 'dark' ? 'Dark' : 'Light')}
            </span>
          </ShadcnLabel>
          <Button variant="outline" type="button" onClick={onReset}>
            {label('重置', 'Reset')}
          </Button>
        </div>
      }
    />
  );
}

export function DisplaySettingsPane({ hidden, label }: Readonly<SettingsPaneProps>) {
  const display = useSettingsPreferencesStore((state) => state);
  const gridLabel = label('对话背景网格', 'Conversation grid');

  return (
    <section className="settings-pane settings-pane--display" hidden={hidden}>
      <SettingsPaneHeader
        title={label('显示', 'Display')}
        eyebrow={settingsGroupLabel('display', label)}
        description={label(
          '控制对话的阅读密度、内容宽度与背景。',
          'Control reading density, content width, and the conversation background.',
        )}
        actions={
          <output className="settings-save-hint">
            <Icon name="check" size={14} aria-hidden />
            {label('自动保存', 'Saved automatically')}
          </output>
        }
      />
      <SettingsSection title={label('阅读与版式', 'Reading & layout')}>
        <SettingsRow
          labelId="settings-font-size-label"
          label={label('文字大小', 'Text size')}
          description={label(
            '统一调整对话与页面中的基础字号。',
            'Adjust the base reading size across chat and pages.',
          )}
          labelClassName="settings-choice-label"
          className="settings-choice settings-choice--segmented"
          control={
            <QuietSegmented
              ariaLabel={label('文字大小', 'Text size')}
              value={String(display.font)}
              onChange={(val) => settingsPreferenceActions.setFont(Number(val))}
              items={DISPLAY_FONT_STEPS.map((step, index) => ({
                value: String(step),
                label: FONT_LABELS[index],
              }))}
            />
          }
        />
        <SettingsRow
          labelId="settings-content-width-label"
          label={label('内容宽度', 'Content width')}
          description={label(
            '设置对话内容可以占用的最大宽度。',
            'Set how wide the conversation column may grow.',
          )}
          labelClassName="settings-choice-label"
          className="settings-choice settings-choice--segmented"
          control={
            <QuietSegmented
              ariaLabel={label('内容宽度', 'Content width')}
              value={String(display.width)}
              onChange={(val) => settingsPreferenceActions.setWidth(Number(val))}
              items={DISPLAY_WIDTH_STEPS.map((step, index) => ({
                value: String(step),
                label: WIDTH_LABELS[index],
              }))}
            />
          }
        />
      </SettingsSection>
      <SettingsSection title={label('背景', 'Background')}>
        <SettingsRow
          htmlFor="settings-conversation-grid"
          label={gridLabel}
          description={label(
            '在对话背景上显示一层淡淡的网格。',
            'Show a subtle grid behind the conversation.',
          )}
          className="settings-choice settings-choice--switch"
          control={
            <Switch
              id="settings-conversation-grid"
              aria-label={gridLabel}
              checked={display.showGrid}
              onCheckedChange={settingsPreferenceActions.setGrid}
            />
          }
        />
        <BackgroundColorRow
          label={label}
          tone="dark"
          value={display.darkBg || '#09090b'}
          onChange={settingsPreferenceActions.setDarkBackground}
          onReset={settingsPreferenceActions.resetDarkBackground}
        />
        <BackgroundColorRow
          label={label}
          tone="light"
          value={display.lightBg || '#ffffff'}
          onChange={settingsPreferenceActions.setLightBackground}
          onReset={settingsPreferenceActions.resetLightBackground}
        />
      </SettingsSection>
    </section>
  );
}
