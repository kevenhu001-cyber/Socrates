import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Icon, type IconProps } from '../icons/Icon';
import { PageSearchField } from '../ui/page/PageSearchField';
import { GroupCard } from '../ui/page/GroupCard';
import { Button } from '../ui/v3/button';
import { Input } from '../ui/v3/input';
import { GroupRow } from '../ui/page/GroupRow';
import { QuietSegmented } from '../ui/page/QuietSegmented';
import { ModelMark, ProviderMark } from '../providers/ProviderMark';
import { copyText } from '../ui/clipboard';
import { useCopyFeedback, type CopyFeedback } from '../ui/useCopyFeedback';
import { getProviderPreset } from '@socrates/contracts';
import { activeModelLabel, effortLabel } from './useChatConfigurationLabels';
import type { ReasoningEffort, ResponseSpeed } from '../../config/chatPreferences';
import type { ProviderConfig } from '../../config/providerConfig.types';
import { i18n } from '../../ui/legacyI18n.ts';

const EFFORT_STOPS: ReasoningEffort[] = ['instant', 'low', 'medium', 'high'];

/** Short capability chips shown beside a model row, closest to LobeHub's
 * model metadata line without importing a second vocabulary. */
function modelCapabilityTags(
  provider: ProviderConfig,
): Array<{ key: string; label: string; icon: IconProps['name'] }> {
  const tags: Array<{ key: string; label: string; icon: IconProps['name'] }> = [];
  const capabilities = provider.capabilities;
  if (capabilities?.supportsEffort) {
    tags.push({
      key: 'effort',
      label: i18n('chatconfig.capability.effort', 'Effort'),
      icon: 'brain',
    });
  } else if (capabilities?.isReasoning) {
    tags.push({
      key: 'reasoning',
      label: capabilities.supportsInstant
        ? i18n('chatconfig.capability.instant', 'Instant')
        : i18n('chatconfig.capability.reasoning', 'Reasoning'),
      icon: capabilities.supportsInstant ? 'flash' : 'brain',
    });
  }
  if (provider.vision) {
    tags.push({ key: 'vision', label: i18n('chatconfig.capability.vision', 'Vision'), icon: 'eye' });
  }
  return tags.slice(0, 2);
}

function providerGroupLabel(provider: ProviderConfig): string {
  if (provider.isBuiltIn) return provider.label;
  return (
    getProviderPreset(provider.providerId)?.label ||
    provider.label ||
    i18n('chatconfig.customProvider', 'Custom')
  );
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
  /** The active model's reasoning effort, shown beside its name like LobeHub's
   * `activeSecondaryText`. */
  activeMeta?: string;
  onPickModel: (id: string) => void;
}

