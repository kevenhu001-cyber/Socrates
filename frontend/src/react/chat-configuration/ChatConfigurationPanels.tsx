import { useId, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Icon } from '../icons/Icon';
import { INTERFACE_ICON_STROKE } from '../../ui/icons/interfaceIcons';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { PageSearchField } from '../ui/page/PageSearchField';
import { GroupCard } from '../ui/page/GroupCard';
import { Button } from '../ui/v3/button';
import { Input } from '../ui/v3/input';
import { GroupRow } from '../ui/page/GroupRow';
import { QuietSegmented } from '../ui/page/QuietSegmented';
import { ModelMark } from '../providers/ProviderMark';
import { effortLabel } from './useChatConfigurationLabels';
import type { ReasoningEffort, ResponseSpeed } from '../../config/chatPreferences';
import type { ProviderConfig } from '../../config/providerConfig.types';
import { activeModelLabel } from './useChatConfigurationLabels';
import { i18n } from '../../ui/legacyI18n.ts';

const EFFORT_STOPS: ReasoningEffort[] = ['instant', 'low', 'medium', 'high'];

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
}: ModelPickerPanelProps) {
  const [query, setQuery] = useState('');
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const search = query.trim().toLocaleLowerCase();
  // Pin the current model on open. This is a derived view only; provider
  // configuration order and persisted IDs remain unchanged.
  const ordered = [
    ...providers.filter((provider) => provider.id === activeId),
    ...providers.filter((provider) => provider.id !== activeId),
  ];
  const matches = search
    ? ordered.filter((provider) =>
        [
          activeModelLabel(provider) || i18n('chatconfig.model', 'Model'),
          provider.model,
          provider.providerId,
        ].some((value) => value?.toLocaleLowerCase().includes(search)),
      )
    : ordered;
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
    const current = options.findIndex((option) => option === event.target);
    if (current < 0) return;
    event.preventDefault();
    const last = options.length - 1;
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? last
          : event.key === 'ArrowDown'
            ? Math.min(last, current + 1)
            : Math.max(0, current - 1);
    options[next]?.focus();
  };

  return (
    <section className="chat-config-models" aria-label={title}>
      {compact ? null : <h2 className="chat-config-heading">{title}</h2>}
      <GroupCard className="chat-config-model-card">
        {providers.length > (compact ? 4 : 3) ? (
          <div
            className="chat-config-search-row"
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Enter' && matches.length === 1) {
                event.preventDefault();
                onPickModel(matches[0].id);
              }
              if (event.key === 'ArrowDown' && matches.length) {
                event.preventDefault();
                const option =
                  event.currentTarget.parentElement?.querySelector<HTMLElement>('[role="option"]');
                option?.focus();
              }
            }}
          >
            <PageSearchField
              className="chat-config-search"
              label={searchLabel}
              query={query}
              onQuery={(value) => {
                setQuery(value);
                setFocusedId(null);
              }}
            />
          </div>
        ) : null}
        <div
          className="chat-config-model-list"
          role="listbox"
          aria-label={title}
          onKeyDown={navigateModels}
        >
          {matches.map((provider) => {
            const name = activeModelLabel(provider) || i18n('chatconfig.model', 'Model');
            const selected = activeId === provider.id;
            // Show the configured model identifier only when it adds information.
            const modelId = !provider.isBuiltIn && provider.model !== name ? provider.model : '';
            return (
              <GroupRow
                key={provider.id}
                role="option"
                aria-selected={selected}
                aria-label={name}
                aria-description={modelId || undefined}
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
                    size={20}
                    isBuiltIn={provider.isBuiltIn}
                  />
                }
                title={name}
                description={modelId || undefined}
                trailing={
                  <span className="chat-config-selection-mark" aria-hidden="true">
                    {selected ? (
                      <Check
                        size={18}
                        strokeWidth={INTERFACE_ICON_STROKE}
                        aria-hidden
                        className="ui-group-row-check"
                      />
                    ) : null}
                  </span>
                }
              />
            );
          })}
        </div>
        {!matches.length ? (
          <div className="chat-config-empty" role="status">
            {providers.length
              ? i18n('chatconfig.noMatchingModels', 'No matching models.')
              : i18n('chatconfig.noModels', 'No models yet.')}
          </div>
        ) : null}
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
}: {
  effort: ReasoningEffort;
  speed: ResponseSpeed;
  supportsEffort: boolean;
  onEffort: () => void;
  onSpeed: () => void;
}) {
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
    </GroupCard>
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
}: {
  view: 'effort' | 'speed';
  effort: ReasoningEffort;
  speed: ResponseSpeed;
  supportsInstant: boolean;
  quickEffort?: boolean;
  onBack: () => void;
  onEffortChange: (effort: ReasoningEffort) => void;
  onSpeedChange: (speed: ResponseSpeed) => void;
}) {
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
          <ChevronRight size={14} strokeWidth={INTERFACE_ICON_STROKE} aria-hidden />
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
            <ChevronLeft size={18} strokeWidth={INTERFACE_ICON_STROKE} aria-hidden />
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
            <p id={hintId} className="chat-config-detail-hint">
              {effortHint(effort)}
            </p>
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
          <ChevronLeft size={16} strokeWidth={INTERFACE_ICON_STROKE} aria-hidden />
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

export function ManageModelsButton({ onClick }: { onClick: () => void }) {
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
