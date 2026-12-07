import { useLayoutEffect, useRef, useState } from 'react';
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
      <PageSearchField
        label={label('搜索服务商', 'Search providers')}
        query={query}
        onQuery={setQuery}
        inputRef={search}
      />
      <div className="grid max-h-64 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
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
            className="flex min-h-11 min-w-0 justify-start gap-3 px-3 text-start"
            onClick={() => onPick(preset.id)}
          >
            <ProviderMark providerId={preset.id} />
            {preset.label}
          </Button>
        ))}
      </div>
      {!matches.length ? (
        <p className="text-sm text-muted-foreground" role="status">
          {label('找不到匹配的服务商。', 'No matching providers.')}
        </p>
      ) : null}
    </section>
  );
}