export function ModelPickerPanel({
  providers,
  activeId,
  activeMeta,
  onPickModel,
  compact = false,
}: Readonly<ModelPickerPanelProps>) {
  const [query, setQuery] = useState('');
  const activeRow = useRef<HTMLButtonElement | null>(null);
  // Open on the current model, centred in the list like the reference panel.
  useEffect(() => {
    const row = activeRow.current;
    if (!row) return;
    row.scrollIntoView({ block: 'center', inline: 'nearest' });
  }, []);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [pickedProvider, setPickedProvider] = useState<string | null>(() => {
    const active = providers.find((provider) => provider.id === activeId);
    if (!active) return null;
    return active.isBuiltIn ? 'built-in' : (active.providerId ?? active.id);
  });
  const search = query.trim().toLocaleLowerCase();
  const providerKeyOf = (provider: ProviderConfig) =>
    provider.isBuiltIn ? 'built-in' : (provider.providerId ?? provider.id);
  // Pin the current model on open. This is a derived view only; provider
  // configuration order and persisted IDs remain unchanged.
  const ordered = [
    ...providers.filter((provider) => provider.id === activeId),
    ...providers.filter((provider) => provider.id !== activeId),
  ];
  // One icon per provider, like LobeHub's model-panel rail. A query spans
  // every provider, so the rail highlight clears while searching.
  const railTabs = ordered.reduce<Array<{ key: string; label: string; provider: ProviderConfig }>>(
    (accumulator, provider) => {
      const key = providerKeyOf(provider);
      if (accumulator.some((tab) => tab.key === key)) return accumulator;
      accumulator.push({ key, label: providerGroupLabel(provider), provider });
      return accumulator;
    },
    [],
  );
  const showRail = !compact && railTabs.length > 1;
  const scopingKey =
    !search && showRail && ordered.some((provider) => providerKeyOf(provider) === pickedProvider)
      ? pickedProvider
      : null;
  const scoped = scopingKey
    ? ordered.filter((provider) => providerKeyOf(provider) === scopingKey)
    : ordered;
  const matches = search
    ? scoped.filter((provider) =>
        [
          activeModelLabel(provider) || i18n('chatconfig.model', 'Model'),
          provider.model,
          provider.providerId,
        ].some((value) => value?.toLocaleLowerCase().includes(search)),
      )
    : scoped;
  const initialId = providers.find((provider) => provider.id === activeId)?.id ?? providers[0]?.id;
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

  const currentModel = ordered.find((provider) => provider.id === activeId);
  const restModels = ordered.filter((provider) => provider.id !== activeId);
  const groups: Array<{ key: string; label: string; items: ProviderConfig[] }> | null =
    !compact && !search && !showRail && currentModel && restModels.length
      ? [
          {
            key: 'current',
            label: i18n('chatconfig.currentModel', 'Current model'),
            items: [currentModel],
          },
          {
            key: 'other',
            label: i18n('chatconfig.otherModels', 'Other models'),
            items: restModels,
          },
        ]
      : null;

  const renderModel = (provider: ProviderConfig) => {
    const name = activeModelLabel(provider) || i18n('chatconfig.model', 'Model');
    const selected = activeId === provider.id;
    // Show the configured model identifier only when it adds information.
    const modelId = !provider.isBuiltIn && provider.model !== name ? provider.model : '';
    /* The row's accessible name is the display name; the model id rides in an
       sr-only description so screen readers read both without folding the id
       into the name. */
    const descriptionId = modelId ? `chat-config-model-desc-${provider.id}` : undefined;
    const secondary = selected && activeMeta ? activeMeta : '';
    // The current model already states its effort on the metadata line; the
    // chip would repeat it beside the value.
    const tags = modelCapabilityTags(provider).filter(
      (tag) => !(secondary && tag.key === 'effort'),
    );
    return (
      <GroupRow
        key={provider.id}
        ref={selected ? activeRow : undefined}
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
          <span className="chat-config-model-mark">
            <ModelMark
              model={provider.model}
              label={provider.label}
              size={20}
              isBuiltIn={provider.isBuiltIn}
            />
          </span>
        }
        title={
          <span className="chat-config-model-line">
            <span className="chat-config-model-name">{name}</span>
            {modelId ? <span className="chat-config-model-id">{modelId}</span> : null}
            {descriptionId ? (
              <span className="chat-config-sr-only" id={descriptionId}>
                {modelId}
              </span>
            ) : null}
          </span>
        }
        description={
          secondary || tags.length ? (
            <span className="chat-config-model-sub">
              {secondary ? <span className="chat-config-model-meta">{secondary}</span> : null}
              {tags.map((tag) => {
                return (
                  <span className="chat-config-model-tag" key={tag.key}>
                    <Icon name={tag.icon} size={11} aria-hidden />
                    {tag.label}
                  </span>
                );
              })}
            </span>
          ) : undefined
        }
        trailing={
          <span className="chat-config-selection-mark" aria-hidden="true">
            {selected ? (
              <Icon name="check"
                size={18}
                aria-hidden
                className="ui-group-row-check" />
            ) : null}
          </span>
        }
      />
    );
  };

  const rail = showRail ? (
    <fieldset className="chat-config-rail" aria-label={i18n('chatconfig.providers', 'Providers')}>
      {railTabs.map((tab) => {
        const selected = !search && pickedProvider === tab.key;
        return (
          <Button
            key={tab.key}
            type="button"
            variant="surface"
            size="surface"
            className="chat-config-rail-item"
            aria-label={tab.label}
            aria-pressed={selected}
            title={tab.label}
            onClick={() => {
              setQuery('');
              setPickedProvider(tab.key);
              setFocusedId(null);
            }}
          >
            <ProviderMark
              providerId={tab.provider.providerId}
              size={18}
              isBuiltIn={tab.provider.isBuiltIn}
            />
          </Button>
        );
      })}
    </fieldset>
  ) : null;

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
      onQuery={(value) => {
        setQuery(value);
        setFocusedId(null);
      }}
      onKeyDown={onSearchKeyDown}
    />
  );
  const compactSearch = compact && providers.length > 4;

  return (
    <section className="chat-config-models" aria-label={title}>
      <div className="chat-config-models-layout">
        {rail}
        <div className="chat-config-models-main">
          {compactSearch ? <div className="chat-config-search-row">{searchField}</div> : null}
          {compact ? null : (
            <div className="chat-config-toolbar">
              <h2 className="chat-config-sr-only">{title}</h2>
              {searchField}
              <span
                className="chat-config-head-count"
                title={i18n('chatconfig.availableModels', 'Available models')}
                aria-hidden="true"
              >
                {matches.length}
              </span>
            </div>
          )}
          <GroupCard className="chat-config-model-card">
            {/* Rich option rows with roving focus are the ARIA listbox
                pattern; a native select element cannot host them. */}
            <div /* NOSONAR (S6819) */
              className="chat-config-model-list"
              role="listbox"
              aria-label={title}
              tabIndex={-1}
              onKeyDown={navigateModels}
            >
              {groups
                ? groups.map((group) => (
                    <fieldset
                      className="chat-config-model-group"
                      aria-label={group.label}
                      key={group.key}
                    >
                      <div className="chat-config-model-group-label" aria-hidden="true">
                        <span>{group.label}</span>
                        <span className="chat-config-model-group-count">{group.items.length}</span>
                      </div>
                      {group.items.map(renderModel)}
                    </fieldset>
                  ))
                : matches.map(renderModel)}
            </div>
            {!matches.length ? (
              <output className="chat-config-empty">
                {providers.length
                  ? i18n('chatconfig.noMatchingModels', 'No matching models.')
                  : i18n('chatconfig.noModels', 'No models yet.')}
              </output>
            ) : null}
          </GroupCard>
        </div>
      </div>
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
                    <span className="chat-config-model-tag" key={capability}>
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
