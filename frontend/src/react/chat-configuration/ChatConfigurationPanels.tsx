import { useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Icon } from '../icons/Icon';
import { PageSearchField } from '../ui/page/PageSearchField';
import { GroupCard } from '../ui/page/GroupCard';
import { Button } from '../ui/v3/button';
import { Input } from '../ui/v3/input';
import { GroupRow } from '../ui/page/GroupRow';
import { QuietSegmented } from '../ui/page/QuietSegmented';
import { ModelMark } from '../providers/ProviderMark';
import { copyText } from '../ui/clipboard';
import { useCopyFeedback, type CopyFeedback } from '../ui/useCopyFeedback';
import { getProviderPreset } from '@socrates/contracts';
import { activeModelLabel, effortLabel } from './useChatConfigurationLabels';
import type { ReasoningEffort, ResponseSpeed } from '../../config/chatPreferences';
import type { ProviderConfig } from '../../config/providerConfig.types';
import { i18n } from '../../ui/legacyI18n.ts';

const EFFORT_STOPS: ReasoningEffort[] = ['instant', 'low', 'medium', 'high'];

function providerGroupLabel(provider: ProviderConfig): string {
  if (provider.isBuiltIn) return provider.label;
  return (
    getProviderPreset(provider.providerId)?.label ||
    provider.label ||
    i18n('chatconfig.customProvider', 'Custom')
  );
}

function providerKey(provider: ProviderConfig): string {
  return provider.isBuiltIn ? 'built-in' : (provider.providerId ?? provider.id);
}

function speedLabel(value: ResponseSpeed): string {
  return i18n(`chatconfig.speed.${value}`, value === 'fast' ? 'Fast' : 'Standard');
}

function effortHint(value: ReasoningEffort): string {
  switch (value) {
    case 'instant':
      return i18n('chatconfig.effortHint.instant', 'Answers immediately, without extra reasoning');
    case 'low':
      return i18n('chatconfig.effortHint.low', 'Quick reasoning for straightforward questions');
    case 'high':
      return i18n('chatconfig.effortHint.high', 'Deeper reasoning for complex questions');
    default:
      return i18n('chatconfig.effortHint.medium', 'A balance of speed and reasoning depth');
  }
}

interface ModelPickerPanelProps {
  compact?: boolean;
  providers: ReadonlyArray<ProviderConfig>;
  activeId: string;
  onPickModel: (id: string) => void;
}

