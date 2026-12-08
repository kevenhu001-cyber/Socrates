import { PROVIDER_PRESETS, type ProviderPresetId } from '@socrates/contracts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../icons/Icon';
import { ProviderMark } from '../providers/ProviderMark';
import { GroupRow } from '../ui/page/GroupRow';
import { PageSearchField } from '../ui/page/PageSearchField';
import { Button } from '../ui/v3/button';
import type { SettingsLabel } from './settings.types';

export function ProviderCatalogue({
  entry,
  label,
  onPick,
  onClose,
}: Readonly<{
  entry: Readonly<{ preset?: ProviderPresetId }>;
  label: SettingsLabel;
  onPick: (id: ProviderPresetId) => void;
  onClose: () => void;
}>) {
  const presetId = entry.preset;
  const [query, setQuery] = useState<string>(presetId ?? '');
  const search = useRef<HTMLInputElement>(null);
  const section = useRef<HTMLElement>(null);
  const presetButton = useRef<HTMLButtonElement>(null);
  const normalizedQuery = query.trim().toLowerCase();
  const matches = PROVIDER_PRESETS.filter(({ id, label: name }) =>
    `${id} ${name}`.toLowerCase().includes(normalizedQuery),
  );

  useLayoutEffect(() => {
    setQuery(entry.preset ?? '');
    const frame = requestAnimationFrame(() => (presetButton.current ?? search.current)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [entry]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !section.current?.contains(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  return (
    <section
      ref={section}
      className="settings-provider-catalogue"
      id="settings-provider-catalogue"
      aria-labelledby="settings-provider-catalogue-title"
    >
      <Button variant="ghost" className="provider-editor-back" onClick={onClose}>
        <Icon name="chevronLeft" size={16} aria-hidden />
        {label('返回服务商列表', 'Back to providers')}
      </Button>
      <header className="provider-screen-heading">
        <h2 id="settings-provider-catalogue-title">
          {label('添加模型服务商', 'Add model provider')}
        </h2>
        <p>
          {label(
            '选一个预置服务商，然后填入 API 密钥和模型 ID。',
            'Choose a preset, then enter its API key and model ID.',
          )}
        </p>
      </header>
      <PageSearchField
        label={label('搜索服务商', 'Search providers')}
        query={query}
        onQuery={setQuery}
        inputRef={search}
        clear={{
          label: label('清除搜索', 'Clear search'),
          onClick: () => {
            setQuery('');
            search.current?.focus();
          },
        }}
      />
      <div className="settings-provider-results" hidden={!matches.length}>
        {matches.map((preset) => (
          <GroupRow
            key={preset.id}
            ref={preset.id === presetId ? presetButton : undefined}
            data-preset={preset.id}
            title={preset.label}
            leading={<ProviderMark providerId={preset.id} size={22} />}
            trailing={<Icon name="plus" size={16} className="ui-group-row-chevron" />}
            onClick={() => onPick(preset.id)}
          />
        ))}
      </div>
      {!matches.length ? (
        <output className="provider-empty">
          {label('找不到匹配的服务商。', 'No matching providers.')}
        </output>
      ) : null}
    </section>
  );
}
