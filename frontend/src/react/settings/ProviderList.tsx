import { useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../icons/Icon';
import { Button } from '../ui/v3/button';
import { Badge } from '../ui/v3/badge';
import { RadioGroup } from '@openai/apps-sdk-ui/components/RadioGroup';
import { i18n } from '../../ui/legacyI18n.ts';
import { ProviderRow } from './ProviderRow';
import { ProviderMark } from '../providers/ProviderMark';
import type { ProviderListProps, SettingsProviderSnapshot } from './types';

function initialProviderId(providers: SettingsProviderSnapshot[]): string | null {
  return providers.find((provider) => provider.isActive)?.id ?? providers[0]?.id ?? null;
}

/**
 * ZCode-style provider navigator: choosing which form to edit is independent
 * of activating that provider for chat. Keep every form mounted (but hide all
 * except the selected one) so unsaved API keys and drafts survive navigation.
 */
function ProviderWorkbenchNav({
  providers,
  selectedId,
  activeId,
  providerErrors,
  language,
  onSelect,
}: {
  providers: SettingsProviderSnapshot[];
  selectedId: string | null;
  activeId: string | null;
  providerErrors: Record<string, Record<string, string>>;
  language: string;
  onSelect: (id: string) => void;
}) {
  return (
    <nav className="provider-workbench-nav" aria-label={i18n('settings.models', 'Models')}>
      {providers.map((provider) => (
        <Button
          key={provider.id}
          type="button"
          variant="ghost"
          size="surface"
          className="ui-choice-row provider-nav-item press-tint"
          data-provider-id={provider.id}
          aria-pressed={selectedId === provider.id}
          aria-controls={`provider-editor-${provider.id}`}
          onClick={() => onSelect(provider.id)}
        >
          <ProviderMark providerId={provider.providerId} />
          <span className="provider-nav-name">
            {provider.label || provider.model || i18n('provider.label', 'Display name')}
          </span>
          {provider.id === activeId ? (
            <>
              <Icon name="check" size={16} className="provider-nav-active" />
              <span className="sr-only">{i18n('settings.activeModel', 'Active model')}</span>
            </>
          ) : null}
          {Object.keys(providerErrors[provider.id] || {}).length > 0 ? (
            <span
              className="provider-nav-error"
              aria-label={language === 'zh' ? '配置存在错误' : 'Configuration error'}
            />
          ) : null}
        </Button>
      ))}
    </nav>
  );
}

function BuiltInProviderCard({
  builtIn,
  selectedId,
  hasCustomProviders,
}: {
  builtIn: SettingsProviderSnapshot;
  selectedId: string | null;
  hasCustomProviders: boolean;
}) {
  const activeLabel = builtIn.isActive
    ? i18n('settings.activeModel', 'Active model')
    : i18n('settings.setActiveModel', 'Set as active');

  return (
    <div
      id={`provider-editor-${builtIn.id}`}
      className="provider-editor"
      hidden={selectedId !== builtIn.id}
    >
      <div
        className={`provider-row built-in-row flex flex-col gap-3 rounded-xl border border-border bg-transparent p-4${builtIn.isActive ? ' active' : ''}`}
        data-id={builtIn.id}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-foreground">
              {builtIn.label || builtIn.model || 'Built-in AI'}
            </div>
            {builtIn.model ? (
              <div className="mt-0.5 text-xs text-muted-foreground">{builtIn.model}</div>
            ) : null}
          </div>
          <RadioGroup.Item value={builtIn.id} className="provider-active-btn shrink-0">
            {activeLabel}
          </RadioGroup.Item>
        </div>
        {builtIn.isActive ? (
          <div>
            <Badge variant="soft">{i18n('settings.builtInTag', 'Built-in · Active')}</Badge>
          </div>
        ) : null}
      </div>
      {!hasCustomProviders ? (
        <div className="provider-empty">
          {i18n('settings.noCustomProviders', 'No personal providers yet.')}
        </div>
      ) : null}
    </div>
  );
}

export function ProviderList({
  id,
  providers,
  providerErrors,
  externalApiOn,
  language,
  onFieldChange,
  onKeyRef,
  onLabelRef,
  onSetActive,
  onRemove,
}: ProviderListProps) {
  const [selectedId, setSelectedId] = useState<string | null>(() => initialProviderId(providers));
  const previousIds = useRef(new Set(providers.map((provider) => provider.id)));

  useLayoutEffect(() => {
    const ids = new Set(providers.map((provider) => provider.id));
    const addedDrafts = providers.filter(
      (provider) => provider.id.startsWith('new-') && !previousIds.current.has(provider.id),
    );
    previousIds.current = ids;
    setSelectedId((current) => {
      if (addedDrafts.length > 0) return addedDrafts[addedDrafts.length - 1].id;
      if (current && ids.has(current)) return current;
      return initialProviderId(providers);
    });
  }, [providers]);

  const activeId = providers.find((provider) => provider.isActive)?.id ?? null;
  const customProviders = providers.filter((provider) => !provider.isBuiltIn);
  const builtIn = providers.find((provider) => provider.isBuiltIn);

  return (
    <div className={`provider-list ui-collapse${externalApiOn ? '' : ' collapsed'}`} id={id}>
      <div className="ui-collapse-inner">
        <div className="provider-workbench">
          <ProviderWorkbenchNav
            providers={providers}
            selectedId={selectedId}
            activeId={activeId}
            providerErrors={providerErrors}
            language={language}
            onSelect={setSelectedId}
          />
          <RadioGroup
            direction="col"
            className="provider-workbench-detail"
            aria-label={i18n('settings.models', 'Models')}
            value={activeId ?? undefined}
            onChange={(next) => {
              if (typeof next === 'string') onSetActive(next);
            }}
          >
            {customProviders.map((provider) => (
              <div
                key={provider.id}
                id={`provider-editor-${provider.id}`}
                className="provider-editor"
                hidden={selectedId !== provider.id}
              >
                <ProviderRow
                  provider={provider}
                  errors={providerErrors[provider.id] || {}}
                  language={language}
                  onFieldChange={onFieldChange}
                  onKeyRef={onKeyRef}
                  onLabelRef={onLabelRef}
                  onRemove={onRemove}
                />
              </div>
            ))}
            {builtIn ? (
              <BuiltInProviderCard
                builtIn={builtIn}
                selectedId={selectedId}
                hasCustomProviders={customProviders.length > 0}
              />
            ) : null}
            {providers.length === 0 ? (
              <div className="provider-empty">
                {i18n('settings.noProviders', 'No providers configured yet.')}
              </div>
            ) : null}
          </RadioGroup>
        </div>
      </div>
    </div>
  );
}