export function ModelPickerPanel({
  providers,
  activeId,
  onPickModel,
  compact = false,
}: Readonly<ModelPickerPanelProps>) {
  const [query, setQuery] = useState('');
  const searchInput = useRef<HTMLInputElement | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const active = providers.find((provider) => provider.id === activeId);
  const [pickedProvider, setPickedProvider] = useState<string | null>(() =>
    active ? providerKey(active) : null,
  );
  const search = query.trim().toLocaleLowerCase();
  const ordered = active
    ? [active, ...providers.filter((provider) => provider !== active)]
    : providers;
  const providerNames = new Map<string, string>();
  for (const provider of ordered) {
    const key = providerKey(provider);
    if (!providerNames.has(key)) providerNames.set(key, providerGroupLabel(provider));
  }
  const showFilters = !compact && providerNames.size > 1;
  const scope =
    !search && showFilters && pickedProvider && providerNames.has(pickedProvider)
      ? pickedProvider
      : null;
  const scoped = scope ? ordered.filter((provider) => providerKey(provider) === scope) : ordered;
  const matches = search
    ? scoped.filter((provider) =>
        [
          activeModelLabel(provider),
          provider.model,
          provider.providerId,
          providerGroupLabel(provider),
        ].some((value) => value?.toLocaleLowerCase().includes(search)),
      )
    : scoped;
  const initialId = active?.id ?? providers[0]?.id;
  const tabStop =
    matches.find((provider) => provider.id === focusedId)?.id ??
    matches.find((provider) => provider.id === initialId)?.id ??
    matches[0]?.id;
  const title = i18n('chatconfig.models', 'Models');
  const searchLabel = i18n('chatconfig.searchModels', 'Search models');

  const navigateModels = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.nativeEvent.isComposing ||
      !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)
    )
      return;
    const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
    const current = options.indexOf(event.target as HTMLButtonElement);
    if (current < 0) return;
    event.preventDefault();
    const last = options.length - 1;
    let next = 0;
    if (event.key === 'End') next = last;
    else if (event.key === 'ArrowDown') next = Math.min(last, current + 1);
    else if (event.key === 'ArrowUp') next = Math.max(0, current - 1);
    options[next]?.focus();
  };

  const renderModel = (provider: ProviderConfig) => {
    const name = activeModelLabel(provider) || i18n('chatconfig.model', 'Model');
    const selected = activeId === provider.id;
    // Show the configured model identifier only when it adds information.
    const modelId = !provider.isBuiltIn && provider.model !== name ? provider.model : '';
    const providerLabel = providerGroupLabel(provider);
    const providerMeta =
      providerNames.size > 1 && !scope && providerLabel !== name ? providerLabel : '';
    const metadata = [providerMeta, modelId].filter(Boolean).join(' · ');
    const descriptionId = metadata ? `chat-config-model-desc-${provider.id}` : undefined;
    return (
      <GroupRow
        key={provider.id}
        role="option"
        aria-selected={selected}
        aria-label={name}
        aria-describedby={descriptionId}
        tabIndex={provider.id === tabStop ? 0 : -1}
        data-chat-config-focus={provider.id === initialId ? 'model' : undefined}
        onFocus={() => setFocusedId(provider.id)}
        onClick={() => onPickModel(provider.id)}
        className="chat-config-model-row"
        selected={selected}
        leading={
          <ModelMark
            model={provider.model}
            label={provider.label}
            size={18}
            isBuiltIn={provider.isBuiltIn}
          />
        }
        title={name}
        description={metadata ? <span id={descriptionId}>{metadata}</span> : undefined}
        trailing={
          <span className="chat-config-selection-mark" aria-hidden="true">
            {selected ? (
              <Icon name="check" size={18} aria-hidden className="ui-group-row-check" />
            ) : null}
          </span>
        }
      />
    );
  };

  const providerFilters = [
    [null, i18n('chatconfig.allProviders', 'All providers')] as const,
    ...providerNames,
  ];

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && matches.length === 1) {
      event.preventDefault();
      onPickModel(matches[0].id);
    }
    if (event.key === 'ArrowDown' && matches.length) {
      event.preventDefault();
      const option = event.currentTarget
        .closest('.chat-config-models')
        ?.querySelector<HTMLElement>('[role="option"]');
      option?.focus();
    }
  };

  const searchField = (
    <PageSearchField
      className="chat-config-search"
      label={searchLabel}
      query={query}
      inputRef={searchInput}
      clear={{
        label: i18n('session.clearSearch', 'Clear search'),
        onClick: () => {
          setQuery('');
          setFocusedId(null);
          searchInput.current?.focus();
        },
      }}
      onQuery={(value) => {
        setQuery(value);
        setFocusedId(null);
      }}
      onKeyDown={onSearchKeyDown}
    />
  );
  const showSearch = providers.length > (compact ? 4 : 1);

  return (
    <section className="chat-config-models" aria-label={title}>
      {!compact ? <h2 className="chat-config-models-heading">{title}</h2> : null}
      {showFilters ? (
        <fieldset
          className="chat-config-provider-filter"
          aria-label={i18n('chatconfig.providers', 'Providers')}
        >
          {providerFilters.map(([key, label]) => (
            <Button
              key={key === null ? 'all' : `provider-${key}`}
              size="control-sm"
              variant="ghost"
              aria-pressed={!search && scope === key}
              onClick={() => {
                setQuery('');
                setPickedProvider(key);
                setFocusedId(null);
              }}
            >
              {label}
            </Button>
          ))}
        </fieldset>
      ) : null}
      {showSearch ? <div className="chat-config-search-row">{searchField}</div> : null}
      <GroupCard className="chat-config-model-card">
        {/* Rich options use roving DOM focus for keyboard selection. */}
        <div /* NOSONAR (S6819) */
          className="chat-config-model-list"
          role="listbox"
          aria-label={title}
          tabIndex={-1}
          onKeyDown={navigateModels}
        >
          {matches.map(renderModel)}
        </div>
        <output className="chat-config-empty">
          {matches.length
            ? null
            : providers.length
              ? i18n('chatconfig.noMatchingModels', 'No matching models.')
              : i18n('chatconfig.noModels', 'No models yet.')}
        </output>
      </GroupCard>
    </section>
  );
}

const SPEED_OPTIONS: ResponseSpeed[] = ['standard', 'fast'];

