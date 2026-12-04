import { useEffect, useRef, useState } from 'react';
import { PROVIDER_PRESETS, type ProviderPresetId } from '@socrates/contracts';
import { ProviderMark } from '../providers/ProviderMark';
import { PageSearchField } from '../ui/page/PageSearchField';
import { Button } from '../ui/v3/button';
import type { SettingsLabel } from './settings.types';

export const PROVIDER_CATALOGUE_ID = 'settings-provider-catalogue';

export function ProviderCatalogue({
  label,
  onPick,
  onClose,
}: {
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
  useEffect(() => search.current?.focus({ preventScroll: true }), []);
  return (
    <section
      id={PROVIDER_CATALOGUE_ID}
      aria-label={label('预置模型服务商', 'Preset model providers')}
      className="grid min-w-0 gap-3 rounded-2xl border border-border p-3"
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
