import { PageTabs } from '../ui/page/PageTabs';
import { Switch } from '../ui/v3/switch';
import { Label as ShadcnLabel } from '../ui/v3/form';
import { NativeControl as ShadcnNativeControl } from '../ui/NativeControl';
import { Button } from '../ui/v3/button';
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
}: {
  label: (zh: string, en: string) => string;
  tone: 'dark' | 'light';
  value: string;
  onChange: (value: string) => void;
  onReset: () => void;
}) {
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

export function DisplaySettingsPane({ hidden, label }: SettingsPaneProps) {
  const display = useSettingsPreferencesStore((state) => state);
  const gridLabel = label('对话背景网格', 'Conversation grid');

  return (
    <section className="settings-pane" hidden={hidden}>
      <SettingsPaneHeader
        title={label('显示', 'Display')}
        eyebrow={settingsGroupLabel('display', label)}
        description={label(
          '控制对话的阅读密度、内容宽度与背景。',
          'Control reading density, content width, and the conversation background.',
        )}
      />
      <SettingsSection
        title={label('阅读与版式', 'Reading & layout')}
        description={label(
          '调整对话文字大小、内容宽度和背景。',
          'Adjust conversation text size, content width, and background.',
        )}
      >
        <SettingsRow
          labelId="settings-font-size-label"
          label={label('文字大小', 'Text size')}
          labelClassName="settings-choice-label"
          className="settings-choice settings-choice--segmented"
          control={
            <PageTabs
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
          labelClassName="settings-choice-label"
          className="settings-choice settings-choice--segmented"
          control={
            <PageTabs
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
        <SettingsRow
          htmlFor="settings-conversation-grid"
          label={gridLabel}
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