export function PreferenceLinks({
  effort,
  speed,
  supportsEffort,
  onEffort,
  onSpeed,
  onInfo,
}: Readonly<{
  effort: ReasoningEffort;
  speed: ResponseSpeed;
  supportsEffort: boolean;
  onEffort: () => void;
  onSpeed: () => void;
  onInfo?: () => void;
}>) {
  return (
    <GroupCard className="chat-config-actions">
      {supportsEffort ? (
        <GroupRow
          className="chat-config-action-row"
          data-chat-config-focus="effort-link"
          leading={<Icon name="personalization" size={18} />}
          title={i18n('chatconfig.effort', 'Reasoning effort')}
          value={effortLabel(effort)}
          onClick={onEffort}
        />
      ) : null}
      <GroupRow
        className="chat-config-action-row"
        data-chat-config-focus="speed-link"
        leading={<Icon name="clock" size={18} />}
        title={i18n('chatconfig.speed', 'Speed')}
        value={speedLabel(speed)}
        onClick={onSpeed}
      />
      {onInfo ? (
        <GroupRow
          className="chat-config-action-row"
          data-chat-config-focus="info-link"
          leading={<Icon name="model" size={18} />}
          title={i18n('chatconfig.modelInfo', 'Model info')}
          onClick={onInfo}
        />
      ) : null}
    </GroupCard>
  );
}

function copyModelLabel(state: CopyFeedback): string {
  switch (state) {
    case 'copied':
      return i18n('chatconfig.copied', 'Copied');
    case 'failed':
      return i18n('chatconfig.copyFailed', 'Copy failed');
    default:
      return i18n('chatconfig.copyModelId', 'Copy model ID');
  }
}

/** The active model's server-published facts. Values are read-only: the
 * picker is a chooser, not an editor. */
