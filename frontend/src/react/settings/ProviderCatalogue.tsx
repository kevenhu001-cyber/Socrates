import { useLayoutEffect, useRef, useState } from 'react';
import { PlusIcon, XIcon } from 'lucide-react';
import { PROVIDER_PRESETS, type ProviderPresetId } from '@socrates/contracts';
import { ProviderMark } from '../providers/ProviderMark';
import { PageSearchField } from '../ui/page/PageSearchField';
import { Button } from '../ui/v3/button';
import type { SettingsLabel } from './settings.types';

import type { ProviderSearchRequest } from './settingsProviderSearch';

export const PROVIDER_CATALOGUE_ID = 'settings-provider-catalogue';

export function ProviderCatalogue({
  entry,
  label,
  onPick,
  onClose,
}: {
  entry?: ProviderSearchRequest | null;
  label: SettingsLabel;
  onPick: (id: ProviderPresetId) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const normalizedQuery = query.trim().toLowerCase();
  const matches = PROVIDER_PRESETS.filter(({ id, label: name }) =>
    `${id} ${name}`.toLowerCase().includes(normalizedQuery),
  );
  const targetButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const id = entry?.target.kind === 'preset' ? entry.target.id : '';
    setQuery(id);
    // Wait until the controlled filter commits before focusing its button.
    const frame = requestAnimationFrame(() =>
      (id ? (targetButton.current ?? search.current) : search.current)?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [entry]);
  return (
    <section
      id={PROVIDER_CATALOGUE_ID}
      aria-label={label('预置模型服务商', 'Preset model providers')}
      className="settings-provider-catalogue"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
      }}
    >
      <header className="settings-catalogue-head">
        <div className="settings-catalogue-heading">
          <h3>{label('添加模型服务商', 'Add model provider')}</h3>
          <p>
            {label(
              '选择官方预置服务商，然后填写密钥与模型 ID。',
              'Choose a preset provider, then add its key and model ID.',
            )}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="settings-catalogue-close"
          aria-label={label('关闭服务商目录', 'Close provider catalogue')}
          onClick={onClose}
        >
          <XIcon size={18} aria-hidden />
        </Button>
      </header>
      <PageSearchField
        label={label('搜索服务商', 'Search providers')}
        query={query}
        onQuery={setQuery}
        inputRef={search}
      />
      <div className="settings-catalogue-grid">
        {matches.map((preset) => (
          <Button
            key={preset.id}
            type="button"
            variant="ghost"
            size="surface"
            ref={
              entry?.target.kind === 'preset' && entry.target.id === preset.id
                ? targetButton
                : undefined
            }
            data-preset={preset.id}
            className="settings-catalogue-tile"
            onClick={() => onPick(preset.id)}
          >
            <span className="settings-catalogue-mark">
              <ProviderMark providerId={preset.id} size={22} />
            </span>
            <span className="settings-catalogue-name">{preset.label}</span>
            <PlusIcon size={16} className="settings-catalogue-add" aria-hidden />
          </Button>
        ))}
      </div>
      {!matches.length ? (
        <p className="settings-catalogue-empty" role="status">
          {label('找不到匹配的服务商。', 'No matching providers.')}
        </p>
      ) : null}
    </section>
  );
}
