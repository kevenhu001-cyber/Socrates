import { QuietSegmented } from '../ui/page/QuietSegmented';
import { Switch } from '../ui/v3/switch';
import { NativeControl } from '../ui/NativeControl';
import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import { SettingsRow } from '../layout/SettingsRow';
import { SettingsSection } from './SettingsSection';
import {
  DISPLAY_FONT_STEPS,
  DISPLAY_WIDTH_STEPS,
  FONT_LABELS,
  WIDTH_LABELS,
} from '../../displayPrefs.ts';
import { settingsPreferenceActions, useSettingsPreferencesStore } from './settings.store';
import type { SettingsLabel, SettingsPaneProps } from './settings.types';

function ReadingPreview({ label }: Readonly<{ label: SettingsLabel }>) {
  return (
    <figure className="settings-reading-preview">
      <figcaption>
        <Icon name="display" size={16} aria-hidden />
        {label('阅读效果预览', 'Reading preview')}
      </figcaption>
      <div className="settings-reading-sample">
        <p className="settings-reading-question">
          {label('为什么白天看不到大多数星星？', 'Why don’t we see most stars during the day?')}
        </p>
        <div className="settings-reading-answer">
          <strong>{label('星星还在，只是天空太亮了。', 'The stars are still there. The sky is just too bright.')}</strong>
          <p>{label('空气把阳光散射到各处，星光便很难从明亮的天空背景中分辨出来。', 'Air scatters sunlight in every direction, making the stars hard to distinguish against the bright sky.')}</p>
        </div>
      </div>
    </figure>
  );
}

function BackgroundColorRow({
  label,
  tone,
  value,
  onChange,
  onReset,
}: Readonly<{
  label: SettingsLabel;
  tone: 'dark' | 'light';
  value: string;
  onChange: (value: string) => void;
  onReset: () => void;
}>) {
  const title = tone === 'dark'
    ? label('深色背景', 'Dark background')
    : label('浅色背景', 'Light background');
  return (
    <SettingsRow
      label={title}
      htmlFor={`settings-background-${tone}`}
      description={value || label('使用主题默认值', 'Theme default')}
      className="settings-choice settings-background-row"
      control={
        <>
          <NativeControl
            id={`settings-background-${tone}`}
            className="settings-background-swatch"
            type="color"
            value={value || (tone === 'dark' ? '#09090b' : '#ffffff')}
            onChange={(event) => onChange(event.target.value)}
          />
          <Button variant="ghost" type="button" onClick={onReset} disabled={!value}>
            {label('重置', 'Reset')}
          </Button>
        </>
      }
    />
  );
}

export function DisplaySettingsPane({ hidden, label }: Readonly<SettingsPaneProps>) {
  const display = useSettingsPreferencesStore((state) => state);
  const gridLabel = label('对话背景网格', 'Conversation grid');
  const sizeLabel = label('文字大小', 'Text size');
  const widthLabel = label('内容宽度', 'Content width');

  return (
    <section className="settings-pane settings-pane--display" hidden={hidden}>
      <ReadingPreview label={label} />
      <SettingsSection title={label('阅读与版式', 'Reading & layout')}>
        <SettingsRow
          label={sizeLabel}
          className="settings-choice settings-choice--segmented"
          control={
            <QuietSegmented
              pill={false}
              ariaLabel={sizeLabel}
              value={String(display.font)}
              onChange={(val) => settingsPreferenceActions.setFont(Number(val))}
              items={DISPLAY_FONT_STEPS.map((step, index) => ({ value: String(step), label: FONT_LABELS[index] }))}
            />
          }
        />
        <SettingsRow
          label={widthLabel}
          className="settings-choice settings-choice--segmented"
          control={
            <QuietSegmented
              pill={false}
              ariaLabel={widthLabel}
              value={String(display.width)}
              onChange={(val) => settingsPreferenceActions.setWidth(Number(val))}
              items={DISPLAY_WIDTH_STEPS.map((step, index) => ({ value: String(step), label: WIDTH_LABELS[index] }))}
            />
          }
        />
      </SettingsSection>
      <SettingsSection
        title={label('对话背景', 'Conversation background')}
        description={label('自定义值只改变背景的明度。设置保存在此设备。', 'Custom values only change brightness. Display preferences stay on this device.')}
      >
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
          value={display.darkBg}
          onChange={settingsPreferenceActions.setDarkBackground}
          onReset={settingsPreferenceActions.resetDarkBackground}
        />
        <BackgroundColorRow
          label={label}
          tone="light"
          value={display.lightBg}
          onChange={settingsPreferenceActions.setLightBackground}
          onReset={settingsPreferenceActions.resetLightBackground}
        />
      </SettingsSection>
    </section>
  );
}