export function ModelInfoPanel({
  provider,
  onBack,
}: Readonly<{ provider: ProviderConfig; onBack: () => void }>) {
  const title = i18n('chatconfig.modelInfo', 'Model info');
  const name = activeModelLabel(provider) || provider.model || i18n('chatconfig.model', 'Model');
  const capabilities = [
    provider.capabilities?.supportsEffort ? i18n('chatconfig.capability.effort', 'Effort') : null,
    provider.capabilities?.supportsInstant
      ? i18n('chatconfig.capability.instant', 'Instant')
      : null,
    provider.capabilities?.isReasoning
      ? i18n('chatconfig.capability.reasoning', 'Reasoning')
      : null,
    provider.vision ? i18n('chatconfig.capability.vision', 'Vision') : null,
  ].filter((value): value is string => Boolean(value));
  const { copy, state } = useCopyFeedback(() => copyText(provider.model), provider.id);
  return (
    <section className="chat-config-detail chat-config-model-info" aria-label={title}>
      <Button
        variant="ghost"
        size="icon-sm"
        className="chat-config-back"
        aria-label={i18n('chatconfig.backToModels', 'Back to model list')}
        onClick={onBack}
      >
        <Icon name="chevronLeft" size={18} aria-hidden />
      </Button>
      <div className="chat-config-detail-heading">
        <span>{title}</span>
        <strong>{name}</strong>
      </div>
      <div className="chat-config-info-body">
        <span className="chat-config-info-mark">
          <ModelMark
            model={provider.model}
            label={provider.label}
            size={28}
            isBuiltIn={provider.isBuiltIn}
          />
        </span>
        <dl className="chat-config-info-list">
          <div className="chat-config-info-row">
            <dt>{i18n('chatconfig.provider', 'Provider')}</dt>
            <dd>{providerGroupLabel(provider)}</dd>
          </div>
          <div className="chat-config-info-row">
            <dt>{i18n('chatconfig.modelId', 'Model ID')}</dt>
            <dd className="chat-config-info-mono">{provider.model || '—'}</dd>
          </div>
          <div className="chat-config-info-row">
            <dt>{i18n('chatconfig.capabilities', 'Capabilities')}</dt>
            <dd>
              {capabilities.length ? (
                <span className="chat-config-info-tags">
                  {capabilities.map((capability) => (
                    <span className="chat-config-info-tag" key={capability}>
                      {capability}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="chat-config-info-muted">
                  {i18n('chatconfig.capabilitiesUnknown', 'Not published yet')}
                </span>
              )}
            </dd>
          </div>
        </dl>
      </div>
      <div className="chat-config-info-actions">
        <Button variant="outline" size="sm" disabled={!provider.model} onClick={() => void copy()}>
          {copyModelLabel(state)}
        </Button>
      </div>
    </section>
  );
}

export function PreferencePanel({
  view,
  effort,
  speed,
  supportsInstant,
  quickEffort = false,
  onBack,
  onEffortChange,
  onSpeedChange,
}: Readonly<{
  view: 'effort' | 'speed';
  effort: ReasoningEffort;
  speed: ResponseSpeed;
  supportsInstant: boolean;
  quickEffort?: boolean;
  onBack: () => void;
  onEffortChange: (effort: ReasoningEffort) => void;
  onSpeedChange: (speed: ResponseSpeed) => void;
}>) {
  const hintId = useId();
  const options = supportsInstant
    ? EFFORT_STOPS
    : EFFORT_STOPS.filter((value) => value !== 'instant');
  const index = Math.max(0, options.indexOf(effort));
  const title =
    view === 'effort'
      ? i18n('chatconfig.effort', 'Reasoning effort')
      : i18n('chatconfig.speed', 'Speed');
  return (
    <section className="chat-config-detail" aria-label={title}>
      {quickEffort ? (
        <Button
          type="button"
          variant="ghost"
          className="chat-config-effort-model-link"
          aria-label={`${effortLabel(effort)} · ${i18n('chatconfig.models', 'Models')}`}
          onClick={onBack}
        >
          {effortLabel(effort)}
          <Icon name="chevronRight" size={14} aria-hidden />
        </Button>
      ) : (
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            className="chat-config-back"
            aria-label={i18n('chatconfig.backToModels', 'Back to model list')}
            onClick={onBack}
          >
            <Icon name="chevronLeft" size={18} aria-hidden />
          </Button>
          <div className="chat-config-detail-heading">
            <span>{title}</span>
            <strong>{view === 'effort' ? effortLabel(effort) : speedLabel(speed)}</strong>
          </div>
        </>
      )}
      {view === 'effort' ? (
        <div className="chat-config-slider-wrap">
          <Input
            variant="plain"
            className="chat-config-slider"
            data-chat-config-focus="effort"
            type="range"
            min={0}
            max={options.length - 1}
            step={1}
            value={index}
            style={
              {
                '--chat-config-slider-progress': `calc(${(index / (options.length - 1)) * 100}% + ${0.5 - index / (options.length - 1)} * var(--chat-config-thumb-size))`,
              } as CSSProperties
            }
            aria-label={title}
            aria-valuetext={effortLabel(effort)}
            aria-describedby={quickEffort ? undefined : hintId}
            onChange={(event) => {
              const next = options[Number(event.currentTarget.value)];
              if (next) onEffortChange(next);
            }}
          />
          {quickEffort ? null : (
            <>
              <div className="chat-config-slider-scale" aria-hidden="true">
                {options.map((option) => (
                  <span
                    key={option}
                    className="chat-config-slider-scale-stop"
                    data-active={option === effort ? 'true' : undefined}
                  >
                    {effortLabel(option)}
                  </span>
                ))}
              </div>
              <p id={hintId} className="chat-config-detail-hint">
                {effortHint(effort)}
              </p>
            </>
          )}
        </div>
      ) : (
        <QuietSegmented
          ariaLabel={title}
          value={speed}
          items={SPEED_OPTIONS.map((value) => ({ value, label: speedLabel(value) }))}
          onChange={onSpeedChange}
        />
      )}
    </section>
  );
}

export function QuickModelHeader({
  onBack,
  onManage,
}: Readonly<{ onBack?: () => void; onManage: () => void }>) {
  return (
    <div className="chat-config-quick-model-header">
      {onBack ? (
        <Button
          type="button"
          variant="ghost"
          aria-label={i18n('chatconfig.effort', 'Reasoning effort')}
          onClick={onBack}
        >
          <Icon name="chevronLeft" size={16} aria-hidden />
        </Button>
      ) : null}
      <h2>{i18n('chatconfig.models', 'Models')}</h2>
      <Button
        type="button"
        variant="ghost"
        data-chat-config-focus="manage"
        aria-label={i18n('chatconfig.manageModels', 'Manage models')}
        onClick={onManage}
      >
        <Icon name="gear" size={16} />
      </Button>
    </div>
  );
}

export function ManageModelsButton({ onClick }: Readonly<{ onClick: () => void }>) {
  return (
    <GroupCard className="chat-config-manage-card">
      <GroupRow
        className="chat-config-action-row"
        data-chat-config-focus="manage"
        leading={<Icon name="sliders" size={18} />}
        title={i18n('chatconfig.manageModels', 'Manage models')}
        onClick={onClick}
      />
    </GroupCard>
  );
}
